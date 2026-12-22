import { contentSecurityPolicy } from '../security-headers.ts';

// TipMe's own payment page, /pay/<tip> (spec 2026-12-22-own-checkout-design, "Safety"): the one page
// where the payment partner's script and card frames may run. proxy.ts sends these headers with
// that page only; every other page keeps next.config.ts's policy.

/** The partner's script, by what /health/release says takes payments in this environment. */
const SCRIPT_ORIGINS: Record<string, string> = {
  'bachs-live': 'https://checkout.bachs.io',
  'bachs-sandbox': 'https://sandbox-checkout.bachs.io',
};

const PAY_PATH = /^\/pay\/([^/]+)\/?$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A plain host with an optional port: nothing else may reach the header. */
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;

/** Only `/pay/<one part>`; anything deeper is a page that doesn't exist. */
export const isPayPath = (path: string): boolean => PAY_PATH.test(path);

/**
 * Where the payment script comes from. With pretend payments the API serves a pretend script; with
 * no answer there is none, and the page falls back to the partner's own page.
 */
export function payScriptOrigin(
  release: unknown,
  apiOrigin: string,
): string | null {
  if (typeof release !== 'object' || release === null) return null;
  const { paymentProvider } = release as { paymentProvider?: unknown };
  if (paymentProvider === 'mock') return apiOrigin;
  return typeof paymentProvider === 'string' &&
    Object.hasOwn(SCRIPT_ORIGINS, paymentProvider)
    ? SCRIPT_ORIGINS[paymentProvider]!
    : null;
}

/**
 * Reads the script's origin at most once a minute (it changes only with a deploy). A failed read
 * keeps the last answer for five seconds. Reads at the same moment share one request.
 */
export function createPayScriptReader({
  read,
  apiOrigin,
  now,
}: {
  read: () => Promise<unknown>;
  apiOrigin: string;
  now: () => number;
}): () => Promise<string | null> {
  let kept: { origin: string | null; until: number } | null = null;
  let pending: Promise<string | null> | null = null;
  return () => {
    if (kept && now() < kept.until) return Promise.resolve(kept.origin);
    const last = kept?.origin ?? null;
    pending ??= read()
      .then(
        (release) => ({
          origin: payScriptOrigin(release, apiOrigin),
          ms: 60_000,
        }),
        () => ({ origin: last, ms: 5_000 }),
      )
      .then(({ origin, ms }) => {
        kept = { origin, until: now() + ms };
        pending = null;
        return origin;
      });
    return pending;
  };
}

/**
 * The page's headers. It may call only this tip's payment and status, and read how the creator's
 * page looks; it is never indexed or kept, and sends no referrer (its address names the tip).
 */
export function payPageHeaders({
  path,
  host,
  apiOrigin,
  script,
  dev,
}: {
  path: string;
  /** The Host header: "this site" with a path, which `'self'` can't express. */
  host: string | null;
  apiOrigin: string;
  script: string | null;
  dev: boolean;
}): { key: string; value: string }[] {
  const id = PAY_PATH.exec(path)?.[1];
  const connect = [
    ...(id && UUID.test(id)
      ? [
          `${apiOrigin}/v1/tips/${id}/payment`,
          `${apiOrigin}/v1/tips/${id}/status`,
        ]
      : []),
    ...(host && HOST.test(host) ? [`${host}/api/receipt-look/`] : []),
    // `next dev` reloads over its own socket.
    ...(dev ? ["'self'"] : []),
  ];
  return [
    {
      key: 'Content-Security-Policy',
      value: contentSecurityPolicy({
        apiOrigin,
        dev,
        frames: false,
        payment: { script, connect },
      }),
    },
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
    { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
  ];
}
