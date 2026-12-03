import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../server/http/errors.js';
import { PostgresAdminService } from '../../server/services/admin-service.js';
import { PostgresOrderService } from '../../server/services/order-service.js';
import {
  createAdminAuth, createTestDatabase, guestOrderInput, receiptFile, type TestDatabase,
} from './helpers/test-database.js';
import { stubStorage } from './helpers/storage-stub.js';

/**
 * Characterization tests: they pin what PostgresOrderService does today against a
 * real database with row level security enforced. When a test describes behavior
 * we already know is wrong, it says so and names the cycle that will change it.
 */

let db: TestDatabase;
/** Every service call in this file uses the production role, so row level security applies. */
let orders: PostgresOrderService;
let admin: PostgresAdminService;

beforeAll(async () => {
  db = await createTestDatabase();
  orders = new PostgresOrderService(db.appPool, db.env);
  admin = new PostgresAdminService(db.appPool, db.env);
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

describe('PostgresOrderService.create (guest)', () => {
  it('lets a guest create an order with the production database role', async () => {
    // Regression: create() used to lock the product rows with FOR SHARE, which
    // PostgreSQL checks against the UPDATE policy, so a guest saw no products.
    const created = await orders.create(null, guestOrderInput());
    expect(created.status).toBe('pending');
  });

  it('prices the order from the database and returns a guest token and WhatsApp link', async () => {
    const created = await orders.create(null, guestOrderInput());

    // aromatica-300 costs 40.000; quantity 2. The client never sends a price.
    expect(created).toMatchObject({
      status: 'pending', paymentStatus: 'pending', currency: 'COP',
      subtotalCop: 80_000, shippingCop: 0, totalCop: 80_000, shippingConfirmed: false,
      items: [{ productName: 'Vela aromática 300 g', quantity: 2, unitPriceCop: 40_000, lineTotalCop: 80_000 }],
    });
    expect(created.guestToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.whatsappUrl).toContain('https://wa.me/573001112233?text=');
    expect(decodeURIComponent(created.whatsappUrl)).toContain(`Nuevo pedido Celestial #${created.orderNumber}`);

    const stored = await db.ownerPool.query('SELECT user_id, guest_email, guest_token_hash, total_cop FROM orders WHERE id = $1', [created.id]);
    expect(stored.rows[0]).toMatchObject({ user_id: null, guest_email: 'comprador@example.test', total_cop: 80_000 });
    // Only a hash of the token is stored, never the token itself.
    expect(stored.rows[0].guest_token_hash).not.toBe(created.guestToken);
  });

  it('ignores any price the client tries to send', async () => {
    const created = await orders.create(null, guestOrderInput({
      items: [{ productId: 'nav-ice-glass', quantity: 1, selectedOptions: {}, unitPriceCop: 1, priceCop: 1 }],
    }));
    expect(created.totalCop).toBe(22_000);
  });

  it('uses the option price when the product defines per-option prices', async () => {
    const created = await orders.create(null, guestOrderInput({
      items: [{
        productId: 'nav-spiral', quantity: 1,
        selectedOptions: { color: 'Tonos pastel a elección', option: 'Kit x3: $30.000' },
      }],
    }));
    expect(created.totalCop).toBe(30_000);
  });

  it('requires an email when there is no account', async () => {
    const error = await rejection(orders.create(null, guestOrderInput({ guestEmail: undefined })));
    expect(error).toMatchObject({ status: 422, code: 'GUEST_EMAIL_REQUIRED' });
  });

  it('rejects unknown or inactive products', async () => {
    const unknown = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'does-not-exist', quantity: 1, selectedOptions: {} }],
    })));
    expect(unknown).toMatchObject({ status: 409, code: 'PRODUCT_UNAVAILABLE' });

    await db.ownerPool.query("UPDATE products SET active = false WHERE external_id = 'nav-ice-glass'");
    try {
      const inactive = await rejection(orders.create(null, guestOrderInput({
        items: [{ productId: 'nav-ice-glass', quantity: 1, selectedOptions: {} }],
      })));
      expect(inactive.code).toBe('PRODUCT_UNAVAILABLE');
    } finally {
      await db.ownerPool.query("UPDATE products SET active = true WHERE external_id = 'nav-ice-glass'");
    }
  });

  it('validates product options', async () => {
    const missing = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'aromatica-300', quantity: 1, selectedOptions: {} }],
    })));
    expect(missing).toMatchObject({ status: 422, code: 'PRODUCT_OPTION_REQUIRED' });

    const invalid = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'aromatica-300', quantity: 1, selectedOptions: { fragrance: 'Pino' } }],
    })));
    expect(invalid).toMatchObject({ status: 422, code: 'INVALID_PRODUCT_OPTION' });

    const unknownKey = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'aromatica-300', quantity: 1, selectedOptions: { fragrance: 'Café', engraving: 'Ana' } }],
    })));
    expect(unknownKey).toMatchObject({ status: 422, code: 'INVALID_PRODUCT_OPTION' });
  });

  it('refuses products that need a quote', async () => {
    const error = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'wax-160', quantity: 1, selectedOptions: { fragrance: 'Vainilla', option: 'Nubes' } }],
    })));
    expect(error).toMatchObject({ status: 409, code: 'PRODUCT_REQUIRES_QUOTE' });
  });

  it('rejects totals above the cap', async () => {
    const error = await rejection(orders.create(null, guestOrderInput({
      items: [{ productId: 'nav-ice-glass', quantity: 100_000, selectedOptions: {} }],
    })));
    expect(error).toMatchObject({ status: 422, code: 'ORDER_TOTAL_TOO_HIGH' });
  });

  it('writes nothing when validation fails halfway through', async () => {
    const before = await db.ownerPool.query<{ count: string }>('SELECT count(*) FROM orders');
    await rejection(orders.create(null, guestOrderInput({
      items: [
        { productId: 'nav-ice-glass', quantity: 1, selectedOptions: {} },
        { productId: 'aromatica-300', quantity: 1, selectedOptions: { fragrance: 'Pino' } },
      ],
    })));
    const after = await db.ownerPool.query<{ count: string }>('SELECT count(*) FROM orders');
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });
});

