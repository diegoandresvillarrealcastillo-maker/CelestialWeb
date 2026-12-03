import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Pool } from 'pg';

/**
 * Applies every pending SQL file in `migrationsDir`, in filename order.
 * The whole discovery/apply sequence is serialized with an advisory lock so two
 * concurrent deploys can never both decide that a migration is missing.
 * The pool must not impose a statement timeout shorter than the migrations need.
 */
export async function applyMigrations(
  pool: Pool,
  migrationsDir = resolve('migrations'),
  log: (message: string) => void = console.log,
) {
  const client = await pool.connect();
  try {
    await client.query('SET statement_timeout = 0');
    await client.query("SELECT pg_advisory_lock(hashtext('celestial-migrations'))");
    try {
      await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
      const files = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
      for (const filename of files) {
        await client.query('BEGIN');
        try {
          const found = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [filename]);
          if (!found.rowCount) {
            const sql = await readFile(resolve(migrationsDir, filename), 'utf8');
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
            log(`Applied ${filename}`);
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('celestial-migrations'))");
    }
  } finally {
    client.release();
  }
}
