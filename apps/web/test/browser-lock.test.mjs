import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  LOCK_KEY,
  lastUsed,
  lockWatch,
  lockedNow,
  noteLocked,
  noteOff,
  noteOpen,
  onLockChange,
} from '../src/lib/browser-lock.ts';
import { unlockRefusal } from '../src/lib/browser-lock-words.ts';
import { apiDownload, apiFetch } from '../src/lib/session-client.ts';
import { signedInRedirect } from '../src/lib/safe-next.ts';
import { screenAfterPreview } from '../src/lib/account-reset-flow.ts';

const MINUTE = 60_000;
const realFetch = globalThis.fetch;
const store = new Map();
let now;

beforeEach(() => {
  now = 1_000_000_000_000;
  store.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  });
  noteOff();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.localStorage;
});

/** A watch whose server answers `reply`, counting what it is asked. */
function watched(reply = { ok: true, status: 200, data: { on: true } }) {
  const asked = [];
  const watch = lockWatch({
    now: () => now,
    send: async () => {
      asked.push(now);
      return typeof reply === 'function' ? reply() : reply;
    },
  });
  return { watch, asked };
}

test('a browser with no lock never says it is in use, and never locks', async () => {
  const { watch, asked } = watched();
  await watch.arrived();
  await watch.used();
  now += 60 * MINUTE;
  watch.look();
  await watch.used();
  assert.equal(asked.length, 0);
  assert.equal(lockedNow(), false);
});

test('using it says so once a minute at most, and moves the moment it locks', async () => {
  const { watch, asked } = watched();
  noteOpen(now);
  now += 30_000;
  await watch.used();
  assert.equal(asked.length, 0);
  now += 31_000;
  await watch.used();
  await watch.used();
  assert.equal(asked.length, 1);
  assert.equal(lastUsed(), now);
  now += 14 * MINUTE;
  watch.look();
  assert.equal(lockedNow(), false);
});

test('left for 15 minutes, the page locks by itself', () => {
  const { watch } = watched();
  noteOpen(now);
  now += 15 * MINUTE;
  watch.look();
  assert.equal(lockedNow(), false, 'never before the server does');
  now += 2_000;
  watch.look();
  assert.equal(lockedNow(), true);
});

test('coming back after 15 minutes locks it, and never counts as use', async () => {
  const { watch, asked } = watched();
  noteOpen(now);
  now += 20 * MINUTE;
  await watch.used();
  assert.equal(lockedNow(), true);
  assert.equal(asked.length, 0);
});

test('a page just loaded asks the server, whatever this browser remembers', async () => {
  const { watch, asked } = watched();
  noteOpen(now);
  now += 60 * MINUTE;
  await watch.arrived();
  assert.equal(asked.length, 1);
  assert.equal(lockedNow(), false);
  assert.equal(lastUsed(), now);
});

test('the server saying the lock is off, or gone, ends the asking', async () => {
  for (const reply of [
    { ok: true, status: 200, data: { on: false } },
    { ok: false, status: 404, code: 'NOT_FOUND' },
  ]) {
    noteOpen(now);
    await watched(reply).watch.arrived();
    assert.equal(lastUsed(), null);
    assert.equal(store.has(LOCK_KEY), false);
  }
});

test('no answer changes nothing, and is asked again a minute later', async () => {
  const { watch, asked } = watched({ ok: false, status: 0, code: 'NETWORK' });
  noteOpen(now);
  const opened = now;
  now += 2 * MINUTE;
  await watch.used();
  now += 10_000;
  await watch.used();
  assert.equal(asked.length, 1);
  assert.equal(lastUsed(), opened);
  now += MINUTE;
  await watch.used();
  assert.equal(asked.length, 2);
});

test('an answer that comes back after it locked never opens it', async () => {
  const { watch } = watched(() => {
    noteLocked();
    return { ok: true, status: 200, data: { on: true } };
  });
  noteOpen(now);
  now += 2 * MINUTE;
  await watch.used();
  assert.equal(lockedNow(), true);
});

test('a browser that keeps nothing still locks and opens', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });
  const { watch } = watched();
  noteOpen(now);
  assert.equal(lastUsed(), now);
  now += 16 * MINUTE;
  watch.look();
  assert.equal(lockedNow(), true);
  noteOpen(now);
  assert.equal(lockedNow(), false);
});

test('only what is new is told to the page', () => {
  let told = 0;
  const stop = onLockChange(() => (told += 1));
  noteLocked();
  noteLocked();
  assert.equal(told, 1);
  noteOpen(now);
  assert.equal(told, 2);
  stop();
  noteLocked();
  assert.equal(told, 2);
});

test('any answer that says the browser is locked locks the page', async () => {
  const refusal = () =>
    new Response(JSON.stringify({ error: { code: 'BROWSER_LOCKED' } }), {
      status: 423,
    });
  globalThis.fetch = async () => refusal();
  const read = await apiFetch('/v1/me/profile');
  assert.equal(read.status, 423);
  assert.equal(lockedNow(), true);
  noteOpen(now);
  await apiDownload('/v1/me/export', 'tips.csv');
  assert.equal(lockedNow(), true);
  noteOpen(now);
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: { code: 'SOMETHING' } }), {
      status: 423,
    });
  await apiFetch('/v1/me/profile');
  assert.equal(lockedNow(), false);
});

test('pages outside the dashboard ask a locked browser to sign in', () => {
  assert.equal(signedInRedirect(423, null, 'https://x.test'), null);
  assert.deepEqual(
    screenAfterPreview({ ok: false, status: 423 }),
    screenAfterPreview({ ok: false, status: 401 }),
  );
});

test('each refusal says what to do next', () => {
  const words = (code, more = {}) =>
    unlockRefusal({ ok: false, status: 400, code, ...more });
  assert.deepEqual(words('WITHDRAWAL_PIN_WRONG', { triesLeft: 4 }), {
    error: 'That PIN isn’t right. 4 tries left.',
  });
  assert.deepEqual(words('WITHDRAWAL_PIN_LOCKED'), { pin: 'locked' });
  assert.deepEqual(words('WITHDRAWAL_PIN_REQUIRED'), { pin: 'none' });
  assert.deepEqual(words('NETWORK', { status: 0 }), {
    error: 'The connection dropped. Try again.',
  });
  assert.deepEqual(words('RATE_LIMITED'), {
    error: 'Too many tries. Wait a minute, then try again.',
  });
  assert.deepEqual(words('CODE_INVALID'), {
    error: 'That code isn’t right or has expired. Check it, or send a new one.',
  });
  assert.deepEqual(words('SIGN_IN_LOCKED', { retryAfterSeconds: 120 }), {
    error: 'Too many wrong codes. You can ask for a new code in 2 minutes.',
  });
  assert.deepEqual(words('EMAIL_VERIFICATION_REQUIRED'), {
    error:
      'This account has no confirmed email, so we can’t send a code. Sign out, then sign in again.',
  });
  assert.deepEqual(words('INTERNAL_ERROR', { status: 500 }), {
    error: 'That didn’t work. Try again.',
  });
});
