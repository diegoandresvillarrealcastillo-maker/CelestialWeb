import { loadEnv } from '../server/config/env.js';
import { createPool } from '../server/database/pool.js';
import { applyMigrations } from './lib/migrate.js';

const env = loadEnv();
const pool = createPool(env, { statement: 0, query: 0 });

try {
  await applyMigrations(pool);
} finally {
  await pool.end();
}
