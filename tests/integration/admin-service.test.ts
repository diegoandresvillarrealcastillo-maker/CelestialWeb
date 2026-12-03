import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedCatalog } from '../../scripts/lib/seed.js';
import { HttpError } from '../../server/http/errors.js';
import { PostgresAdminService } from '../../server/services/admin-service.js';
import { PostgresOrderService } from '../../server/services/order-service.js';
import type { AuthContext } from '../../server/types.js';
import {
  createAdminAuth, createTestDatabase, guestOrderInput, receiptFile, type TestDatabase,
} from './helpers/test-database.js';
import { stubStorage } from './helpers/storage-stub.js';

/**
 * Characterization tests for PostgresAdminService: the order state machine,
 * shipping and payment decisions, catalog edits and the audit trail, run against
 * a real database with the production role. Behavior we already know is wrong is
 * marked with `it.fails` and tracked for Cycle 1.
 */

let db: TestDatabase;
let admin: PostgresAdminService;
/** Owner-connection order service, used only to arrange orders (see order-service.test.ts). */
let arrange: PostgresOrderService;
/** Guest-facing service on the production role, used to upload receipts. */
let guest: PostgresOrderService;
let adminAuth: AuthContext;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = new PostgresAdminService(db.appPool, db.env);
  arrange = new PostgresOrderService(db.ownerPool, db.env);
  guest = new PostgresOrderService(db.appPool, db.env);
  adminAuth = await createAdminAuth(db.ownerPool);
});

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  stubStorage();
});

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(HttpError);
  return error as HttpError;
}

async function newOrder() {
  const created = await arrange.create(null, guestOrderInput());
  return { id: created.id, token: created.guestToken!, subtotal: created.subtotalCop };
}

/** An order whose shipping is confirmed and whose receipt is waiting for review. */
async function orderAwaitingPaymentReview() {
  const order = await newOrder();
  await admin.confirmShipping(adminAuth, order.id, 8_000);
  await guest.attachReceipt(null, order.id, receiptFile, order.token);
  return order;
}

/** An order with verified payment, ready to be prepared. */
async function paidOrder() {
  const order = await orderAwaitingPaymentReview();
  await admin.decidePayment(adminAuth, order.id, 'verified');
  return order;
}

async function auditActions(resourceId: string) {
  const result = await db.ownerPool.query<{ action: string; actor_user_id: string }>(
    'SELECT action, actor_user_id FROM audit_logs WHERE resource_id = $1 ORDER BY id', [resourceId],
  );
  return result.rows;
}

async function productId(externalId: string) {
  const result = await db.ownerPool.query<{ id: string }>('SELECT id FROM products WHERE external_id = $1', [externalId]);
  return result.rows[0].id;
}

describe('confirmShipping', () => {
  it('adds shipping to the total, confirms the order and writes an audit entry', async () => {
    const order = await newOrder();
    const result = await admin.confirmShipping(adminAuth, order.id, 8_000);

    expect(result).toMatchObject({ status: 'confirmed', shippingCop: 8_000, totalCop: order.subtotal + 8_000, shippingConfirmed: true });
    expect(await auditActions(order.id)).toEqual([{ action: 'order.shipping_confirmed', actor_user_id: adminAuth.userId }]);
  });

  it('lets the admin correct the shipping while the payment has not been submitted', async () => {
    const order = await newOrder();
    await admin.confirmShipping(adminAuth, order.id, 8_000);
    const corrected = await admin.confirmShipping(adminAuth, order.id, 12_000);
    expect(corrected).toMatchObject({ shippingCop: 12_000, totalCop: order.subtotal + 12_000 });
  });

  it('refuses to change shipping once a receipt is waiting for review or the payment is verified', async () => {
    const reviewing = await orderAwaitingPaymentReview();
    const whileReviewing = await rejection(admin.confirmShipping(adminAuth, reviewing.id, 1_000));
    expect(whileReviewing).toMatchObject({ status: 409, code: 'SHIPPING_UPDATE_NOT_ALLOWED' });

    const paid = await paidOrder();
    const afterPayment = await rejection(admin.confirmShipping(adminAuth, paid.id, 1_000));
    expect(afterPayment.code).toBe('SHIPPING_UPDATE_NOT_ALLOWED');
  });

  it('refuses unknown orders', async () => {
    const error = await rejection(admin.confirmShipping(adminAuth, randomUUID(), 8_000));
    expect(error.code).toBe('SHIPPING_UPDATE_NOT_ALLOWED');
  });
});

