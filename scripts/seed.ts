import { loadEnv } from '../server/config/env.js';
import { createPool } from '../server/database/pool.js';
import { seedCatalog } from './lib/seed.js';

const env = loadEnv();
const pool = createPool(env);

try {
  const inserted = await seedCatalog(pool);
  console.log(inserted ? `Seeded ${inserted} new products` : 'Catalog already seeded, nothing to insert');
} finally {
  await pool.end();
}
