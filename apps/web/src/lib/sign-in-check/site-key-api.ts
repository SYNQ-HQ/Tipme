import { connection } from 'next/server';
import { serverApiOrigin } from '../server-api-origin.ts';
import { createSiteKeyReader } from './site-key.ts';

const API_ORIGIN = serverApiOrigin({
  // Literal reads: the build inlines NEXT_PUBLIC_API_ORIGIN only where it is named.
  API_INTERNAL_ORIGIN: process.env.API_INTERNAL_ORIGIN,
  NEXT_PUBLIC_API_ORIGIN: process.env.NEXT_PUBLIC_API_ORIGIN,
});

/** For the proxy, which sets the page policy. */
export const readSignInSiteKey = createSiteKeyReader({
  read: async () => {
    const response = await fetch(`${API_ORIGIN}/health/release`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok)
      throw new Error(`release lookup failed: ${response.status}`);
    return ((await response.json()) as { data?: unknown }).data;
  },
  now: Date.now,
});

/** For pages: read at request time only, never at build (there is no API to ask then). */
export async function getSignInSiteKey(): Promise<string | null> {
  await connection();
  return readSignInSiteKey();
}
