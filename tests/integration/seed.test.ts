import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedCatalog } from '../../scripts/lib/seed.js';
import { products } from '../../data/catalog.js';
import { createTestDatabase, type TestDatabase } from './helpers/test-database.js';

/**
 * The catalog seed fills an empty database. Once the shop is running the panel
 * is the source of truth, so running the seed again (as the deploy docs suggest)
 * must never revert something the admin changed.
 */

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await db?.close();
});

async function idOf(externalId: string) {
  const result = await db.ownerPool.query<{ id: string }>('SELECT id FROM products WHERE external_id = $1', [externalId]);
  return result.rows[0].id;
}

describe('seedCatalog', () => {
  it('reports how many products it inserted, none when the catalog is already there', async () => {
    expect(await seedCatalog(db.ownerPool)).toBe(0);
  });

  it('keeps the category the admin moved a product to', async () => {
    const id = await idOf('aromatica-150');
    const target = await db.ownerPool.query<{ id: string }>("SELECT id FROM categories WHERE slug = 'navidad'");
    await db.ownerPool.query('DELETE FROM product_categories WHERE product_id = $1', [id]);
    await db.ownerPool.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)', [id, target.rows[0].id]);

    await seedCatalog(db.ownerPool);

    const after = await db.ownerPool.query<{ slug: string }>(
      'SELECT c.slug FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = $1', [id],
    );
    expect(after.rows).toEqual([{ slug: 'navidad' }]);
  });

  it('keeps the photo gallery the admin uploaded', async () => {
    const id = await idOf('aromatica-300');
    await db.ownerPool.query('DELETE FROM product_images WHERE product_id = $1', [id]);
    await db.ownerPool.query(
      "INSERT INTO product_images (product_id, image_path, alt_text, sort_order) VALUES ($1, 'https://cdn.test/foto-real.jpg', 'Foto real', 0)",
      [id],
    );

    await seedCatalog(db.ownerPool);

    const after = await db.ownerPool.query<{ image_path: string }>('SELECT image_path FROM product_images WHERE product_id = $1', [id]);
    expect(after.rows).toEqual([{ image_path: 'https://cdn.test/foto-real.jpg' }]);
  });

  it('keeps edited text and prices, and a product the admin switched off', async () => {
    const id = await idOf('nav-ice-glass');
    await db.ownerPool.query(
      "UPDATE products SET name = 'Nombre nuevo', description = 'Texto nuevo', price_cop = 31000, active = false WHERE id = $1", [id],
    );

    await seedCatalog(db.ownerPool);

    const after = await db.ownerPool.query('SELECT name, description, price_cop, active FROM products WHERE id = $1', [id]);
    expect(after.rows[0]).toEqual({ name: 'Nombre nuevo', description: 'Texto nuevo', price_cop: 31_000, active: false });
  });

  it('inserts a missing product with its category and gallery', async () => {
    const reference = products.find((product) => product.id === 'aromatica-150');
    if (!reference) throw new Error('Reference product is missing from the catalog.');
    await db.ownerPool.query('DELETE FROM products WHERE external_id = $1', [reference.id]);

    expect(await seedCatalog(db.ownerPool)).toBe(1);

    const id = await idOf(reference.id);
    const categories = await db.ownerPool.query('SELECT 1 FROM product_categories WHERE product_id = $1', [id]);
    const images = await db.ownerPool.query('SELECT 1 FROM product_images WHERE product_id = $1', [id]);
    expect(categories.rowCount).toBe(1);
    expect(images.rowCount).toBe((reference.images ?? [reference.image]).length);
  });
});
