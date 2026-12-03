import { z } from 'zod';

/**
 * Everything that crosses the wire between the storefront, the admin panel and
 * the API, written once as zod schemas: what the API accepts (requests) and what
 * it returns (responses).
 *
 * This module imports only zod. Keep it that way: the server resolves relative
 * imports with NodeNext (explicit `.js`) while the Next.js bundler cannot resolve
 * `.js` to `.ts`, so an import between shared files would break one of the two.
 * The browser imports types from here (`import type`), so nothing ships in the
 * bundle unless a component imports a schema as a value on purpose.
 */

// ---------------------------------------------------------------- Requests

const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string()
  .min(12, 'Usa al menos 12 caracteres.')
  .max(128)
  .regex(/[a-záéíóúñ]/i, 'Incluye una letra.')
  .regex(/[A-ZÁÉÍÓÚÑ]/, 'Incluye una mayúscula.')
  .regex(/[0-9]/, 'Incluye un número.')
  .regex(/[^\p{L}\p{N}\s]/u, 'Incluye un símbolo.');

export const loginSchema = z.object({ email, password: z.string().min(1).max(128) }).strict();
export const forgotPasswordSchema = z.object({ email, hpVerify: z.string().max(0).optional() }).strict();
export const resetPasswordSchema = z.object({ token: z.string().min(32).max(200), password }).strict();
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }).strict();
export const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(30).regex(/^[+0-9 ()-]+$/).nullable().optional(),
  avatarUrl: z.string().url().max(500).nullable().optional(),
}).strict();

export const productQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  collection: z.enum(['general', 'navidad']).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  available: z.enum(['true', 'false']).optional(),
  sort: z.enum(['popular', 'price-asc', 'price-desc', 'newest']).default('popular'),
  limit: z.coerce.number().int().min(1).max(100).default(48),
}).strict();

export const orderSchema = z.object({
  guestEmail: email.optional(),
  privacyAccepted: z.literal(true),
  items: z.array(z.object({
    productId: z.string().min(3).max(80).regex(/^[a-zA-Z0-9-]+$/),
    quantity: z.number().int().min(1).max(99),
    selectedOptions: z.record(z.string(), z.string().trim().max(100)).default({}),
  }).strict()).min(1).max(30),
  shippingAddress: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(30).regex(/^[+0-9 ()-]+$/),
    address: z.string().trim().min(5).max(180),
    city: z.string().trim().min(2).max(100),
    notes: z.string().trim().max(200).optional(),
  }).strict(),
  customerNote: z.string().trim().max(500).optional(),
}).strict();

export const adminProductSchema = z.object({
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().min(10).max(3000).optional(),
  priceCop: z.number().int().min(1).max(100_000_000).optional(),
  priceMaxCop: z.number().int().min(0).max(100_000_000).nullable().optional(),
  priceLabel: z.string().trim().max(120).nullable().optional(),
  imagePath: z.string().trim().max(500)
    .regex(/^\/images\/[a-zA-Z0-9_./-]+$|^https:\/\/[a-zA-Z0-9.-]+\.supabase\.co\/storage\/v1\/object\/public\/[a-zA-Z0-9_./-]+$/)
    .optional(),
  dimensions: z.string().trim().max(120).nullable().optional(),
  weight: z.string().trim().max(60).nullable().optional(),
  colors: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  fragrances: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  options: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  optionPrices: z.record(z.string().trim().min(1).max(100), z.number().int().min(0).max(100_000_000)).optional(),
  requiresConsultation: z.boolean().optional(),
  features: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  availability: z.string().trim().min(2).max(60).optional(),
  collection: z.enum(['general', 'navidad']).optional(),
  featured: z.boolean().optional(),
  popular: z.boolean().optional(),
  active: z.boolean().optional(),
  categoryId: z.string().uuid().optional(),
}).strict();

export const orderStatusSchema = z.enum(['pending', 'confirmed', 'preparing', 'shipped', 'completed', 'cancelled']);
export const paymentStatusSchema = z.enum(['pending', 'pending_verification', 'verified', 'rejected']);

export const adminOrderUpdateSchema = z.object({
  status: orderStatusSchema,
}).strict();

export const adminShippingSchema = z.object({
  shippingCop: z.number().int().min(0).max(100_000_000),
}).strict();

export const adminOrderNotificationQuerySchema = z.object({
  after: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
}).strict();

export const adminPaymentDecisionSchema = z.object({
  decision: z.enum(['verified', 'rejected']),
}).strict();

export const paymentSettingsSchema = z.object({
  bankKey: z.string().trim().max(200).nullable().optional(),
  accountHolder: z.string().trim().max(200).nullable().optional(),
  qrImageUrl: z.string().trim().max(500)
    .regex(/^\/images\/[a-zA-Z0-9_./-]+$|^https:\/\/[a-zA-Z0-9.-]+\.supabase\.co\/storage\/v1\/object\/public\/[a-zA-Z0-9_./-]+$/)
    .nullable().optional(),
  instructions: z.string().trim().max(1000).nullable().optional(),
}).strict();

