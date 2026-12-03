import { vi } from 'vitest';

/**
 * Replaces global fetch so Supabase Storage calls (receipt upload, signed URLs)
 * succeed without network. Returns the list of URLs requested.
 */
export function stubStorage(): string[] {
  const requested: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    if (url.includes('/object/sign/')) {
      return new Response(JSON.stringify({ signedURL: '/object/sign/payment-receipts/test?token=t' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }));
  return requested;
}
