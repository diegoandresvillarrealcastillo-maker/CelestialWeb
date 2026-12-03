/**
 * JSON with object keys sorted, so the same data always serializes to the same
 * string. The storefront derives its idempotency fingerprint from it and the API
 * derives the request hash it compares retries against.
 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => `${JSON.stringify(key)}:${stableJson(nested)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
