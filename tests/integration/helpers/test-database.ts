import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { vi } from 'vitest';
import { applyMigrations } from '../../../scripts/lib/migrate.js';
import { seedCatalog } from '../../../scripts/lib/seed.js';
import { loadEnv, type AppEnv } from '../../../server/config/env.js';
import { createPool } from '../../../server/database/pool.js';
import type { AuthContext } from '../../../server/types.js';

/**
 * Integration-test database factory.
 *
 * Every test file gets its own throwaway database, built with the same
 * migration and seed code used in deployments. Services under test connect with
 * a LOGIN role that inherits from `celestial_app` (the production API role):
 * not a superuser, not the table owner, no BYPASSRLS. That means row level
 * security is genuinely enforced, exactly as it is in production.
 */

const APP_LOGIN_ROLE = 'celestial_it_app';
const APP_LOGIN_PASSWORD = 'celestial_it_app';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export type TestDatabase = {
  name: string;
  /** Environment for services; its DATABASE_URL points at the restricted app role. */
  env: AppEnv;
  /** Owner connection (superuser in CI). Bypasses RLS: use it only to arrange and inspect data. */
  ownerPool: Pool;
  /** Restricted connection used by the services under test. */
  appPool: Pool;
  close(): Promise<void>;
};

function baseUrl(): URL {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Point it at a local PostgreSQL superuser connection, e.g. '
      + 'postgres://user:password@localhost:5432/postgres, then run `npm run test:integration`.',
    );
  }
  const url = new URL(raw);
  // The harness creates and drops databases and creates a login role. Never let
  // it touch a remote cluster by accident (for example a production Supabase).
  if (!LOCAL_HOSTS.has(url.hostname) && process.env.ALLOW_REMOTE_TEST_DATABASE !== 'true') {
    throw new Error(`Refusing to run integration tests against non-local host "${url.hostname}".`);
  }
  return url;
}

function serviceEnv(databaseUrl: string): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    DATABASE_SSL: 'false',
    IP_HASH_SECRET: 'i'.repeat(32),
    ORDER_TOKEN_SECRET: 'o'.repeat(32),
    SUPABASE_URL: 'https://storage.test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
    WHATSAPP_NUMBER: '573001112233',
    WEB_ORIGIN: 'http://localhost:3000',
  });
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const base = baseUrl();
  const name = `celestial_it_${Date.now()}_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  if (!/^celestial_it_[0-9]+_[0-9a-f]{8}$/.test(name)) throw new Error('Unsafe temporary database name.');

  const adminPool = new Pool({ connectionString: base.toString(), max: 1 });
  await adminPool.query(`CREATE DATABASE "${name}"`);

  const ownerUrl = new URL(base);
  ownerUrl.pathname = `/${name}`;
  const appUrl = new URL(ownerUrl);
  appUrl.username = APP_LOGIN_ROLE;
  appUrl.password = APP_LOGIN_PASSWORD;

  const ownerPool = createPool(serviceEnv(ownerUrl.toString()), { statement: 0, query: 0 });
  const appPool = createPool(serviceEnv(appUrl.toString()));

  const dropDatabase = async () => {
    // pool.end() resolves before the sockets are really closed. Terminating
    // sessions that are still shutting down makes the client emit an unhandled
    // 'error', so wait for them to disappear and keep FORCE only as a safety net.
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const open = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1', [name]);
      if (open.rows[0].n === 0) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    await adminPool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await adminPool.end();
  };

  try {
    await applyMigrations(ownerPool, resolve('migrations'), () => undefined);
    await seedCatalog(ownerPool);
    await ownerPool.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_LOGIN_ROLE}') THEN
        CREATE ROLE ${APP_LOGIN_ROLE} LOGIN PASSWORD '${APP_LOGIN_PASSWORD}'
          NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE IN ROLE celestial_app;
      END IF;
    END $$`);
  } catch (error) {
    await Promise.allSettled([ownerPool.end(), appPool.end()]);
    await dropDatabase();
    throw error;
  }

  return {
    name,
    env: serviceEnv(appUrl.toString()),
    ownerPool,
    appPool,
    async close() {
      await Promise.allSettled([appPool.end(), ownerPool.end()]);
      await dropDatabase();
    },
  };
}

let adminCounter = 0;

/** Inserts an active administrator and returns the auth context services expect. */
export async function createAdminAuth(ownerPool: Pool): Promise<AuthContext> {
  const email = `admin-${Date.now()}-${adminCounter += 1}@example.test`;
  const user = await ownerPool.query<{ id: string }>(
    "INSERT INTO users (email, password_hash, email_verified_at) VALUES ($1, 'not-a-real-hash', now()) RETURNING id",
    [email],
  );
  const userId = user.rows[0].id;
  await ownerPool.query("INSERT INTO profiles (user_id, full_name) VALUES ($1, 'Admin de pruebas')", [userId]);
  await ownerPool.query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'admin'", [userId]);
  return {
    userId, sessionId: randomUUID(), sessionHash: 'test', csrfHash: 'test',
    email, roles: ['admin'], fullName: 'Admin de pruebas', phone: null, emailVerified: true,
  };
}

/** A canonical, valid guest order input. Override any field per test. */
export function guestOrderInput(overrides: Record<string, unknown> = {}) {
  return {
    guestEmail: 'comprador@example.test',
    privacyAccepted: true as const,
    items: [{ productId: 'aromatica-300', quantity: 2, selectedOptions: { fragrance: 'Café' } }],
    shippingAddress: { fullName: 'Ana Gómez', phone: '3001234567', address: 'Calle 10 # 5-20', city: 'Medellín' },
    idempotencyKey: randomUUID(),
    ...overrides,
  };
}

/** Minimal valid PNG header, enough for the server's magic-byte validation. */
export const receiptFile = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
  mimetype: 'image/png',
  originalname: 'comprobante.png',
};

/**
 * Replaces global fetch so Supabase Storage calls (receipt upload, signed URLs)
 * succeed without network. Returns the list of URLs requested.
 */
export function stubStorage(): string[] {
  const requested: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    if (url.includes('/object/sign/')) {
      return new Response(JSON.stringify({ signedURL: '/object/sign/payment-receipts/test?token=t' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }));
  return requested;
}
