// "Try it" on the reference pages: which key may do what, before anything is sent. The API holds the
// same rule itself (apps/api/src/public/guards.ts): from this site a test key may do anything it may
// do elsewhere, and a live key may only read. Plain JavaScript, so node:test runs it.

import { IDEMPOTENCY_KEY_EXAMPLE } from './public-document.mjs';

const KEY = /^tm_(test|live)_(sk|pk)_\S+$/;
const NO_KEY =
  'Put a TipMe key in first. Test keys start with tm_test_, live keys with tm_live_.';
const LIVE_CHECKOUT =
  'Use a test key here. A live key would make a real payment link.';

const modeOf = (key) => KEY.exec(key.trim())?.[1];
const reads = (method) => method.toLowerCase() === 'get';

/** The line under the key: what this key does on this page. */
export function tryItKeyNote(key, method) {
  if (!key.trim())
    return reads(method)
      ? 'Use a test key, or a live key to see your real data.'
      : 'Use a test key. No real money moves.';
  const mode = modeOf(key);
  if (!mode) return NO_KEY;
  if (mode === 'test') return 'Test key: no real money, and only test data.';
  return reads(method) ? 'Live key: this shows your real data.' : LIVE_CHECKOUT;
}

/** The request with its key, or an error in plain words when that key can't make it. */
export function tryItRequest(key, init) {
  const mode = modeOf(key);
  if (!mode) throw new Error(NO_KEY);
  if (mode === 'live' && !reads(init.method)) throw new Error(LIVE_CHECKOUT);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${key.trim()}`);
  // The example stands in for the caller's own: sent as it is, a second try would answer with the
  // first one's checkout.
  const own = headers.get('Idempotency-Key');
  if (!reads(init.method) && (!own || own === IDEMPOTENCY_KEY_EXAMPLE))
    headers.set('Idempotency-Key', crypto.randomUUID());
  return { ...init, headers, credentials: 'omit' };
}
