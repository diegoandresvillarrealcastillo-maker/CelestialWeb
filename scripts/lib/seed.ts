import type { Pool } from 'pg';
import { products } from '../../data/catalog.js';
import { inTransaction } from '../../server/database/pool.js';

const categorySlugs: Record<string, string> = {
  'Velas aromáticas': 'velas-aromaticas', 'Wax melts': 'wax-melts', Bouquets: 'bouquets',
  Recordatorios: 'recordatorios', Navidad: 'navidad',
};

/**
 * Inserts the products of data/catalog.ts that are not in the database yet, with
 * their category and gallery, and returns how many it inserted. Products that
 * already exist are left exactly as they are: after the first run the admin panel
 * is the source of truth, and running the seed again must not revert its edits.
 */
export async function seedCatalog(pool: Pool): Promise<number> {
  return inTransaction(pool, async (client) => {
    let inserted = 0;
    for (const product of products) {
      const result = await client.query<{ id: string }>(
        `INSERT INTO products (
          external_id, slug, name, description, price_cop, price_max_cop, price_label, image_path,
          dimensions, weight, colors, fragrances, options, option_prices, features, availability, collection,
          source_catalog, source_page, featured, popular, reference_image, requires_consultation
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14::jsonb,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23)
        ON CONFLICT (external_id) DO NOTHING
        RETURNING id`,
        [
          product.id, product.slug, product.name, product.description, product.priceCop,
          product.priceMaxCop ?? null, product.priceLabel ?? null, product.image,
          product.dimensions ?? null, product.weight ?? null, JSON.stringify(product.colors ?? []),
          JSON.stringify(product.fragrances ?? []), JSON.stringify(product.options ?? []), JSON.stringify(product.optionPrices ?? {}),
          JSON.stringify(product.features), product.availability, product.collection,
          product.source.catalog, product.source.page, product.featured ?? false,
          product.popular ?? false, product.referenceImage ?? false, product.requiresConsultation ?? false,
        ],
      );
      if (!result.rows.length) continue;
      inserted += 1;
      const productId = result.rows[0].id;
      const category = await client.query<{ id: string }>('SELECT id FROM categories WHERE slug = $1', [categorySlugs[product.category]]);
      await client.query(
        'INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)',
        [productId, category.rows[0].id],
      );
      for (const [index, path] of (product.images ?? [product.image]).entries()) {
        await client.query(
          'INSERT INTO product_images (product_id, image_path, alt_text, sort_order) VALUES ($1, $2, $3, $4)',
          [productId, path, product.name, index],
        );
      }
    }
    return inserted;
  });
}