export const adminCategorySchema = z.object({
  slug: z.string().trim().min(2).max(90).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
}).strict();

export const adminPromotionSchema = z.object({
  name: z.string().trim().min(2).max(140),
  code: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/).nullable().optional(),
  kind: z.enum(['percentage', 'fixed', 'bundle']),
  configuration: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).refine((value) => Object.keys(value).length <= 20),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  active: z.literal(false).default(false),
}).strict();

// --------------------------------------------------------------- Responses

/**
 * Responses: what the API returns.
 *
 * - The storefront and the admin panel infer their types from them with
 *   `import type`, so nothing here ships in the browser bundle.
 * - tests/integration/contracts.test.ts parses the real output of the services
 *   against them (after a JSON round trip, exactly as it travels), so a change
 *   on the server that would break a client fails in CI instead of in the panel.
 *
 * Objects are not strict on purpose: the server may add fields without breaking
 * clients, but it may not remove or retype one.
 */

export const orderLineResponse = z.object({
  productName: z.string(),
  quantity: z.number().int(),
  selectedOptions: z.record(z.string(), z.string()),
  unitPriceCop: z.number().int(),
  lineTotalCop: z.number().int(),
});

const shippingAddressResponse = z.object({
  fullName: z.string(), phone: z.string(), address: z.string(), city: z.string(), notes: z.string().optional(),
});

/** What POST /orders returns. `guestToken` exists only for orders without an account. */
export const createdOrderResponse = z.object({
  id: z.string(),
  orderNumber: z.string(),
  createdAt: z.string(),
  status: orderStatusSchema,
  paymentStatus: paymentStatusSchema,
  currency: z.string(),
  subtotalCop: z.number().int(),
  discountCop: z.number().int(),
  shippingCop: z.number().int(),
  totalCop: z.number().int(),
  shippingConfirmed: z.boolean(),
  shippingNotice: z.string(),
  items: z.array(orderLineResponse),
  whatsappUrl: z.string(),
  guestToken: z.string().optional(),
});
export const createdGuestOrderResponse = createdOrderResponse.required({ guestToken: true });

export const paymentSettingsResponse = z.object({
  bankKey: z.string().nullable(),
  accountHolder: z.string().nullable(),
  qrImageUrl: z.string().nullable(),
  instructions: z.string().nullable(),
});

export const adminOrderResponse = z.object({
  id: z.string(),
  orderNumber: z.string(),
  status: orderStatusSchema,
  paymentStatus: paymentStatusSchema,
  receiptUrl: z.string().nullable(),
  subtotalCop: z.number().int(),
  shippingCop: z.number().int(),
  totalCop: z.number().int(),
  shippingConfirmed: z.boolean(),
  createdAt: z.string(),
  email: z.string(),
  customerName: z.string().nullable(),
  isGuest: z.boolean(),
  shippingAddress: shippingAddressResponse,
  customerNote: z.string().nullable(),
  items: z.array(orderLineResponse),
});

export const adminProductResponse = z.object({
  id: z.string(),
  externalId: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  priceCop: z.number().int(),
  priceMaxCop: z.number().int().nullable(),
  priceLabel: z.string().nullable(),
  image: z.string(),
  dimensions: z.string().nullable(),
  weight: z.string().nullable(),
  colors: z.array(z.string()),
  fragrances: z.array(z.string()),
  options: z.array(z.string()),
  optionPrices: z.record(z.string(), z.number().int()),
  features: z.array(z.string()),
  availability: z.string(),
  collection: z.enum(['general', 'navidad']),
  featured: z.boolean(),
  popular: z.boolean(),
  referenceImage: z.boolean(),
  requiresConsultation: z.boolean(),
  active: z.boolean(),
  categories: z.array(z.string()),
  images: z.array(z.object({ path: z.string(), alt: z.string().nullable(), order: z.number().int() })),
});

export const categoryResponse = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  active: z.boolean(),
  sortOrder: z.number().int(),
});

export const promotionResponse = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  kind: z.enum(['percentage', 'fixed', 'bundle']),
  configuration: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  active: z.boolean(),
});

export const adminOverviewResponse = z.object({
  activeProducts: z.number().int(),
  pendingOrders: z.number().int(),
  pendingPaymentVerification: z.number().int(),
  ordersToday: z.number().int(),
  confirmedRevenueCop: z.number().int(),
});

export type OrderLine = z.infer<typeof orderLineResponse>;
export type CreatedOrder = z.infer<typeof createdOrderResponse>;
export type CreatedGuestOrder = z.infer<typeof createdGuestOrderResponse>;
export type PaymentSettings = z.infer<typeof paymentSettingsResponse>;
export type AdminOrder = z.infer<typeof adminOrderResponse>;
export type AdminProduct = z.infer<typeof adminProductResponse>;
export type Category = z.infer<typeof categoryResponse>;
export type Promotion = z.infer<typeof promotionResponse>;
export type AdminOverview = z.infer<typeof adminOverviewResponse>;