describe('decidePayment', () => {
  it('verifies or rejects only receipts that are waiting for review', async () => {
    const verified = await orderAwaitingPaymentReview();
    expect(await admin.decidePayment(adminAuth, verified.id, 'verified')).toMatchObject({ paymentStatus: 'verified' });

    const rejected = await orderAwaitingPaymentReview();
    expect(await admin.decidePayment(adminAuth, rejected.id, 'rejected')).toMatchObject({ paymentStatus: 'rejected' });

    const again = await rejection(admin.decidePayment(adminAuth, verified.id, 'rejected'));
    expect(again).toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const noReceipt = await newOrder();
    const missing = await rejection(admin.decidePayment(adminAuth, noReceipt.id, 'verified'));
    expect(missing.code).toBe('NOT_FOUND');

    expect((await auditActions(verified.id)).map((entry) => entry.action)).toContain('order.payment_verified');
  });
});

describe('updateOrder state machine', () => {
  it('walks an order from paid to completed', async () => {
    const order = await paidOrder();
    for (const status of ['confirmed', 'preparing', 'shipped', 'completed']) {
      expect(await admin.updateOrder(adminAuth, order.id, { status })).toMatchObject({ status });
    }
    const actions = (await auditActions(order.id)).filter((entry) => entry.action === 'order.status_changed');
    expect(actions).toHaveLength(4);
  });

  it('rejects transitions that skip steps and leaves completed and cancelled as dead ends', async () => {
    const order = await paidOrder();
    const skip = await rejection(admin.updateOrder(adminAuth, order.id, { status: 'shipped' }));
    expect(skip).toMatchObject({ status: 409, code: 'INVALID_ORDER_TRANSITION' });

    // Also from the very first state: a pending order cannot jump ahead.
    const fresh = await newOrder();
    const jump = await rejection(admin.updateOrder(adminAuth, fresh.id, { status: 'shipped' }));
    expect(jump.code).toBe('INVALID_ORDER_TRANSITION');

    await admin.updateOrder(adminAuth, order.id, { status: 'cancelled' });
    const revive = await rejection(admin.updateOrder(adminAuth, order.id, { status: 'confirmed' }));
    expect(revive.code).toBe('INVALID_ORDER_TRANSITION');
  });

  it('needs the shipping confirmed before leaving pending', async () => {
    const order = await newOrder();
    const error = await rejection(admin.updateOrder(adminAuth, order.id, { status: 'confirmed' }));
    expect(error).toMatchObject({ status: 409, code: 'SHIPPING_NOT_CONFIRMED' });
  });

  it('needs a verified payment before preparing, shipping or completing', async () => {
    const order = await orderAwaitingPaymentReview();
    await admin.updateOrder(adminAuth, order.id, { status: 'confirmed' });
    const error = await rejection(admin.updateOrder(adminAuth, order.id, { status: 'preparing' }));
    expect(error).toMatchObject({ status: 409, code: 'PAYMENT_NOT_VERIFIED' });
  });

  it('allows cancelling an order whose payment was already verified, without any refund marker', async () => {
    // Observation for Cycle 2 (orders and payments): the money has been received
    // and the system records nothing that says it has to be returned.
    const order = await paidOrder();
    expect(await admin.updateOrder(adminAuth, order.id, { status: 'cancelled' })).toMatchObject({ status: 'cancelled' });
    const row = await db.ownerPool.query('SELECT payment_status FROM orders WHERE id = $1', [order.id]);
    expect(row.rows[0].payment_status).toBe('verified');
  });

  it('reports unknown orders', async () => {
    const error = await rejection(admin.updateOrder(adminAuth, randomUUID(), { status: 'confirmed' }));
    expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('order listings', () => {
  it('lists guest orders with customer data, items and no receipt link before upload', async () => {
    const order = await newOrder();
    const listed = (await admin.listOrders(adminAuth)).find((entry) => entry.id === order.id);
    expect(listed).toMatchObject({
      isGuest: true, email: 'comprador@example.test', customerName: 'Ana Gómez',
      status: 'pending', paymentStatus: 'pending', shippingConfirmed: false, receiptUrl: null,
      items: [{ productName: 'Vela aromática 300 g', quantity: 2, unitPriceCop: 40_000, lineTotalCop: 80_000 }],
    });
    expect(listed).not.toHaveProperty('receiptPath');
  });

  it('signs a receipt link once a receipt exists', async () => {
    const order = await orderAwaitingPaymentReview();
    const listed = (await admin.listOrders(adminAuth)).find((entry) => entry.id === order.id);
    expect(listed?.receiptUrl).toContain('/storage/v1/object/sign/payment-receipts/');
  });

  it('counts orders in the overview', async () => {
    await newOrder();
    const overview = await admin.getOverview(adminAuth);
    expect(overview.activeProducts).toBeGreaterThan(0);
    expect(overview.pendingOrders).toBeGreaterThan(0);
    expect(overview.ordersToday).toBeGreaterThan(0);
  });

  it('returns only orders newer than the given order number for notifications', async () => {
    const first = await arrange.create(null, guestOrderInput());
    const second = await arrange.create(null, guestOrderInput());
    const notifications = await admin.getOrderNotifications(adminAuth, Number(first.orderNumber));
    expect(notifications.map((entry) => entry.id)).toEqual([second.id]);
  });
});

describe('row level security protects admin operations', () => {
  async function customerAuth(): Promise<AuthContext> {
    const user = await db.ownerPool.query<{ id: string }>(
      "INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id", [`cliente-${randomUUID()}@example.test`],
    );
    return { ...adminAuth, userId: user.rows[0].id, roles: ['customer'] };
  }

  it('shows a non-admin no orders and lets them change nothing', async () => {
    const order = await newOrder();
    const customer = await customerAuth();

    expect(await admin.listOrders(customer)).toEqual([]);
    expect(await rejection(admin.updateOrder(customer, order.id, { status: 'cancelled' }))).toMatchObject({ status: 404 });
    expect(await rejection(admin.confirmShipping(customer, order.id, 1))).toMatchObject({ code: 'SHIPPING_UPDATE_NOT_ALLOWED' });

    const row = await db.ownerPool.query('SELECT status, shipping_cop FROM orders WHERE id = $1', [order.id]);
    expect(row.rows[0]).toMatchObject({ status: 'pending', shipping_cop: 0 });
  });

  it('refuses catalog writes from a non-admin', async () => {
    const customer = await customerAuth();
    const id = await productId('nav-ice-glass');
    await expect(admin.updateProduct(customer, id, { priceCop: 1 })).rejects.toThrow();
    const row = await db.ownerPool.query('SELECT price_cop FROM products WHERE id = $1', [id]);
    expect(row.rows[0].price_cop).toBe(22_000);
  });
});

describe('payment settings', () => {
  it('round-trips and audits the bank details shown to buyers', async () => {
    const saved = await admin.updatePaymentSettings(adminAuth, {
      bankKey: 'nequi', accountHolder: 'Celestial Velas', qrImageUrl: null, instructions: 'Envía el comprobante.',
    });
    expect(saved).toEqual({ bankKey: 'nequi', accountHolder: 'Celestial Velas', qrImageUrl: null, instructions: 'Envía el comprobante.' });
    expect(await admin.getPaymentSettings()).toEqual(saved);
    expect((await auditActions('singleton')).map((entry) => entry.action)).toContain('payment_settings.updated');
  });
});

describe('catalog management', () => {
  it('creates, edits and deactivates a product, auditing each step', async () => {
    const created = await admin.createProduct(adminAuth, {
      slug: `vela-prueba-${Date.now()}`, name: 'Vela de prueba', description: 'Solo para pruebas', priceCop: 15_000, imagePath: '/images/test.jpg',
    });
    expect(created).toMatchObject({ name: 'Vela de prueba', priceCop: 15_000, active: true });

    const edited = await admin.updateProduct(adminAuth, created.id, { priceCop: 18_000, featured: true });
    expect(edited.priceCop).toBe(18_000);

    await admin.deactivateProduct(adminAuth, created.id);
    const listed = (await admin.listProducts(adminAuth)).find((entry) => entry.id === created.id);
    expect(listed).toMatchObject({ active: false, priceCop: 18_000, featured: true });

    expect((await auditActions(created.id)).map((entry) => entry.action)).toEqual(['product.created', 'product.updated', 'product.deactivated']);
  });

  it('rejects incomplete or empty product changes and unknown products', async () => {
    const incomplete = await rejection(admin.createProduct(adminAuth, { name: 'Sin precio' }));
    expect(incomplete).toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });

    const empty = await rejection(admin.updateProduct(adminAuth, await productId('nav-ice-glass'), { notAColumn: 1 }));
    expect(empty).toMatchObject({ status: 422, code: 'EMPTY_UPDATE' });

    expect(await rejection(admin.updateProduct(adminAuth, randomUUID(), { priceCop: 1 }))).toMatchObject({ status: 404 });
    expect(await rejection(admin.deactivateProduct(adminAuth, randomUUID()))).toMatchObject({ status: 404 });
  });

  it('stops a deactivated product from being ordered', async () => {
    const id = await productId('nav-ice-glass');
    await admin.deactivateProduct(adminAuth, id);
    try {
      const error = await rejection(arrange.create(null, guestOrderInput({
        items: [{ productId: 'nav-ice-glass', quantity: 1, selectedOptions: {} }],
      })));
      expect(error.code).toBe('PRODUCT_UNAVAILABLE');
    } finally {
      await admin.updateProduct(adminAuth, id, { active: true });
    }
  });

  it('blocks deactivating a category that still has active products', async () => {
    const [category] = (await admin.listCategories(adminAuth)).filter((entry) => entry.slug === 'velas-aromaticas');
    const error = await rejection(admin.updateCategory(adminAuth, category.id, {
      slug: category.slug, name: category.name, description: category.description, active: false, sortOrder: category.sortOrder,
    }));
    expect(error).toMatchObject({ status: 409, code: 'CATEGORY_IN_USE' });
  });

  it('creates and renames a category', async () => {
    const created = await admin.createCategory(adminAuth, { slug: 'temporada', name: 'Temporada', active: true, sortOrder: 90 });
    const renamed = await admin.updateCategory(adminAuth, created.id, { slug: 'temporada', name: 'De temporada', active: true, sortOrder: 90 });
    expect(renamed.name).toBe('De temporada');
  });

  it('creates and updates promotions, which the database keeps inactive until checkout applies them', async () => {
    const input = { name: 'Bienvenida', code: 'BIENVENIDA10', kind: 'percentage', configuration: { percent: 10 }, active: false };
    const created = await admin.createPromotion(adminAuth, input);
    expect(created).toMatchObject({ name: 'Bienvenida', code: 'BIENVENIDA10', active: false });

    const updated = await admin.updatePromotion(adminAuth, created.id, { ...input, configuration: { percent: 15 } });
    expect(updated).toMatchObject({ active: false, configuration: { percent: 15 } });

    // Migration 009 forbids active promotions because checkout ignores them. Over
    // HTTP this is unreachable: the panel always sends active: false and the route
    // schema (adminPromotionSchema) only accepts false. This pins the last line of
    // defense, the database constraint itself.
    await expect(admin.updatePromotion(adminAuth, created.id, { ...input, active: true }))
      .rejects.toThrow(/promotions_disabled_until_checkout/);

    expect(await rejection(admin.updatePromotion(adminAuth, randomUUID(), { ...input }))).toMatchObject({ status: 404 });
  });

  // Known bug, planned for Cycle 1. The catalog seed upserts every field, so
  // running it again (as the deploy docs suggest) silently reverts prices and
  // texts the admin changed from the panel. Fix: seed only inserts missing rows.
  // When it lands this test starts failing: delete `.fails`.
  it.fails('keeps admin edits when the catalog seed runs again', async () => {
    const id = await productId('aromatica-150');
    await admin.updateProduct(adminAuth, id, { priceCop: 31_000 });
    await seedCatalog(db.ownerPool);
    const row = await db.ownerPool.query('SELECT price_cop FROM products WHERE id = $1', [id]);
    expect(row.rows[0].price_cop).toBe(31_000);
  });
});
