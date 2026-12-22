// The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026): which pages ask for a
// code, and the site key the API publishes on /health/release while the switch is on.

/** Every page that draws an email-code form (useEmailCode). A new one must be added here. */
const PAGES = new Set([
  '/sign-in',
  '/sign-up',
  '/sign-up/claim',
  '/account/reset',
]);

export const isSignInCheckPage = (pathname: string): boolean =>
  PAGES.has(pathname);

/** The site key in a release answer; null while the check is off, or the answer can't be read. */
export function siteKeyOf(release: unknown): string | null {
  if (typeof release !== 'object' || release === null) return null;
  const key = (release as { signInCheckSiteKey?: unknown }).signInCheckSiteKey;
  return typeof key === 'string' && key !== '' ? key : null;
}

/**
 * Reads the key at most every 15 seconds, as the API keeps its switches. A failed read keeps the last
 * answer for 5 seconds, and with none the check is off. Reads at the same moment share one request.
 */
export function createSiteKeyReader({
  read,
  now,
  okMs = 15_000,
  failedMs = 5_000,
}: {
  read: () => Promise<unknown>;
  now: () => number;
  okMs?: number;
  failedMs?: number;
}): () => Promise<string | null> {
  let kept: { siteKey: string | null; until: number } | null = null;
  let pending: Promise<string | null> | null = null;
  return () => {
    if (kept && now() < kept.until) return Promise.resolve(kept.siteKey);
    const last = kept?.siteKey ?? null;
    pending ??= read()
      .then(
        (release) => ({ siteKey: siteKeyOf(release), ms: okMs }),
        () => ({ siteKey: last, ms: failedMs }),
      )
      .then(({ siteKey, ms }) => {
        kept = { siteKey, until: now() + ms };
        pending = null;
        return siteKey;
      });
    return pending;
  };
}
