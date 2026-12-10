import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  createPreviewLeave,
  isPreviewRequired,
  leaveIfPreviewRefused,
  PREVIEW_REQUIRED,
  PREVIEW_STILL_HERE_MS,
  resetPreviewLeaveForTests,
} from '../src/lib/preview-expired.ts';
import { apiDownload, apiFetch } from '../src/lib/session-client.ts';
import { quoteTip } from '../src/lib/api-client.ts';
import { probeAnswer } from '../src/lib/live-client.ts';
import { profileReadOutcome } from '../src/lib/dashboard-load.ts';
import {
  screenAfterFailedConfirm,
  screenAfterFailedDecline,
  screenAfterPreview,
} from '../src/lib/account-reset-flow.ts';
import { publishOutcome } from '../src/app/dashboard/studio/studio-editor-model.ts';

// Staging (10 Dec 2026): a tab left open past the preview ticket's 12 hours gets the API gate's
// 401 PREVIEW_REQUIRED on every call. The web app sends the person to the password page, once per
// try, and the call ends as "couldn't reach TipMe", never as signed out.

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
const PREVIEW_FAILURE = { ok: false, status: 0, code: PREVIEW_REQUIRED };

/** A page: its location, visibility, timers and bfcache restores, all by hand. */
function fakePage(pathname, search = '') {
  const assigned = [];
  const timers = [];
  const restored = [];
  const page = {
    visibility: 'visible',
    assigned,
    location: { pathname, search, assign: (url) => assigned.push(url) },
    visible: () => page.visibility === 'visible',
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    onRestored: (fn) => restored.push(fn),
    /** Runs the timers due (all of them: only the "still here" check is ever set). */
    elapse(ms) {
      for (const t of timers.splice(0))
        if (t.ms <= ms) t.fn();
        else timers.push(t);
    },
    restore() {
      for (const fn of restored) fn();
    },
  };
  return page;
}

test('only a 401 whose code is PREVIEW_REQUIRED is the preview ticket running out', () => {
  assert.equal(isPreviewRequired(401, previewRefusal()), true);
  assert.equal(isPreviewRequired(401, signedOut()), false);
  assert.equal(isPreviewRequired(401, null), false);
  assert.equal(isPreviewRequired(401, 'PREVIEW_REQUIRED'), false);
  assert.equal(isPreviewRequired(403, previewRefusal()), false);
  assert.equal(isPreviewRequired(200, { data: {} }), false);
});

test('the person goes to the password page with the current path and search to come back to', () => {
  const page = fakePage('/dashboard/settings', '?tab=plan&x=a b');
  assert.equal(createPreviewLeave(page).leave(), true);
  assert.deepEqual(page.assigned, [
    `/preview-login?next=${encodeURIComponent('/dashboard/settings?tab=plan&x=a b')}`,
  ]);
});

test('several calls failing together navigate once', () => {
  const page = fakePage('/ops');
  const leave = createPreviewLeave(page);
  for (let i = 0; i < 5; i++) leave.leave();
  assert.deepEqual(page.assigned, ['/preview-login?next=%2Fops']);
});

test('never from the password page itself: no loop', () => {
  const page = fakePage('/preview-login', '?next=%2Fdashboard');
  assert.equal(createPreviewLeave(page).leave(), false);
  assert.deepEqual(page.assigned, []);
});

test('a cancelled navigation (still here and visible ~3 s later, "Stay" on leave-page) can redirect again', () => {
  assert.equal(PREVIEW_STILL_HERE_MS, 3000);
  const page = fakePage('/dashboard/studio');
  const leave = createPreviewLeave(page);
  leave.leave();
  page.elapse(PREVIEW_STILL_HERE_MS - 1);
  leave.leave();
  assert.equal(
    page.assigned.length,
    1,
    'not yet: the navigation may be on its way',
  );
  page.elapse(PREVIEW_STILL_HERE_MS);
  leave.leave();
  assert.equal(page.assigned.length, 2);
});

test('a page that went (hidden by the time of the check) stays marked as leaving', () => {
  const page = fakePage('/dashboard');
  const leave = createPreviewLeave(page);
  leave.leave();
  page.visibility = 'hidden';
  page.elapse(PREVIEW_STILL_HERE_MS);
  leave.leave();
  assert.equal(page.assigned.length, 1);
});

test('a page restored from the back/forward cache can redirect again', () => {
  const page = fakePage('/dashboard');
  const leave = createPreviewLeave(page);
  leave.leave();
  page.visibility = 'hidden';
  page.elapse(PREVIEW_STILL_HERE_MS);
  page.visibility = 'visible';
  page.restore();
  leave.leave();
  assert.equal(page.assigned.length, 2);
});

