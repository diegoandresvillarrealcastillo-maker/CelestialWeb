import Link from 'next/link';
import type { AdminProduct as Product, Category } from '@/shared/schemas';
import type { AdminTabProps } from './types';

type Props = AdminTabProps & {
  products: Product[];
  categories: Category[];
  editingProduct: Product | null;
  setEditingProduct: (product: Product | null) => void;
  uploadImage: (file: File) => Promise<string>;
};

export function ProductsTab({ products, categories, editingProduct, setEditingProduct, busy, mutate, setMessage, uploadImage }: Props) {
  async function submitProduct(formData: FormData) {
    try {
      const lines = (name: string) => String(formData.get(name) ?? '').split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
      const optionPriceText = String(formData.get('optionPrices') ?? '').trim();
      const optionPrices = optionPriceText ? JSON.parse(optionPriceText) as unknown : {};
      if (!optionPrices || typeof optionPrices !== 'object' || Array.isArray(optionPrices)) throw new Error('Los precios por opción deben ser un objeto JSON válido.');
      const imageFile = formData.get('image') as File | null;
      const imagePath = imageFile && imageFile.size > 0 ? await uploadImage(imageFile) : editingProduct?.image;
      const payload = {
        slug: formData.get('slug'),
        name: formData.get('name'),
        description: formData.get('description'),
        priceCop: Number(formData.get('priceCop')),
        priceMaxCop: formData.get('priceMaxCop') ? Number(formData.get('priceMaxCop')) : null,
        priceLabel: formData.get('priceLabel') || null,
        availability: formData.get('availability') || 'Hecho bajo pedido',
        dimensions: formData.get('dimensions') || null,
        weight: formData.get('weight') || null,
        categoryId: formData.get('categoryId') || undefined,
        requiresConsultation: formData.get('requiresConsultation') === 'on',
        colors: lines('colors'), fragrances: lines('fragrances'), options: lines('options'),
        optionPrices, features: lines('features'),
        collection: formData.get('collection'), featured: formData.get('featured') === 'on', popular: formData.get('popular') === 'on',
        ...(imagePath ? { imagePath } : {}),
      };
      if (editingProduct) {
        await mutate(`/api/admin/products/${editingProduct.id}`, 'PATCH', payload);
        setEditingProduct(null);
      } else {
        await mutate('/api/admin/products', 'POST', payload);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Error');
    }
  }

  return (
    <>
      <form className="admin-form inline-form" key={editingProduct?.id ?? 'new'} onSubmit={(event) => { event.preventDefault(); void submitProduct(new FormData(event.currentTarget)); }}>
        <h2>{editingProduct ? `Editar: ${editingProduct.name}` : 'Nuevo producto'}</h2>
        <input name="name" placeholder="Nombre" aria-label="Nombre del producto" defaultValue={editingProduct?.name} required />
        <input name="slug" placeholder="slug-del-producto" aria-label="Identificador URL del producto" defaultValue={editingProduct?.slug} required />
        <input name="priceCop" type="number" min="1" placeholder="Precio COP" aria-label="Precio en pesos colombianos" defaultValue={editingProduct?.priceCop} required />
        <input name="priceMaxCop" type="number" min="0" placeholder="Precio máximo (opcional)" aria-label="Precio máximo opcional" defaultValue={editingProduct?.priceMaxCop ?? ''} />
        <input name="priceLabel" placeholder="Etiqueta de precio (opcional)" aria-label="Etiqueta de precio opcional" defaultValue={editingProduct?.priceLabel ?? ''} />
        <input name="availability" placeholder="Disponibilidad" aria-label="Disponibilidad del producto" defaultValue={editingProduct?.availability ?? 'Hecho bajo pedido'} />
        <input name="dimensions" placeholder="Medidas (opcional)" aria-label="Medidas opcionales" defaultValue={editingProduct?.dimensions ?? ''} />
        <input name="weight" placeholder="Peso (opcional)" aria-label="Peso opcional" defaultValue={editingProduct?.weight ?? ''} />
        <select name="categoryId" aria-label="Categoría del producto" required defaultValue={categories.find((item) => item.name === editingProduct?.categories[0])?.id ?? ''}>
          <option value="">Categoría</option>{categories.filter((item) => item.active).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <textarea name="description" placeholder="Descripción completa" aria-label="Descripción completa del producto" defaultValue={editingProduct?.description} required minLength={10} />
        <textarea name="colors" placeholder="Colores, uno por línea" aria-label="Colores, uno por línea" defaultValue={editingProduct?.colors.join('\n') ?? ''} />
        <textarea name="fragrances" placeholder="Aromas, uno por línea" aria-label="Aromas, uno por línea" defaultValue={editingProduct?.fragrances.join('\n') ?? ''} />
        <textarea name="options" placeholder="Opciones o diseños, uno por línea" aria-label="Opciones o diseños, uno por línea" defaultValue={editingProduct?.options.join('\n') ?? ''} />
        <textarea name="optionPrices" placeholder={'Precios por opción en JSON, ej. {"Kit":30000}'} aria-label="Precios exactos por opción en formato JSON" defaultValue={editingProduct && Object.keys(editingProduct.optionPrices ?? {}).length ? JSON.stringify(editingProduct.optionPrices) : ''} />
        <textarea name="features" placeholder="Características, una por línea" aria-label="Características, una por línea" defaultValue={editingProduct?.features.join('\n') ?? 'Producto artesanal'} />
        <select name="collection" aria-label="Colección" defaultValue={editingProduct?.collection ?? 'general'}><option value="general">General</option><option value="navidad">Navidad</option></select>
        <label className="checkbox-field"><input name="requiresConsultation" type="checkbox" defaultChecked={editingProduct?.requiresConsultation} />Solo cotización (sin checkout automático)</label>
        <label className="checkbox-field"><input name="featured" type="checkbox" defaultChecked={editingProduct?.featured} />Destacado</label>
        <label className="checkbox-field"><input name="popular" type="checkbox" defaultChecked={editingProduct?.popular} />Popular</label>
        <label className="image-field">
          <span>Imagen {editingProduct ? '(deja vacío para conservar la actual)' : ''}</span>
          {editingProduct?.image && <img src={editingProduct.image} alt="" className="image-preview" />}
          <input name="image" type="file" accept="image/jpeg,image/png,image/webp" required={!editingProduct} />
        </label>
        <div className="form-actions">
          <button disabled={busy}>{editingProduct ? 'Guardar cambios' : 'Crear'}</button>
          {editingProduct && <button type="button" onClick={() => setEditingProduct(null)}>Cancelar</button>}
        </div>
      </form>
      <div className="admin-table">
        <div className="admin-row admin-head"><span>Producto</span><span>Precio</span><span>Acciones</span></div>
        {products.map((product) => <div className="admin-row" key={product.id}>
          <span className="admin-product"><img src={product.image} alt="" />
            <b>{product.name}{!product.active && <em className="inactive-badge"> · Inactivo</em>}{product.requiresConsultation && <em className="guest-tag"> · Solo cotización</em>}</b>
          </span>
          <form className="quick-price" onSubmit={(event) => { event.preventDefault(); const value = Number(new FormData(event.currentTarget).get('priceCop')); if (Number.isInteger(value) && value > 0 && value !== product.priceCop) void mutate(`/api/admin/products/${product.id}`, 'PATCH', { priceCop: value }).catch((error) => setMessage(error.message)); }}><input name="priceCop" aria-label={`Precio de ${product.name}`} type="number" min="1" defaultValue={product.priceCop} required /><button disabled={busy}>Guardar</button></form>
          <span>
            <Link href={`/producto/${product.slug}`}>Ver</Link>
            <button type="button" onClick={() => setEditingProduct(product)}>Editar</button>
            {product.active
              ? <button type="button" disabled={busy} onClick={() => { if (window.confirm(`¿Desactivar ${product.name}? Dejará de aparecer en la tienda.`)) void mutate(`/api/admin/products/${product.id}`, 'DELETE').catch((error) => setMessage(error.message)); }}>Desactivar</button>
              : <button type="button" disabled={busy} onClick={() => void mutate(`/api/admin/products/${product.id}`, 'PATCH', { active: true }).catch((error) => setMessage(error.message))}>Reactivar</button>}
          </span>
        </div>)}
      </div>
    </>
  );
}
