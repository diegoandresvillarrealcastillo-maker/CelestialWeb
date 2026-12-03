import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPool } from '../../server/database/pool.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await db?.close();
});

describe('connection pool resilience', () => {
  it('keeps serving queries after the database drops an idle connection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const uncaught: Error[] = [];
    const record = (error: Error) => { uncaught.push(error); };
    process.on('uncaughtException', record);

    const pool = createPool(db.env);
    try {
      await pool.query('SELECT 1');
      expect(pool.idleCount).toBe(1);

      // What a Supabase pooler timeout or a database restart does to an idle client.
      await db.ownerPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
          WHERE datname = current_database() AND usename = $1 AND pid <> pg_backend_pid()`,
        ['celestial_it_app'],
      );
      for (let attempt = 0; attempt < 100 && pool.totalCount > 0; attempt += 1) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 20));
      }

      expect(uncaught).toEqual([]);
      expect(pool.totalCount).toBe(0);
      await expect(pool.query('SELECT 1 AS ok')).resolves.toMatchObject({ rows: [{ ok: 1 }] });
    } finally {
      process.off('uncaughtException', record);
      await pool.end();
    }
  });
});
