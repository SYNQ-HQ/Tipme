import { timingSafeEqual } from 'node:crypto';

// What the API's revalidate call asks the web to refresh (app/api/revalidate/route.ts). Plain
// TypeScript, so test/revalidate-target.test.mjs reads it in Node.

// A business slug (M7), as the database checks it.
const BUSINESS_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
// A giving organisation's slug, as the database checks it (giving_organisations_slug): 3 to 40.
const GIVING_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const HANDLE = /^[a-z0-9_]{3,30}$/;

export type RevalidateTarget =
  { handle: string } | { business: string } | { giving: string };

/** The shared secret, compared in constant time; an unset or short one authorises nothing. */
export function revalidateAuthorised(
  secret: unknown,
  expected: string,
): boolean {
  return (
    typeof secret === 'string' &&
    expected.length >= 32 &&
    secret.length === expected.length &&
    timingSafeEqual(Buffer.from(secret), Buffer.from(expected))
  );
}

/**
 * `{ business }` refreshes every `/b/<business>/...` page (PR B4), `{ giving }` every
 * `/give/<org>/...` page (TipMe Giving, ruling G-R17), and `{ handle }` a person's page. Null for
 * anything else, which the route answers 400.
 */
export function revalidateTarget(body: unknown): RevalidateTarget | null {
  if (typeof body !== 'object' || body === null) return null;
  const { handle, business, giving } = body as Record<string, unknown>;
  if (business !== undefined)
    return typeof business === 'string' && BUSINESS_SLUG.test(business)
      ? { business }
      : null;
  if (giving !== undefined)
    return typeof giving === 'string' && GIVING_SLUG.test(giving)
      ? { giving }
      : null;
  return typeof handle === 'string' && HANDLE.test(handle) ? { handle } : null;
}
