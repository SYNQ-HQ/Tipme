import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import {
  rowLine,
  rowTag,
  sentIn,
  tapeItems,
} from '../src/lib/poster-withdraw-lower.ts';

// The poster Withdraw's lower half (plan 2026-12-12-dashboard-withdraw-fidelity, Task 6): the
// withdrawals list's tags and lines, and the tape, only from what the API says.

const AT = '2026-12-03T13:00:00.000Z'; // 14:00 in Lagos, 3 Dec
const after = (minutes) =>
  new Date(Date.parse(AT) + minutes * 60_000).toISOString();

const row = (over = {}) => ({
  payoutId: 'w1',
  requestedAt: AT,
  paidAt: null,
  currency: 'NGN',
  amountMinor: '4000000',
  state: 'requested',
  bank: null,
  parts: null,
  ...over,
});

test('sentIn: whole minutes under an hour, whole hours under a day, then days', () => {
  assert.equal(sentIn(AT, after(18)), '18 min');
  assert.equal(sentIn(AT, after(59)), '59 min');
  assert.equal(sentIn(AT, after(120)), '2 h');
  assert.equal(sentIn(AT, after(23 * 60 + 59)), '23 h');
  assert.equal(sentIn(AT, after(24 * 60)), '1 day');
  assert.equal(sentIn(AT, after(3 * 24 * 60 + 300)), '3 days');
  assert.equal(sentIn(AT, null), null);
  assert.equal(sentIn(AT, after(0)), null);
});

test('rowTag: each state the API reports, in the reference’s tones', () => {
  assert.deepEqual(rowTag(row({ state: 'sent', paidAt: after(21) })), {
    tone: 'ok',
    text: 'Sent in 21 min',
    dot: false,
  });
  assert.deepEqual(rowTag(row({ state: 'sent', paidAt: after(5000) })), {
    tone: 'ok',
    text: 'Sent in 3 days',
    dot: false,
  });
  assert.deepEqual(rowTag(row({ state: 'sent', paidAt: null })), {
    tone: 'ok',
    text: 'Sent',
    dot: false,
  });
  // Review I5: the act's words. "On its way" only once the API says processing.
  assert.deepEqual(rowTag(row({ state: 'requested' })), {
    tone: 'warn',
    text: 'Leaving TipMe',
    dot: true,
  });
  assert.deepEqual(rowTag(row({ state: 'processing' })), {
    tone: 'warn',
    text: 'On its way',
    dot: true,
  });
  assert.deepEqual(rowTag(row({ state: 'in_review' })), {
    tone: 'warn',
    text: 'Being checked',
    dot: true,
  });
  assert.deepEqual(rowTag(row({ state: 'failed' })), {
    tone: 'bad',
    text: 'Failed',
    dot: false,
  });
  assert.deepEqual(rowTag(row({ state: 'reversed' })), {
    tone: 'bad',
    text: 'Reversed',
    dot: false,
  });
});

test('rowTag: a request partly sent says so', () => {
  const parts = [
    { amountMinor: '2000000', state: 'sent' },
    { amountMinor: '2000000', state: 'processing' },
  ];
  assert.deepEqual(rowTag(row({ state: 'processing', parts })), {
    tone: 'warn',
    text: WITHDRAW_SPLIT_COPY.partlySent,
    dot: true,
  });
});

test('rowLine: the Lagos date and time, and the bank when the row has one', () => {
  assert.equal(rowLine(row()), '3 Dec, 14:00');
  assert.equal(
    rowLine(row({ bank: { bankName: 'GTBank', last4: '4821' } })),
    '3 Dec, 14:00 · GTBank ••4821',
  );
});

test('tapeItems: landed, on its way, never a failed one', () => {
  assert.deepEqual(
    tapeItems([
      row({ payoutId: 'a', state: 'sent', paidAt: after(21) }),
      row({ payoutId: 'b', state: 'sent', paidAt: null }),
      row({ payoutId: 'c', state: 'processing', amountMinor: '2500000' }),
      row({ payoutId: 'd', state: 'in_review' }),
      row({ payoutId: 'g', state: 'requested' }),
      row({ payoutId: 'e', state: 'failed' }),
      row({ payoutId: 'f', state: 'reversed' }),
    ]),
    [
      { id: 'a', amountMinor: '4000000', words: 'landed in 21 min' },
      { id: 'b', amountMinor: '4000000', words: 'landed' },
      { id: 'c', amountMinor: '2500000', words: 'on its way' },
      { id: 'd', amountMinor: '4000000', words: 'being checked' },
      { id: 'g', amountMinor: '4000000', words: 'leaving TipMe' },
    ],
  );
});

test('tapeItems: none yet is the share lines; not read is nothing', () => {
  assert.deepEqual(tapeItems([]), [
    { id: 'share', amountMinor: null, words: 'Share your link' },
    {
      id: 'tip',
      amountMinor: null,
      lead: 'A little tip',
      words: 'goes a long way',
    },
  ]);
  assert.deepEqual(tapeItems(null), []);
});
