import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STATUS_WORDS,
  filterChips,
  giftSteps,
  giftTag,
  groupGifts,
} from '../src/lib/redesign-giving-gifts.ts';

const NOW = Date.parse('2026-12-27T09:00:00Z');
const gift = (createdAt, more = {}) => ({
  id: createdAt,
  createdAt,
  status: 'successful',
  ...more,
});

test('gifts are grouped by their Lagos day, newest first', () => {
  const groups = groupGifts(
    [
      gift('2026-12-27T08:00:00Z'),
      // 23:30 in London is already the next day in Lagos.
      gift('2026-12-26T23:30:00Z'),
      gift('2026-12-26T10:00:00Z'),
      gift('2026-12-24T10:00:00Z'),
      gift('2025-12-24T10:00:00Z'),
    ],
    NOW,
  );
  assert.deepEqual(
    groups.map(({ title, gifts }) => [title, gifts.length]),
    [
      ['Today', 2],
      ['Yesterday', 1],
      ['24 December', 1],
      ['24 December 2025', 1],
    ],
  );
  assert.deepEqual(groupGifts([], NOW), []);
});

test('a browser clock behind the server still says Today', () => {
  assert.equal(
    groupGifts([gift('2026-12-28T08:00:00Z')], NOW)[0].title,
    'Today',
  );
});

test('only a gift that isn’t simply paid has a tag', () => {
  assert.equal(giftTag('successful'), null);
  assert.deepEqual(giftTag('pending'), {
    text: 'Not confirmed yet',
    tone: 'wait',
  });
  assert.deepEqual(giftTag('failed'), {
    text: 'Didn’t go through',
    tone: 'bad',
  });
  assert.deepEqual(giftTag('refunded'), { text: 'Refunded', tone: 'wait' });
  assert.equal(STATUS_WORDS.successful, 'Paid');
});

test('each filter in use is a chip that says what it is', () => {
  const lists = {
    categories: [{ id: 'c1', name: 'Tithe' }],
    branches: [{ id: 'b1', name: 'Yaba' }],
  };
  const none = {
    q: 'TMG',
    categoryId: '',
    branchId: '',
    status: '',
    from: '',
    to: '',
  };
  // What is searched for is already in the search box.
  assert.deepEqual(filterChips(none, lists), []);
  assert.deepEqual(
    filterChips(
      {
        ...none,
        categoryId: 'c1',
        branchId: 'b1',
        status: 'refunded',
        from: '2026-12-01',
        to: '2026-12-24',
      },
      lists,
    ),
    [
      { key: 'categoryId', words: 'Tithe' },
      { key: 'branchId', words: 'Yaba' },
      { key: 'status', words: 'Refunded' },
      { key: 'from', words: 'From 1 Dec 2026' },
      { key: 'to', words: 'To 24 Dec 2026' },
    ],
  );
  // Its name hasn't loaded: the chip can still be removed.
  assert.deepEqual(filterChips({ ...none, categoryId: 'c9' }, lists), [
    { key: 'categoryId', words: 'What it was for' },
  ]);
});

const timeline = {
  received: '2026-12-26T13:22:00Z',
  verified: '2026-12-26T13:23:00Z',
};
const money = (paidOutAt = null, paidOutTo = null) => ({
  feeMinor: '30000',
  organisationMinor: '970000',
  paidOutAt,
  paidOutTo,
});
const steps = (status, settlement, over = timeline) =>
  giftSteps({ status, timeline: over, settlement });

test('a paid gift says how far its money got', () => {
  assert.deepEqual(
    steps('successful', money('2026-12-26T15:00:00Z', 'account')),
    [
      { label: 'Paid', small: '26 Dec 2026, 14:23', state: 'done' },
      { label: 'In your balance', small: '26 Dec 2026, 16:00', state: 'done' },
    ],
  );
  assert.equal(
    steps('successful', money('2026-12-26T15:00:00Z', 'bank'))[1].label,
    'Paid to your bank',
  );
  assert.deepEqual(steps('successful', money())[1], {
    label: 'On its way to you',
    small: 'Not paid out yet',
    state: 'next',
  });
  // An older API gives no money part: nothing is said about it.
  assert.equal(steps('successful', undefined).length, 1);
  // Paid, though TipMe's own check has no time: the time it was given.
  assert.equal(
    steps('successful', undefined, { ...timeline, verified: null })[0].small,
    '26 Dec 2026, 14:22',
  );
});

test('a gift not paid never says money arrived', () => {
  assert.deepEqual(steps('failed', money()), [
    {
      label: 'The payment didn’t go through',
      small: '26 Dec 2026, 14:22. No money reached you.',
      state: 'bad',
    },
  ]);
  assert.deepEqual(steps('pending', money()), [
    {
      label: 'Waiting for the payment',
      small: 'A bank transfer can take a few minutes.',
      state: 'next',
    },
  ]);
});

test('a refunded gift says it was paid and went back', () => {
  assert.deepEqual(
    steps('refunded', money('2026-12-26T15:00:00Z', 'account')).map(
      ({ label, state }) => [label, state],
    ),
    [
      ['Paid', 'done'],
      ['Refunded', 'done'],
    ],
  );
});
