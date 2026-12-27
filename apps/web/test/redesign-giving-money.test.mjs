import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  amountProblem,
  bankNote,
  cantWithdraw,
  hasArrived,
  sameRequest,
  whyLess,
  sinceStart,
  startsAt,
  stillToCome,
  wentWords,
} from '../src/lib/redesign-giving-money.ts';

const TOTALS = {
  givenMinor: '218400000',
  giftFeesMinor: '5460000',
  withdrawalFeesMinor: '40000',
  paidOutMinor: '185000000',
  pending: {
    heldMinor: '6050000',
    inAccountMinor: '9850000',
    inWithdrawalMinor: '12000000',
  },
};

test('since the start: given, less what went, is what is still to come', () => {
  const rows = sinceStart(TOTALS);
  assert.deepEqual(
    rows.map(({ label, minor, less }) => [label, minor, less]),
    [
      ['Given', '218400000', false],
      ['TipMe’s fees on gifts', '5460000', true],
      ['Withdrawal fees', '40000', true],
      ['Paid to your bank', '185000000', true],
      ['Still to come', '27900000', false],
    ],
  );
  // The API's own promise: the rows add up.
  const [given, ...rest] = rows.map(({ minor }) => BigInt(minor));
  const toCome = rest.pop();
  assert.equal(given - rest.reduce((sum, one) => sum + one), toCome);
  assert.equal(stillToCome(TOTALS), 27900000n);
});

const NOW = Date.parse('2026-12-27T09:00:00Z');
test('when withdrawals start, in Lagos days', () => {
  assert.equal(startsAt('2026-12-27T13:05:00Z', NOW), 'today, 14:05');
  assert.equal(startsAt('2026-12-28T13:05:00Z', NOW), 'tomorrow, 14:05');
  // 23:30 in London is already the day after in Lagos.
  assert.equal(startsAt('2026-12-28T23:30:00Z', NOW), '29 Dec, 00:30');
});

const BANK = { bankName: 'Access Bank', last4: '7710' };
test('what the bank still waits for, and nothing once it is ready', () => {
  assert.equal(bankNote({ kind: 'none' }, NOW), null);
  assert.equal(bankNote({ kind: 'ready', ...BANK, accepted: true }, NOW), null);
  assert.equal(
    bankNote({ kind: 'checking', ...BANK }, NOW).title,
    'We’re checking the name on your bank',
  );
  assert.equal(
    bankNote({ kind: 'settingUp', ...BANK }, NOW).title,
    'Your bank is being set up',
  );
  assert.equal(
    bankNote({ kind: 'held', ...BANK, until: '2026-12-28T13:05:00Z' }, NOW)
      .title,
    'Withdrawals start tomorrow, 14:05',
  );
});

const ready = (more = {}) => ({
  state: 'ready',
  withdrawableMinor: '9850000',
  ledgerMinor: more.withdrawableMinor ?? '9850000',
  feeMinor: '5000',
  feePaidBy: 'user',
  destination: BANK,
  inReview: false,
  ...more,
});
test('why nothing can be withdrawn now, for every answer', () => {
  assert.equal(cantWithdraw(ready()), null);
  assert.equal(cantWithdraw(ready({ feePaidBy: 'tipme' })), null);
  const title = (quote) => cantWithdraw(quote).title;
  assert.equal(
    title(ready({ withdrawableMinor: '0' })),
    'Nothing to withdraw yet',
  );
  // Ready, but a limit or the partner keeps it back: never "nothing".
  const kept = cantWithdraw(
    ready({ withdrawableMinor: '0', ledgerMinor: '9850000' }),
  );
  assert.equal(kept.title, 'It can’t go right now');
  assert.match(kept.words, /^You have ₦98,500 ready/);
  // The same when what a limit leaves wouldn't cover the fee.
  assert.deepEqual(
    cantWithdraw(ready({ withdrawableMinor: '4000', ledgerMinor: '9850000' })),
    kept,
  );
  // One the partner is looking at is said whatever the answer.
  for (const quote of [
    ready({ withdrawableMinor: '0', inReview: true }),
    { state: 'provider_unavailable', inReview: true },
  ])
    assert.match(
      cantWithdraw(quote).words,
      /A withdrawal is being checked by our payment partner\.$/,
    );
  const low = cantWithdraw(ready({ withdrawableMinor: '4000' }));
  assert.equal(low.title, 'Not enough to withdraw yet');
  assert.equal(
    low.words,
    'You have ₦40. That isn’t more than the ₦50 bank transfer fee.',
  );
  // TipMe pays: any amount can go.
  assert.equal(
    cantWithdraw(ready({ withdrawableMinor: '4000', feePaidBy: 'tipme' })),
    null,
  );
  assert.equal(
    title({ state: 'setup_needed' }),
    'Your account is still being set up',
  );
  assert.equal(
    title({ state: 'no_destination' }),
    'Add your bank account first',
  );
  assert.equal(
    title({ state: 'destination_pending' }),
    'Your bank account is being checked',
  );
  assert.equal(
    title({ state: 'paused', reason: 'switched_off' }),
    'Withdrawals are paused for now',
  );
  assert.match(
    cantWithdraw({ state: 'paused', reason: 'review' }).words,
    /support@usetipme\.xyz/,
  );
  for (const quote of [null, { state: 'provider_unavailable' }])
    assert.equal(title(quote), 'We can’t check your balance right now');
});

