import {
  createHmac,
  hkdfSync,
  timingSafeEqual,
  type BinaryLike,
} from 'node:crypto';
import {
  DAY_MS,
  REFERRAL_WINDOW_DAYS,
  type DeviceSignals,
} from '@tipme/contracts';

/** Injection token for the derived keys (kept here so controllers and the module do not import each other). */
export const REFERRAL_KEYS = Symbol('REFERRAL_KEYS');
export type ReferralKeys = ReturnType<typeof referralKeys>;

/** A referral cookie, and so a first-seen time, is trusted for this long (spec §5). */
export const REFERRAL_COOKIE_MS = REFERRAL_WINDOW_DAYS * DAY_MS;
/** A cookie dated further ahead than this was not written by us. */
const CLOCK_SKEW_MS = 5 * 60_000;

const derive = (secret: BinaryLike, label: string): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), label, 32));

/**
 * The cookie and device HMAC keys, derived from AUTH_CODE_SECRET so no new secret exists. Rotating
 * that secret also resets referral cookies and device marks (accepted, plan rulings).
 */
export function referralKeys(authCodeSecret: string): {
  cookieKey: Buffer;
  deviceKey: Buffer;
} {
  return {
    cookieKey: derive(authCodeSecret, 'tipme-ref-cookie'),
    deviceKey: derive(authCodeSecret, 'tipme-ref-device'),
  };
}

const mac = (key: Buffer, text: string) =>
  createHmac('sha256', key).update(text).digest();

/** `base64url(code|firstSeenMs).base64url(hmac)`: cookie-safe, and the code is never trusted unsigned. */
export function signReferralCookie(
  cookieKey: Buffer,
  input: { code: string; firstSeenMs: number },
): string {
  const body = Buffer.from(`${input.code}|${input.firstSeenMs}`).toString(
    'base64url',
  );
  return `${body}.${mac(cookieKey, body).toString('base64url')}`;
}

/** The signed code and first-seen time, or null when the signature fails or it is older than 30 days. */
export function readReferralCookie(
  cookieKey: Buffer,
  value: string,
  now: number,
): { code: string; firstSeenMs: number } | null {
  const [body, signature, ...rest] = value.split('.');
  if (!body || !signature || rest.length > 0) return null;
  const expected = mac(cookieKey, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  const match = /^([A-Za-z0-9-]{1,64})\|(\d{1,15})$/.exec(
    Buffer.from(body, 'base64url').toString(),
  );
  if (!match) return null;
  const firstSeenMs = Number(match[2]);
  if (now - firstSeenMs > REFERRAL_COOKIE_MS) return null;
  if (firstSeenMs - now > CLOCK_SKEW_MS) return null;
  return { code: match[1] as string, firstSeenMs };
}

/** Object keys sorted at every depth; arrays keep their order. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, inner]) => [key, canonical(inner)]),
        )
      : value;

/** HMAC-SHA256 (hex) of the canonical signal set. The raw signals are never stored. */
export function deviceHashOf(
  deviceKey: Buffer,
  signals: DeviceSignals,
): string {
  return createHmac('sha256', deviceKey)
    .update(JSON.stringify(canonical(signals)))
    .digest('hex');
}
