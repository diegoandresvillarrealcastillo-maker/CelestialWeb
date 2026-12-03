import { loadEnv } from '../server/config/env.js';
import { createPool } from '../server/database/pool.js';
import { seedCatalog } from './lib/seed.js';

const env = loadEnv();
const pool = createPool(env);

try {
  console.log(`Seeded ${await seedCatalog(pool)} products`);
} finally {
  await pool.end();
}