describe('PostgresOrderService.create idempotency', () => {
  it('returns the same order, with the same token, when the request is repeated', async () => {
    const input = guestOrderInput();
    const first = await orders.create(null, input);
    const second = await orders.create(null, { ...input });

    expect(second.id).toBe(first.id);
    expect(second.orderNumber).toBe(first.orderNumber);
    expect(second.guestToken).toBe(first.guestToken);
    const count = await db.ownerPool.query<{ count: string }>('SELECT count(*) FROM orders WHERE id = $1', [first.id]);
    expect(count.rows[0].count).toBe('1');
  });

  it('creates a single order when the same request arrives concurrently', async () => {
    const input = guestOrderInput();
    const results = await Promise.all(Array.from({ length: 5 }, () => orders.create(null, { ...input })));
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
  });

  it('rejects the same key reused for a different order', async () => {
    const input = guestOrderInput();
    await orders.create(null, input);
    const error = await rejection(orders.create(null, { ...input, customerNote: 'Otra nota' }));
    expect(error).toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('treats different keys as different orders', async () => {
    const first = await orders.create(null, guestOrderInput());
    const second = await orders.create(null, guestOrderInput());
    expect(second.id).not.toBe(first.id);
    expect(second.guestToken).not.toBe(first.guestToken);
  });
});

describe('PostgresOrderService.create while prices change', () => {
  it('records one consistent price per order when an admin edits the price at the same time', async () => {
    // create() takes no row lock on products. This pins why that is safe: every
    // order carries a single snapshot of the price it read, never a mix.
    const adminAuth = await createAdminAuth(db.ownerPool);
    const product = await db.ownerPool.query<{ id: string }>("SELECT id FROM products WHERE external_id = 'nav-ice-glass'");
    const input = () => guestOrderInput({ items: [{ productId: 'nav-ice-glass', quantity: 2, selectedOptions: {} }] });
    try {
      const placing = Array.from({ length: 8 }, () => orders.create(null, input()));
      const editing = admin.updateProduct(adminAuth, product.rows[0].id, { priceCop: 25_000 });
      const placed = await Promise.all(placing);
      await editing;

      for (const order of placed) {
        expect([44_000, 50_000]).toContain(order.subtotalCop);
        const lines = await db.ownerPool.query<{ total: string }>('SELECT sum(line_total_cop) AS total FROM order_items WHERE order_id = $1', [order.id]);
        expect(Number(lines.rows[0].total)).toBe(order.subtotalCop);
      }
    } finally {
      await db.ownerPool.query("UPDATE products SET price_cop = 22000 WHERE external_id = 'nav-ice-glass'");
    }
  });
});

describe('PostgresOrderService.getGuest', () => {
  it('returns the order only for the matching token', async () => {
    const created = await orders.create(null, guestOrderInput());

    const found = await orders.getGuest(created.id, created.guestToken!);
    expect(found).toMatchObject({ id: created.id, status: 'pending', totalCop: 80_000, shippingConfirmed: false });

    expect(await orders.getGuest(created.id, 'not-the-token')).toBeNull();
    expect(await orders.getGuest(randomUUID(), created.guestToken!)).toBeNull();

    const other = await orders.create(null, guestOrderInput());
    expect(await orders.getGuest(created.id, other.guestToken!)).toBeNull();
  });
});

describe('PostgresOrderService.attachReceipt (guest)', () => {
  async function newOrder() {
    const created = await orders.create(null, guestOrderInput());
    return { id: created.id, token: created.guestToken! };
  }

  it('is blocked until an admin confirms shipping', async () => {
    const { id, token } = await newOrder();
    const error = await rejection(orders.attachReceipt(null, id, receiptFile, token));
    expect(error).toMatchObject({ status: 409, code: 'SHIPPING_NOT_CONFIRMED' });
  });

  it('rejects a wrong or missing token', async () => {
    const { id } = await newOrder();
    // With RLS binding the update to the token, a wrong token cannot even see the order.
    const wrong = await rejection(orders.attachReceipt(null, id, receiptFile, 'wrong-token'));
    expect(wrong.status).toBe(404);
    const missing = await rejection(orders.attachReceipt(null, id, receiptFile));
    expect(missing.status).toBe(404);
  });

  it('moves the payment to pending_verification once shipping is confirmed, then refuses a second receipt', async () => {
    const { id, token } = await newOrder();
    const adminAuth = await createAdminAuth(db.ownerPool);
    await admin.confirmShipping(adminAuth, id, 8_000);

    const attached = await orders.attachReceipt(null, id, receiptFile, token);
    expect(attached).toMatchObject({ id, paymentStatus: 'pending_verification' });

    const again = await rejection(orders.attachReceipt(null, id, receiptFile, token));
    expect(again).toMatchObject({ status: 409, code: 'RECEIPT_NOT_ALLOWED' });

    const audit = await db.ownerPool.query("SELECT action FROM audit_logs WHERE resource_id = $1 AND action = 'order.receipt_uploaded'", [id]);
    expect(audit.rowCount).toBe(1);
  });

  it('accepts a new receipt after the admin rejects the first one', async () => {
    const { id, token } = await newOrder();
    const adminAuth = await createAdminAuth(db.ownerPool);
    await admin.confirmShipping(adminAuth, id, 8_000);
    await orders.attachReceipt(null, id, receiptFile, token);
    await admin.decidePayment(adminAuth, id, 'rejected');

    const retry = await orders.attachReceipt(null, id, receiptFile, token);
    expect(retry.paymentStatus).toBe('pending_verification');
  });

  it('rejects files whose content is not an image', async () => {
    const { id, token } = await newOrder();
    const adminAuth = await createAdminAuth(db.ownerPool);
    await admin.confirmShipping(adminAuth, id, 8_000);
    const error = await rejection(orders.attachReceipt(
      null, id, { ...receiptFile, buffer: Buffer.from('<?php echo 1; ?>') }, token,
    ));
    expect(error).toMatchObject({ status: 400, code: 'INVALID_FILE_CONTENT' });
  });
});
