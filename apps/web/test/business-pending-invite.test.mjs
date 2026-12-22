import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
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
  };
}
const INVITE = { email: 'bola@example.com', locationId: 'l1' };

afterEach(() => {
  delete globalThis.window;
});

test('kept for one business, read back, and gone once sent', () => {
  globalThis.window = { sessionStorage: storage() };
  assert.equal(readPendingInvite('b1'), null);
  assert.equal(keepPendingInvite('b1', INVITE), true);
  assert.deepEqual(readPendingInvite('b1'), INVITE);
  assert.equal(readPendingInvite('b2'), null);
  forgetPendingInvite('b1');
  assert.equal(readPendingInvite('b1'), null);
});

test('blocked storage and odd contents never throw, and nothing claims to be kept', () => {
  globalThis.window = {
    get sessionStorage() {
      throw new Error('blocked');
    },
  };
  assert.equal(keepPendingInvite('b1', INVITE), false);
  assert.equal(readPendingInvite('b1'), null);
  forgetPendingInvite('b1');
  const odd = storage();
  globalThis.window = { sessionStorage: odd };
  for (const text of ['not json', '"text"', '{"email":4}', '[]']) {
    odd.setItem('tipme:business-invite:b1', text);
    assert.equal(readPendingInvite('b1'), null, text);
  }
});
