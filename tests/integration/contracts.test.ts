import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import {
  adminOrderResponse, adminOverviewResponse, adminProductResponse, categoryResponse,
  createdGuestOrderResponse, paymentSettingsResponse, promotionResponse,
} from '../../shared/schemas.js';
import { PostgresAdminService } from '../../server/services/admin-service.js';
import { PostgresOrderService } from '../../server/services/order-service.js';
import type { AuthContext } from '../../server/types.js';
import {
  createAdminAuth, createTestDatabase, guestOrderInput, receiptFile, type TestDatabase,
} from './helpers/test-database.js';
import { stubStorage } from './helpers/storage-stub.js';

/**
 * The storefront and the admin panel infer their types from shared/contracts.ts.
 * These tests parse what the services really return, after the JSON round trip
 * the HTTP layer applies, so the types the clients rely on cannot drift from the
 * server without CI noticing.
 */

let db: TestDatabase;
let admin: PostgresAdminService;
let arrange: PostgresOrderService;
let guest: PostgresOrderService;
let adminAuth: AuthContext;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = new PostgresAdminService(db.appPool, db.env);
  // Owner connection for order creation: see the known bug in order-service.test.ts.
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

const wire = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

function expectContract(schema: ZodType, value: unknown) {
  const result = schema.safeParse(wire(value));
  expect(result.error?.issues ?? []).toEqual([]);
}

describe('API response contracts', () => {
  it('POST /orders: a guest order with its token and WhatsApp link', async () => {
    const created = await arrange.create(null, guestOrderInput());
    expectContract(createdGuestOrderResponse, created);
  });

  it('GET /admin/orders: orders in every state, with and without a receipt', async () => {
    const plain = await arrange.create(null, guestOrderInput({
      customerNote: 'Para regalo',
      shippingAddress: { fullName: 'Ana Gómez', phone: '3001234567', address: 'Calle 10 # 5-20', city: 'Medellín', notes: 'Portería' },
    }));
    const withReceipt = await arrange.create(null, guestOrderInput());
    await admin.confirmShipping(adminAuth, withReceipt.id, 8_000);
    await guest.attachReceipt(null, withReceipt.id, receiptFile, withReceipt.guestToken);

    const orders = await admin.listOrders(adminAuth);
    expect(orders.length).toBeGreaterThanOrEqual(2);
    expectContract(adminOrderResponse.array(), orders);
    expect(orders.find((order) => order.id === plain.id)).toMatchObject({ receiptUrl: null, customerNote: 'Para regalo' });
    expect(orders.find((order) => order.id === withReceipt.id)?.receiptUrl).toEqual(expect.any(String));
  });

  it('GET /admin/products: every seeded product', async () => {
    const products = await admin.listProducts(adminAuth);
    expect(products.length).toBeGreaterThan(0);
    expectContract(adminProductResponse.array(), products);
  });

  it('GET /admin/categories and /admin/promotions', async () => {
    await admin.createPromotion(adminAuth, {
      name: 'Bienvenida', code: 'BIENVENIDA10', kind: 'percentage', configuration: { percent: 10 }, active: false,
    });
    expectContract(categoryResponse.array(), await admin.listCategories(adminAuth));
    expectContract(promotionResponse.array(), await admin.listPromotions(adminAuth));
  });

  it('GET /admin/overview', async () => {
    expectContract(adminOverviewResponse, await admin.getOverview(adminAuth));
  });

  it('GET /payment-settings', async () => {
    await admin.updatePaymentSettings(adminAuth, { bankKey: 'nequi', accountHolder: 'Celestial', qrImageUrl: null, instructions: null });
    expectContract(paymentSettingsResponse, await admin.getPaymentSettings());
  });

  it('rejects a payload that drifts from the contract', () => {
    // Guards the guard: a missing or retyped field must be caught.
    const result = adminOverviewResponse.safeParse({ activeProducts: '3', pendingOrders: 0 });
    expect(result.success).toBe(false);
  });
});
