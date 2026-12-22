import { randomUUID } from 'node:crypto';
import { SIGN_IN_CHECK_ACTION } from '@tipme/contracts';
import type { ApiConfig } from '../config.js';

/** One try's limit. Two tries at most, so a sign-in code waits 6 seconds for Cloudflare at worst. */
const TIMEOUT_MS = 3_000;

export type TurnstileVerdict =
  | { result: 'passed' }
  | {
      result: 'refused';
      reason: 'missing' | 'token' | 'hostname' | 'action';
      /** Cloudflare's error codes, for the log. */
      codes: string[];
    }
  /** No usable answer from Cloudflare; `status` is its last answer's, null when none came. */
  | { result: 'unreachable'; status: number | null }
  /** Cloudflare refused our own secret key, which says nothing about the visitor. */
  | { result: 'misconfigured' };

interface SiteverifyAnswer {
  success: boolean;
  hostname?: unknown;
  action?: unknown;
  codes: string[];
}

/** Cloudflare gave nothing to go on: no answer (null), an error page, or something else than its JSON. */
interface NoAnswer {
  none: true;
  status: number | null;
}

/** One question to siteverify. */
async function askSiteverify(
  url: string,
  body: Record<string, string>,
  timeoutMs: number,
): Promise<SiteverifyAnswer | NoAnswer> {
  let status: number | null = null;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    // A refusal may come as a 400 with the usual body, so a 4xx is judged by its body. Not a 429: that is
    // a limit on us, whatever it says about the token.
    if (status >= 500 || status === 429) return { none: true, status };
    const answer = (await response.json()) as Record<string, unknown> | null;
    if (typeof answer?.['success'] !== 'boolean') return { none: true, status };
    const given = answer['error-codes'];
    const codes = (Array.isArray(given) ? given : []).filter(
      (code): code is string =>
        typeof code === 'string' && /^[a-z-]{1,40}$/.test(code),
    );
    if (codes.includes('internal-error')) return { none: true, status };
    return {
      success: answer['success'],
      hostname: answer['hostname'],
      action: answer['action'],
      codes,
    };
  } catch {
    // The error can quote the request, so it is never logged or passed on.
    return { none: true, status };
  }
}

/** Two tries, with the same body. A 429 is not tried again at once: that would only add to the limit. */
async function askTwice(
  url: string,
  body: Record<string, string>,
  timeoutMs: number,
): Promise<SiteverifyAnswer | NoAnswer> {
  const first = await askSiteverify(url, body, timeoutMs);
  if (!('none' in first) || first.status === 429) return first;
  return askSiteverify(url, body, timeoutMs);
}

const secretRefused = (codes: string[]) =>
  codes.includes('invalid-input-secret') ||
  codes.includes('missing-input-secret');

/** A token no widget made: asks siteverify about a key, not about a visitor. */
const NO_TOKEN = 'none';

export type PairVerdict = 'proven' | 'keys_refused' | 'unreachable';

/**
 * Asks Cloudflare about our two keys before the site key goes to any browser (review of #568, S1). The
 * secret must be accepted, and the site key must be refused as a secret: so a secret in its place, this
 * widget's or another's, is caught without guessing what keys look like (Cloudflare documents no
 * format). It can't tell that the site key is the right one, or is this website's.
 */
export async function provePair({
  url,
  siteKey,
  secret,
  timeoutMs = TIMEOUT_MS,
}: {
  url: string;
  siteKey: string;
  secret: string;
  timeoutMs?: number;
}): Promise<PairVerdict> {
  const asASecret = async (key: string) => {
    const answer = await askTwice(
      url,
      { secret: key, response: NO_TOKEN },
      timeoutMs,
    );
    if ('none' in answer) return 'unclear';
    if (secretRefused(answer.codes)) return 'refused';
    // A testing secret passes anything.
    if (answer.success) return 'passes_anything';
    return answer.codes.includes('bad-request') ? 'unclear' : 'accepted';
  };
  const [second, first] = await Promise.all([
    asASecret(secret),
    asASecret(siteKey),
  ]);
  if (
    second === 'refused' ||
    second === 'passes_anything' ||
    first === 'accepted' ||
    first === 'passes_anything'
  )
    return 'keys_refused';
  return second === 'accepted' && first === 'refused'
    ? 'proven'
    : 'unreachable';
}

/**
 * Checks a Turnstile token with Cloudflare (developers.cloudflare.com/turnstile, siteverify): it must
 * be unused, under five minutes old, made on `hostname` and for our action. Without a token Cloudflare
 * is still asked: a browser can't get one while Cloudflare is down, and only this server's own failed
 * call proves that (the visitor's word would let any bot through).
 */
export async function verifyTurnstile({
  url,
  secret,
  token,
  hostname,
  timeoutMs = TIMEOUT_MS,
}: {
  url: string;
  secret: string;
  token: string | undefined;
  hostname: string;
  timeoutMs?: number;
}): Promise<TurnstileVerdict> {
  const body = {
    secret,
    response: token ?? NO_TOKEN,
    // The same key on the second try, so a token whose first answer was lost isn't "already used".
    idempotency_key: randomUUID(),
  };
  const answer = await askTwice(url, body, timeoutMs);
  if ('none' in answer) return { result: 'unreachable', status: answer.status };
  const { codes } = answer;
  if (secretRefused(codes)) return { result: 'misconfigured' };
  if (token === undefined)
    return { result: 'refused', reason: 'missing', codes: [] };
  if (!answer.success) return { result: 'refused', reason: 'token', codes };
  if (answer.hostname !== hostname)
    return { result: 'refused', reason: 'hostname', codes };
  if (answer.action !== SIGN_IN_CHECK_ACTION)
    return { result: 'refused', reason: 'action', codes };
  return { result: 'passed' };
}

type Keys = Pick<ApiConfig, 'TURNSTILE_SITE_KEY' | 'TURNSTILE_SECRET_KEY'>;

/** Both keys, or null: with one missing the check can't run, so it can't be turned on. */
export function signInCheckKeys(
  config: Keys,
): { siteKey: string; secret: string } | null {
  const siteKey = config.TURNSTILE_SITE_KEY;
  const secret = config.TURNSTILE_SECRET_KEY;
  return siteKey && secret ? { siteKey, secret } : null;
}
