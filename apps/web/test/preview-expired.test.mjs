import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  isPreviewRequired,
  leaveForPreviewLogin,
  PREVIEW_REQUIRED,
} from '../src/lib/preview-expired.ts';
import { apiDownload, apiFetch } from '../src/lib/session-client.ts';
import { quoteTip } from '../src/lib/api-client.ts';
import { probeAnswer } from '../src/lib/live-client.ts';

// Staging (10 Dec 2026): a tab left open past the preview ticket's 12 hours gets the API gate's
// 401 PREVIEW_REQUIRED on every call. The web app sends the person to the password page, once.

const previewRefusal = () => ({
  error: {
    code: 'PREVIEW_REQUIRED',
    message:
      'This is a private preview. Please sign in with the preview password.',
    reference: 'r',
  },
});
const signedOut = () => ({
  error: { code: 'UNAUTHENTICATED', message: 'Sign in.', reference: 'r' },
});

function fakeLocation(pathname, search = '') {
  const assigned = [];
  return { pathname, search, assign: (url) => assigned.push(url), assigned };
}

/** Settles within a tick, or says it is still pending. */
const settledSoon = (promise) =>
  Promise.race([
    promise.then(() => 'settled'),
    new Promise((resolve) => setTimeout(() => resolve('pending'), 20)),
  ]);

test('the code comes from the contracts list', () => {
  assert.equal(PREVIEW_REQUIRED, 'PREVIEW_REQUIRED');
});

test('only a 401 whose code is PREVIEW_REQUIRED is the preview ticket running out', () => {
  assert.equal(isPreviewRequired(401, previewRefusal()), true);
  assert.equal(isPreviewRequired(401, signedOut()), false);
  assert.equal(isPreviewRequired(401, null), false);
  assert.equal(isPreviewRequired(401, 'PREVIEW_REQUIRED'), false);
  assert.equal(isPreviewRequired(403, previewRefusal()), false);
  assert.equal(isPreviewRequired(200, { data: {} }), false);
});

test('the person goes to the password page with the current path and search to come back to', () => {
  const location = fakeLocation('/dashboard/settings', '?tab=plan&x=a b');
  assert.equal(leaveForPreviewLogin(location), true);
  assert.deepEqual(location.assigned, [
    `/preview-login?next=${encodeURIComponent('/dashboard/settings?tab=plan&x=a b')}`,
  ]);
});

test('several calls failing together navigate once', () => {
  const location = fakeLocation('/ops');
  for (let i = 0; i < 5; i++)
    assert.equal(leaveForPreviewLogin(location), true);
  assert.deepEqual(location.assigned, ['/preview-login?next=%2Fops']);
});

test('never from the password page itself: no loop', () => {
  const location = fakeLocation('/preview-login', '?next=%2Fdashboard');
  assert.equal(leaveForPreviewLogin(location), false);
  assert.deepEqual(location.assigned, []);
});

// The shared client layers, against a fake browser.
const realFetch = globalThis.fetch;
const realWindow = globalThis.window;
afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.window = realWindow;
});

function browser(pathname, search, status, body) {
  const location = fakeLocation(pathname, search);
  const storage = new Map([['tipme:signed-in', '1']]);
  globalThis.window = {
    location,
    localStorage: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    dispatchEvent: () => true,
  };
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify(body), { status });
  };
  return { location, storage, calls: () => calls };
}

test('apiFetch: a preview refusal sends the person to the password page, once for many calls, and the callers never hear it as signed out', async () => {
  const b = browser('/dashboard', '?from=bell', 401, previewRefusal());
  const pending = [
    apiFetch('/v1/me/profile'),
    apiFetch('/v1/me/notifications?unreadOnly=1'),
    apiFetch('/v1/me/collect'),
  ];
  for (const call of pending) assert.equal(await settledSoon(call), 'pending');
  assert.equal(b.calls(), 3);
  assert.deepEqual(b.location.assigned, [
    `/preview-login?next=${encodeURIComponent('/dashboard?from=bell')}`,
  ]);
  // Not a sign-out: the "signed in here" hint is left as it was.
  assert.equal(b.storage.get('tipme:signed-in'), '1');
});

test('apiFetch: an ordinary 401 (signed out) is answered as before, with no navigation', async () => {
  const b = browser('/dashboard', '', 401, signedOut());
  const result = await apiFetch('/v1/me/profile');
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.code, 'UNAUTHENTICATED');
  assert.deepEqual(b.location.assigned, []);
});

test('apiDownload and the checkout client hand the preview refusal over too; their other failures are untouched', async () => {
  // A fresh page (location) each time: one navigation per page, as in the browser.
  const download = browser('/ops/exports', '', 401, previewRefusal());
  assert.equal(
    await settledSoon(apiDownload('/v1/ops/exports/x.csv', 'x.csv')),
    'pending',
  );
  assert.deepEqual(download.location.assigned, [
    '/preview-login?next=%2Fops%2Fexports',
  ]);
  const checkout = browser('/tobi', '', 401, previewRefusal());
  assert.equal(await settledSoon(quoteTip('tobi', 100_000)), 'pending');
  assert.deepEqual(checkout.location.assigned, ['/preview-login?next=%2Ftobi']);
  const other = browser('/tobi', '', 401, signedOut());
  const quote = await quoteTip('tobi', 100_000);
  assert.equal(quote.ok, false);
  assert.equal(quote.code, 'UNAUTHENTICATED');
  assert.deepEqual(other.location.assigned, []);
});

test('the live stream probe tells the preview refusal from being signed out', () => {
  assert.equal(probeAnswer(401, 'me', PREVIEW_REQUIRED), 'preview');
  assert.equal(probeAnswer(401, 'ops', PREVIEW_REQUIRED), 'preview');
  assert.equal(probeAnswer(401, 'me', 'UNAUTHENTICATED'), 'unauthenticated');
  assert.equal(probeAnswer(401, 'me'), 'unauthenticated');
});
