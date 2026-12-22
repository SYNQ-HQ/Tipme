import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  forgetAllPendingInvites,
  forgetPendingInvite,
  keepPendingInvite,
  readPendingInvite,
} from '../src/lib/business/pending-invite.ts';

// The email typed when Free was full stays in this tab, for its own business, until it is sent.

function storage() {
  const kept = new Map();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
    key: (i) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  };
}
const INVITE = { email: 'bola@example.com', locationId: 'l1' };

afterEach(() => {
  delete globalThis.window;
});

test('kept for one business, read back, and gone once sent', () => {
  globalThis.window = { sessionStorage: storage() };
  assert.equal(readPendingInvite('u1', 'b1'), null);
  assert.equal(keepPendingInvite('u1', 'b1', INVITE), true);
  assert.deepEqual(readPendingInvite('u1', 'b1'), INVITE);
  assert.equal(readPendingInvite('u1', 'b2'), null);
  forgetPendingInvite('u1', 'b1');
  assert.equal(readPendingInvite('u1', 'b1'), null);
});

test('it is the signed-in person’s only, and gone when they sign out', () => {
  const tab = storage();
  globalThis.window = { sessionStorage: tab };
  tab.setItem('tipme:pro-purchase', 'p1');
  keepPendingInvite('u1', 'b1', INVITE);
  keepPendingInvite('u1', 'b2', INVITE);
  assert.equal(readPendingInvite('u2', 'b1'), null);
  forgetAllPendingInvites();
  assert.equal(readPendingInvite('u1', 'b1'), null);
  assert.equal(readPendingInvite('u1', 'b2'), null);
  // Nothing else in the tab is touched.
  assert.equal(tab.getItem('tipme:pro-purchase'), 'p1');
});

test('blocked storage and odd contents never throw, and nothing claims to be kept', () => {
  globalThis.window = {
    get sessionStorage() {
      throw new Error('blocked');
    },
  };
  assert.equal(keepPendingInvite('u1', 'b1', INVITE), false);
  assert.equal(readPendingInvite('u1', 'b1'), null);
  forgetPendingInvite('u1', 'b1');
  forgetAllPendingInvites();
  const odd = storage();
  globalThis.window = { sessionStorage: odd };
  for (const text of ['not json', '"text"', '{"email":4}', '[]']) {
    odd.setItem('tipme:business-invite:u1:b1', text);
    assert.equal(readPendingInvite('u1', 'b1'), null, text);
  }
});
