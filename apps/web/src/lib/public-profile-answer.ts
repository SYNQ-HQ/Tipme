import type { PublicProfile } from '@tipme/contracts';

/** A page staff reset that isn't set up again yet (spec 2026-11-27 §7.3): its handle, nothing else. */
export interface NotSetUp {
  notSetUp: true;
}

/**
 * The API's answer for `GET /v1/profiles/:handle`, as the web reads it: a live page, an old handle's
 * current one (`{ movedTo }`), a reset page not set up yet, or null for anything else not found.
 * Any other failure is thrown, so it is never cached.
 */
export async function readProfileAnswer(
  response: Response,
): Promise<PublicProfile | { movedTo: string } | NotSetUp | null> {
  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    return body?.error?.code === 'PAGE_NOT_SET_UP' ? { notSetUp: true } : null;
  }
  if (response.status === 308) {
    const { data } = (await response.json()) as { data: { movedTo: string } };
    return /^[a-z0-9_]{3,30}$/.test(data.movedTo)
      ? { movedTo: data.movedTo }
      : null;
  }
  if (!response.ok)
    throw new Error(`profile lookup failed: ${response.status}`);
  return ((await response.json()) as { data: PublicProfile }).data;
}
