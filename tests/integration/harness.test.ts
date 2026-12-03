import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAuthContext } from '../../server/database/pool.js';
import { assertProductionDatabaseSecurity } from '../../server/database/production-checks.js';
import { createAdminAuth, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

/**
 * These tests do not exercise business logic. They prove the harness itself is
 * trustworthy: it runs the real migrations, seeds the catalog, and the services
 * under test connect with a role that cannot bypass row level security. If this
 * file ever fails, every other integration test result is suspect.
 */

// Tables that deliberately have no RLS. Anything new must either enable RLS or
// be added here with a reason in the PR.
//  - schema_migrations: migration bookkeeping, no application data.
//  - roles: four static role names, no personal data. The app role only has
//    SELECT on it (checked below), so GRANT is the access control.
const TABLES_WITHOUT_RLS = new Set(['schema_migrations', 'roles']);

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await db?.close();
});

describe('test database harness', () => {
  it('applies every migration and seeds the catalog', async () => {
    const products = await db.ownerPool.query<{ count: string }>('SELECT count(*) FROM products');
    const categories = await db.ownerPool.query<{ count: string }>('SELECT count(*) FROM categories');
    expect(Number(products.rows[0].count)).toBeGreaterThan(0);
    expect(Number(categories.rows[0].count)).toBeGreaterThan(0);
  });

  it('connects the services with a role that cannot bypass row level security', async () => {
    const role = await db.appPool.query<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean; owns_orders: boolean }>(
      `SELECT current_user, r.rolsuper, r.rolbypassrls,
              (SELECT pg_get_userbyid(relowner) = current_user FROM pg_class WHERE oid = 'orders'::regclass) AS owns_orders
         FROM pg_roles r WHERE r.rolname = current_user`,
    );
    expect(role.rows[0]).toMatchObject({ current_user: 'celestial_it_app', rolsuper: false, rolbypassrls: false, owns_orders: false });
  });

  it('has row level security enabled on every application table', async () => {
    const tables = await db.ownerPool.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'`,
    );
    const unprotected = tables.rows
      .filter((table) => !table.relrowsecurity && !TABLES_WITHOUT_RLS.has(table.relname))
      .map((table) => table.relname);
    expect(unprotected).toEqual([]);
  });

  it('keeps the tables exempt from RLS read-only for the app role', async () => {
    await expect(db.appPool.query("INSERT INTO roles (name) VALUES ('intruder')")).rejects.toThrow(/permission denied/);
    await expect(db.appPool.query("INSERT INTO schema_migrations (filename) VALUES ('intruder')")).rejects.toThrow(/permission denied/);
  });

  it('uses a role that passes the startup check the real API runs in production', async () => {
    // Proves "we test with the production role" instead of assuming it: the
    // owner connection must be refused and the restricted one accepted.
    const strict = await createTestDatabase();
    try {
      await createAdminAuth(strict.ownerPool);
      await createAdminAuth(strict.ownerPool);
      const production = { ...strict.env, NODE_ENV: 'production' as const, EXPECTED_ADMIN_COUNT: 2 };
      await expect(assertProductionDatabaseSecurity(strict.appPool, production)).resolves.toBeUndefined();
      await expect(assertProductionDatabaseSecurity(strict.ownerPool, production)).rejects.toThrow(/non-owner/);
    } finally {
      await strict.close();
    }
  });

  it('hides rows without a request context and reveals them to an admin', async () => {
    const admin = await createAdminAuth(db.ownerPool);

    const anonymous = await db.appPool.query('SELECT 1 FROM profiles WHERE user_id = $1', [admin.userId]);
    expect(anonymous.rowCount).toBe(0);

    const asAdmin = await withAuthContext(db.appPool, admin, (client) =>
      client.query('SELECT 1 FROM profiles WHERE user_id = $1', [admin.userId]));
    expect(asAdmin.rowCount).toBe(1);
  });
});
