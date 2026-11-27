import { cacheLife, cacheTag } from 'next/cache';
import type { PublicGivingPage } from '@tipme/contracts';
import { previewServerKey } from '@tipme/domain';
import { API_ORIGIN } from '@/lib/profiles-api';
import { givingTag } from './giving-tag';
import { givingMissOf } from './not-found';

// TipMe Giving, Task 9 (spec §6.1, §8 "the Sunday rush"): a giver's page, read on the web server and
// cached like a business page, so a full church is served from the cache, not the API. A 404 (an
// unknown organisation) is cached as null, and the `giving` switch off as 'off' (the API's plain
// NOT_FOUND: the page then shows the site's generic not-found); a failure to reach the API is
// thrown, never cached. The API's `revalidateGiving` expires the tag after any change.

const LOOKUP_TIMEOUT_MS = 4000;
// The charsets the database checks: an organisation 3 to 40 long, a branch or category 1 to 30.
const ORG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const PART = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;

export async function getPublicGivingPage(
  org: string,
  path: string[],
): Promise<PublicGivingPage | null | 'off'> {
  'use cache';
  // Categories and branches change rarely; a verification or suspension refreshes the tag at once.
  cacheLife({ stale: 30, revalidate: 30, expire: 300 });
  cacheTag(givingTag(org));
  const slug = org.toLowerCase();
  const parts = path.map((part) => part.toLowerCase());
  // `/give/<org>/<a>/<b>` at most; nothing outside the charsets reaches the API.
  // Never asked of the API, so the generic not-found: nothing says whether Giving is on.
  if (!ORG.test(slug) || parts.length > 2 || !parts.every((p) => PART.test(p)))
    return 'off';
  const password = process.env.PREVIEW_PASSWORD;
  const response = await fetch(
    `${API_ORIGIN}/v1/give/${[slug, ...parts].map(encodeURIComponent).join('/')}`,
    {
      redirect: 'manual',
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      // Staging/preview: the web server proves itself to the API's gate with the server key.
      ...(password
        ? { headers: { 'x-tipme-preview-key': previewServerKey(password) } }
        : {}),
    },
  );
  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    return givingMissOf(body?.error?.code) === 'organisation' ? null : 'off';
  }
  if (!response.ok) throw new Error(`giving lookup failed: ${response.status}`);
  return ((await response.json()) as { data: PublicGivingPage }).data;
}

/** For the page: a failed lookup is a value it can render (see loadPublicBusiness). */
export async function loadPublicGivingPage(
  org: string,
  path: string[],
): Promise<PublicGivingPage | null | 'off' | 'unreachable'> {
  try {
    return await getPublicGivingPage(org, path);
  } catch (error) {
    console.error('giving lookup failed', error);
    return 'unreachable';
  }
}
