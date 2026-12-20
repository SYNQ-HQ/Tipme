import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postTipmePaid } from '../src/lib/embed/tipme-paid.ts';

// Public API step 7 (plan Task 6): the receipt tells the tip button's page a tip was paid, once.

const TIP = 'tip_' + 'a1B2c3D4e5F6g7H8i9J0k1L2';
const paid = {
  state: 'paid',
  publicId: TIP,
  amountMinor: '500000',
  currency: 'NGN',
  recipient: { handle: 'ada', displayName: 'Ada Lovelace' },
};
const fakeWindow = ({ closed = false, opener = true } = {}) => {
  const posts = [];
  return {
    posts,
    win: {
      opener: opener
        ? {
            closed,
            postMessage: (message, target) => posts.push({ message, target }),
          }
        : null,
    },
  };
};

test('a paid tip posts exactly four keys to the opener, once', () => {
  const { posts, win } = fakeWindow();
  const sent = new Set();
  assert.equal(postTipmePaid(paid, win, sent), true);
  assert.equal(postTipmePaid(paid, win, sent), false);
  assert.equal(postTipmePaid({ ...paid }, win, sent), false);
  assert.deepEqual(posts, [
    {
      message: {
        type: 'tipme:paid',
        tip: TIP,
        amount: '500000',
        currency: 'NGN',
      },
      target: '*',
    },
  ]);
  assert.doesNotMatch(JSON.stringify(posts), /Ada|ada/);
});

test('nothing while the tip is not paid, without an opener, or with one closed', () => {
  for (const state of [
    'waiting',
    'checking',
    'collected',
    'declined',
    'cancelled',
  ]) {
    const { posts, win } = fakeWindow();
    assert.equal(postTipmePaid({ ...paid, state }, win, new Set()), false);
    assert.equal(posts.length, 0, state);
  }
  for (const shape of [{ opener: false }, { closed: true }]) {
    const { posts, win } = fakeWindow(shape);
    assert.equal(postTipmePaid(paid, win, new Set()), false);
    assert.equal(posts.length, 0);
  }
});

test('never the internal id: no public id, no message', () => {
  const { posts, win } = fakeWindow();
  const older = { ...paid };
  delete older.publicId;
  assert.equal(postTipmePaid(older, win, new Set()), false);
  assert.equal(
    postTipmePaid(
      { ...paid, publicId: '0b6f1c1e-1111-4222-8333-944444444444' },
      win,
      new Set(),
    ),
    false,
  );
  assert.equal(posts.length, 0);
});

test('an opener that throws (another site navigated it) is ignored', () => {
  const win = {
    opener: {
      closed: false,
      postMessage: () => {
        throw new Error('gone');
      },
    },
  };
  assert.equal(postTipmePaid(paid, win, new Set()), false);
});