test('less than all that is ready can go: why, and only what is known', () => {
  const less = { withdrawableMinor: '5000000', ledgerMinor: '9850000' };
  assert.equal(whyLess(ready()), '');
  assert.match(whyLess(ready(less)), /has a limit/);
  // An account that couldn’t be read, or waits for its bank, is no limit.
  for (const more of [{ partial: true }, { bankDetailsNeeded: true }])
    assert.equal(
      whyLess(ready({ ...less, ...more })),
      'The rest can’t go right now.',
    );
});

test('a request that may have arrived is asked again as the same one', () => {
  const kept = { key: 'k', amountMinor: '9850000', feePaidBy: 'user' };
  assert.equal(sameRequest(kept, '9850000', 'user'), true);
  assert.equal(sameRequest(kept, '5000000', 'user'), false);
  assert.equal(sameRequest(kept, '9850000', 'tipme'), false);
  assert.equal(sameRequest(null, '9850000', 'user'), false);
  // It arrived once the list has it, with or without its fee; another amount is another one.
  const row = (amountMinor) => ({
    groupId: 'new',
    amountMinor,
    feeMinor: '5000',
  });
  assert.equal(hasArrived(kept, [row('9850000')], new Set()), true);
  assert.equal(hasArrived(kept, [row('9845000')], new Set()), true);
  assert.equal(hasArrived(kept, [row('100000')], new Set()), false);
  assert.equal(hasArrived(kept, [row('9850000')], new Set(['new'])), false);
  // The list was never read before it: nothing says which is new.
  assert.equal(hasArrived(kept, [row('9850000')], null), false);
});

test('an amount that can’t go is said while it is typed', () => {
  const state = { most: 9850000n, ready: 9850000n, fee: 5000n };
  assert.equal(amountProblem(9850000n, state), '');
  assert.equal(amountProblem(null, state), '');
  assert.equal(amountProblem(15000000n, state), 'You have ₦98,500 ready.');
  // A limit keeps some of it back: more is ready than can go.
  assert.equal(
    amountProblem(15000000n, { ...state, most: 5000000n }),
    'You can withdraw up to ₦50,000 now.',
  );
  assert.equal(
    amountProblem(4000n, state),
    'That isn’t more than the ₦50 bank transfer fee.',
  );
  assert.equal(amountProblem(4000n, { ...state, fee: 0n }), '');
});

test('each withdrawal says where it is, in words', () => {
  assert.deepEqual(wentWords('on_the_way').tag, {
    text: 'On its way',
    tone: 'wait',
  });
  assert.equal(wentWords('paid').tag, null);
  assert.deepEqual(wentWords('part_paid').tag, {
    text: 'Part came back',
    tone: 'wait',
  });
  assert.deepEqual(wentWords('failed').tag, {
    text: 'Came back',
    tone: 'bad',
  });
  // Money is only said to be back where some of it is.
  for (const [status, back] of [
    ['on_the_way', false],
    ['paid', false],
    ['part_paid', true],
    ['failed', true],
  ])
    assert.equal(
      /back in your balance/.test(wentWords(status).words),
      back,
      status,
    );
});
