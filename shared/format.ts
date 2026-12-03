/** Colombian peso, no decimals. Used by the storefront, the admin panel and the WhatsApp order message. */
export const formatCop = (value: number) =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency', currency: 'COP', maximumFractionDigits: 0,
  }).format(value);