test('the live probe helper reads a 401 body: the preview refusal leaves, anything else does not', async () => {
  const answer = (status, body) => ({
    status,
    json: async () => body,
  });
  installBrowser('/dashboard', '', 200, {});
  assert.equal(
    await leaveIfPreviewRefused(answer(401, previewRefusal())),
    true,
  );
  assert.deepEqual(window.location.assigned, [
    '/preview-login?next=%2Fdashboard',
  ]);
  resetPreviewLeaveForTests();
  installBrowser('/dashboard', '', 200, {});
  assert.equal(await leaveIfPreviewRefused(answer(401, signedOut())), false);
  let read = false;
  assert.equal(
    await leaveIfPreviewRefused({
      status: 200,
      json: async () => {
        read = true;
        return {};
      },
    }),
    false,
  );
  assert.equal(read, false, 'a stream body is never read');
  assert.equal(
    await leaveIfPreviewRefused({
      status: 401,
      json: async () => {
        throw new Error('not json');
      },
    }),
    false,
  );
  assert.deepEqual(window.location.assigned, []);
});

test('the live stream probe tells the preview refusal from being signed out', () => {
  assert.equal(probeAnswer(401, 'me', PREVIEW_REQUIRED), 'preview');
  assert.equal(probeAnswer(401, 'ops', PREVIEW_REQUIRED), 'preview');
  assert.equal(probeAnswer(401, 'me', 'UNAUTHENTICATED'), 'unauthenticated');
  assert.equal(probeAnswer(401, 'me'), 'unauthenticated');
});

// The shared client layers, against a fake browser.
const realFetch = globalThis.fetch;
const realWindow = globalThis.window;
beforeEach(() => resetPreviewLeaveForTests());
afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.window = realWindow;
});

function installBrowser(pathname, search, status, body) {
  const assigned = [];
  const storage = new Map([['tipme:signed-in', '1']]);
  globalThis.window = {
    location: {
      pathname,
      search,
      assign: (url) => assigned.push(url),
      assigned,
    },
    document: { visibilityState: 'visible' },
    setTimeout: () => 0,
    addEventListener: () => {},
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
  return { assigned, storage, calls: () => calls };
}

test('apiFetch: a preview refusal goes to the password page once for many calls, and each call settles as unreachable', async () => {
  const b = installBrowser('/dashboard', '?from=bell', 401, previewRefusal());
  const results = await Promise.all([
    apiFetch('/v1/me/profile'),
    apiFetch('/v1/me/notifications?unreadOnly=1'),
    apiFetch('/v1/me/collect'),
  ]);
  for (const result of results) assert.deepEqual(result, PREVIEW_FAILURE);
  assert.equal(b.calls(), 3);
  assert.deepEqual(b.assigned, [
    `/preview-login?next=${encodeURIComponent('/dashboard?from=bell')}`,
  ]);
  // Not a sign-out: the "signed in here" hint is left as it was.
  assert.equal(b.storage.get('tipme:signed-in'), '1');
});

// A timeout, so a hold that never settles fails here instead of hanging the run.
test(
  'a save after a preview refusal still answers: nothing waits forever (Studio stays usable after "Stay")',
  { timeout: 2000 },
  async () => {
    installBrowser('/dashboard/studio', '', 401, previewRefusal());
    const save = () =>
      apiFetch('/v1/me/studio/draft', { method: 'PUT', body: { rev: 1 } });
    assert.deepEqual(await save(), PREVIEW_FAILURE);
    assert.deepEqual(await save(), PREVIEW_FAILURE);
    assert.deepEqual(publishOutcome(await save()), { failed: 'network' });
  },
);

test('no caller reads the preview failure as signed out', async () => {
  installBrowser('/dashboard', '', 401, previewRefusal());
  const result = await apiFetch('/v1/me/profile');
  assert.equal(profileReadOutcome(result), 'unreachable');
  assert.notDeepEqual(
    screenAfterPreview(result),
    screenAfterPreview({ ok: false, status: 401 }),
  );
  assert.notDeepEqual(
    screenAfterFailedConfirm(result.status, result),
    screenAfterFailedConfirm(401),
  );
  assert.notDeepEqual(
    screenAfterFailedDecline(result.status),
    screenAfterFailedDecline(401),
  );
});

test('apiFetch: an ordinary 401 (signed out) is answered as before, with no navigation', async () => {
  const b = installBrowser('/dashboard', '', 401, signedOut());
  const result = await apiFetch('/v1/me/profile');
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.code, 'UNAUTHENTICATED');
  assert.equal(profileReadOutcome(result), 'signed_out');
  assert.deepEqual(b.assigned, []);
});

test('apiDownload and the checkout client settle the preview refusal the same way; their other failures are untouched', async () => {
  const download = installBrowser('/ops/exports', '', 401, previewRefusal());
  assert.deepEqual(
    await apiDownload('/v1/ops/exports/x.csv', 'x.csv'),
    PREVIEW_FAILURE,
  );
  assert.deepEqual(download.assigned, ['/preview-login?next=%2Fops%2Fexports']);
  resetPreviewLeaveForTests();
  const checkout = installBrowser('/tobi', '', 401, previewRefusal());
  assert.deepEqual(await quoteTip('tobi', 100_000), PREVIEW_FAILURE);
  assert.deepEqual(checkout.assigned, ['/preview-login?next=%2Ftobi']);
  resetPreviewLeaveForTests();
  const other = installBrowser('/tobi', '', 401, signedOut());
  const quote = await quoteTip('tobi', 100_000);
  assert.equal(quote.ok, false);
  assert.equal(quote.status, 401);
  assert.equal(quote.code, 'UNAUTHENTICATED');
  assert.deepEqual(other.assigned, []);
});
