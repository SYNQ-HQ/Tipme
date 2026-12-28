import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  forgetSignUpPlace,
  keepSignUpPlace,
  signUpPlace,
} from '../src/lib/sign-up-place.ts';

// Reading the code in another app can reload the page on a phone: sign-up must not start again
// (28 Dec 2026).
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 28, 12);

function tab(start = {}) {
  const held = new Map(Object.entries(start));
  return {
    held,
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
  };
}
const blocked = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
  removeItem() {
    throw new Error('blocked');
  },
};

test('nothing kept: sign-up starts from the beginning', () => {
  assert.equal(signUpPlace(NOW, tab()), null);
});

test('the choice, the email and the code step are all still there after a reload', () => {
  const store = tab();
  keepSignUpPlace({ path: 'tipped' }, NOW, store);
  keepSignUpPlace(
    { email: 'ada@example.com', sentAt: NOW, referral: 'BOLA22' },
    NOW,
    store,
  );
  assert.deepEqual(signUpPlace(NOW + MINUTE, store), {
    path: 'tipped',
    email: 'ada@example.com',
    codeSent: true,
    referral: 'BOLA22',
  });
});

test('a code lasts 10 minutes: after that the email is kept, not the code step', () => {
  const store = tab();
  keepSignUpPlace({ email: 'ada@example.com', sentAt: NOW }, NOW, store);
  assert.equal(signUpPlace(NOW + 10 * MINUTE - 1, store).codeSent, true);
  const later = signUpPlace(NOW + 10 * MINUTE, store);
  assert.equal(later.codeSent, false);
  assert.equal(later.email, 'ada@example.com');
});

test('an hour later nothing is remembered', () => {
  const store = tab();
  keepSignUpPlace({ path: 'business' }, NOW, store);
  assert.equal(signUpPlace(NOW + 60 * MINUTE, store), null);
});

test('forgetting leaves nothing in the tab', () => {
  const store = tab();
  keepSignUpPlace({ path: 'tipped', email: 'ada@example.com' }, NOW, store);
  forgetSignUpPlace(store);
  assert.equal(store.held.size, 0);
});

test('anything unreadable, and storage that is blocked, start from the beginning', () => {
  const store = tab();
  keepSignUpPlace({ path: 'tipped' }, NOW, store);
  const [key] = store.held.keys();
  for (const bad of [
    'x',
    'null',
    '[]',
    '{"at":"now"}',
    JSON.stringify({ at: NOW, path: 'admin', email: 4, sentAt: 'x' }),
  ]) {
    store.held.set(key, bad);
    const place = signUpPlace(NOW, store);
    assert.ok(
      place === null ||
        (place.path === null && place.email === '' && !place.codeSent),
      bad,
    );
  }
  assert.equal(signUpPlace(NOW, blocked), null);
  keepSignUpPlace({ path: 'tipped' }, NOW, blocked);
  forgetSignUpPlace(blocked);
});
