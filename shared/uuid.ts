/**
 * Shared by the API (route params) and the storefront (stored checkout state).
 * This module must stay a leaf with no imports: the server resolves it with
 * NodeNext and the Next.js bundler resolves it through the `@/shared` alias.
 */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
