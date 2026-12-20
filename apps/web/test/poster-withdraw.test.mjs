import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actWords,
  beatOf,
  LEAVING_MS,
  nextBeat,
  amountHint,
  amountWidthEm,
  circleAmount,
  confirmRows,
  WITHDRAW_HOLD_MS,
  posterWithdrawPhase,
  quickAmounts,
  withdrawActions,
  withdrawChip,
  WITHDRAW_TIMING,
} from '../src/lib/poster-withdraw.ts';
import { OFFLINE_WITHDRAW } from '../src/lib/poster-home.ts';
import { bankLabel, bankLine } from '../src/lib/withdrawal-bank.ts';
import { TOO_SMALL } from '../src/lib/withdraw-state.ts';

// The poster Withdraw (plan 2026-12-12-dashboard-withdraw-fidelity, Task 1): which part of the
// screen shows, in exactly the order today's Withdraw page decides it (withdraw-view.tsx's early
// returns), so the poster never shows a collect recipient today's screen or a form too early.

/** A read that has everything: a ready quote with money to send. */
const settled = (over = {}) => ({
  balanceFailed: false,
  collectFailed: false,
  summaryRead: true,
  collectKnown: true,
  collecting: false,
  collectComing: false,
  quoteSettled: true,
  readyWithMoney: true,
  ...over,
});

test("posterWithdrawPhase follows today's order", async (t) => {
  await t.test(
    'a balance that failed to load is failed, before anything else',
    () => {
      assert.equal(
        posterWithdrawPhase(
          settled({
            balanceFailed: true,
            summaryRead: false,
            collectFailed: true,
          }),
        ),
        'failed',
      );
    },
  );
  await t.test('collect read failed beats a loaded summary', () => {
    assert.equal(
      posterWithdrawPhase(settled({ collectFailed: true })),
      'failed',
    );
    assert.equal(
      posterWithdrawPhase(
        settled({ collectFailed: true, collectKnown: false }),
      ),
      'failed',
    );
  });
  await t.test('no summary yet, or collect not yet known, is loading', () => {
    assert.equal(
      posterWithdrawPhase(settled({ summaryRead: false })),
      'loading',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectKnown: false })),
      'loading',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectKnown: false, collecting: true })),
      'loading',
    );
  });
  await t.test('collecting beats a ready quote', () => {
    assert.equal(
      posterWithdrawPhase(settled({ collecting: true })),
      'collect-bank',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collecting: true, collectComing: true })),
      'collect-bank',
    );
  });
  await t.test('collect on its way never waits for the quote', () => {
    assert.equal(
      posterWithdrawPhase(
        settled({
          collectComing: true,
          quoteSettled: false,
          readyWithMoney: false,
        }),
      ),
      'collect-coming',
    );
    assert.equal(
      posterWithdrawPhase(settled({ collectComing: true })),
      'collect-coming',
    );
  });
  await t.test('a quote still loading is loading', () => {
    assert.equal(
      posterWithdrawPhase(
        settled({ quoteSettled: false, readyWithMoney: false }),
      ),
      'loading',
    );
  });
  await t.test('ready with money is the amount panel', () => {
    assert.equal(posterWithdrawPhase(settled()), 'amount');
  });
  await t.test('ready with nothing to withdraw is blocked', () => {
    assert.equal(
      posterWithdrawPhase(settled({ readyWithMoney: false })),
      'blocked',
    );
  });
});

// Task 2: the amount panel's words and numbers (reference #/withdraw, wireCircle, wpct).

const MIN = 200_000n; // ₦2,000, the smallest withdrawal

test('quickAmounts: 25% and 50% floored to ₦50, never below the minimum or the whole', () => {
  assert.deepEqual(quickAmounts(190_000n, MIN), [
    { label: 'All of it', minor: 190_000n },
  ]);
  assert.deepEqual(quickAmounts(20_030_000n, MIN), [
    { label: '25%', minor: 5_005_000n },
    { label: '50%', minor: 10_015_000n },
    { label: 'All of it', minor: 20_030_000n },
  ]);
  // ₦5,000: 25% is ₦1,250 (below the minimum), 50% is ₦2,500.
  assert.deepEqual(quickAmounts(500_000n, MIN), [
    { label: '50%', minor: 250_000n },
    { label: 'All of it', minor: 500_000n },
  ]);
  // Never a percentage equal to the whole (a tiny balance floors to itself or to 0).
  for (const { label, minor } of quickAmounts(5_000n, 0n))
    if (label !== 'All of it') assert.ok(minor > 0n && minor < 5_000n);
  assert.deepEqual(quickAmounts(0n, MIN), []);
});

test('circleAmount: ₦500 steps on the curve, exactly everything when full, never more', () => {
  assert.equal(circleAmount(0, 190_000n), 0n);
  const half = circleAmount(0.5, 10_000_000n);
  assert.equal(half % 50_000n, 0n);
  assert.equal(half, 3_300_000n); // 0.5^1.6 × ₦100,000 = ₦32,988 → ₦33,000
  assert.equal(circleAmount(1, 190_123n), 190_123n);
  assert.equal(circleAmount(1.4, 190_123n), 190_123n);
  assert.ok(circleAmount(0.999, 190_123n) <= 190_123n);
  assert.equal(circleAmount(-1, 190_000n), 0n);
});

test('amountHint: the error, over what can go, too small, else a neutral line (never the total’s ready line again, fix round 1 M1)', () => {
  const base = {
    chosen: null,
    withdrawable: 190_000n,
    available: 190_000n,
    tooSmallShown: false,
    error: '',
  };
  assert.deepEqual(amountHint(base), {
    text: 'Choose how much to withdraw.',
    bad: false,
  });
  assert.deepEqual(
    amountHint({ ...base, error: 'The transfer fee changed.' }),
    {
      text: 'The transfer fee changed.',
      bad: true,
    },
  );
  assert.deepEqual(amountHint({ ...base, chosen: 99_999_900n }), {
    text: 'That’s more than your balance of ₦1,900.',
    bad: true,
  });
  assert.deepEqual(
    amountHint({ ...base, withdrawable: 150_000n, chosen: 180_000n }),
    { text: 'That’s more than the ₦1,500 you can withdraw now.', bad: true },
  );
  assert.deepEqual(
    amountHint({ ...base, chosen: 100_000n, tooSmallShown: true }),
    {
      text: TOO_SMALL,
      bad: true,
    },
  );
  // A small amount not yet checked says nothing yet.
  assert.deepEqual(amountHint({ ...base, chosen: 100_000n }), {
    text: 'Choose how much to withdraw.',
    bad: false,
  });
});

test('withdrawChip: a first withdrawal says a few hours; otherwise the §12 line', () => {
  assert.equal(WITHDRAW_TIMING, 'Usually within about 30 minutes');
  assert.equal(
    withdrawChip('Your first withdrawal can take a few hours.'),
    'First withdrawals can take a few hours.',
  );
  assert.equal(withdrawChip(null), WITHDRAW_TIMING);
});

test('amountWidthEm grows with the text, never under 2em', () => {
  assert.equal(amountWidthEm(''), 2);
  assert.equal(amountWidthEm('0'), 2);
  assert.equal(amountWidthEm('1,900'), 3.3);
  assert.ok(Math.abs(amountWidthEm('100,000') - 4.5) < 1e-9);
});

// Task 3: the confirm sheet (reference withdrawReview; plan flag F1: no name row).
test('confirmRows: where, when, the fee, what arrives and what is left, in order', () => {
  assert.equal(WITHDRAW_HOLD_MS, 1100);
  const user = confirmRows({
    bank: 'GTBank ••6789',
    arrives: WITHDRAW_TIMING,
    feeMinor: 5_000n,
    feePaidBy: 'user',
    receiveMinor: 995_000n,
    leftMinor: 50_000n,
  });
  assert.deepEqual(user, [
    { label: 'To', value: { text: 'GTBank ••6789' } },
    { label: 'Arrives', value: { text: 'Usually within about 30 minutes' } },
    { label: 'Transfer fee', value: { minor: 5_000n } },
    { label: 'You’ll receive', value: { minor: 995_000n } },
    // It tells the balance, so it hides with Hide balance on (G2 round 2).
    {
      label: 'Left in your balance',
      value: { minor: 50_000n },
      balance: true,
    },
  ]);
  const tipme = confirmRows({
    bank: 'GTBank ••6789',
    arrives: 'First withdrawals can take a few hours.',
    feeMinor: 0n,
    feePaidBy: 'tipme',
    receiveMinor: 1_000_000n,
    leftMinor: 0n,
  });
  assert.deepEqual(tipme[2], {
    label: 'Transfer fee',
    value: { text: 'Free' },
  });
  assert.deepEqual(tipme[3], {
    label: 'You’ll receive',
    value: { minor: 1_000_000n },
  });
  // "Free" only when TipMe pays: a user-paid ₦0 fee is still a figure.
  const zero = confirmRows({
    bank: 'x',
    arrives: 'y',
    feeMinor: 0n,
    feePaidBy: 'user',
    receiveMinor: 1n,
    leftMinor: 0n,
  });
  assert.deepEqual(zero[2].value, { minor: 0n });
});

// Task 4: the money act moves only on the real withdrawal (SKILL hard rule 7; MOTION §4).
const row = (state) => ({ payoutId: 'p1', state });

test('beatOf: a row says where the money is; without one, the request status', () => {
  assert.equal(beatOf(row('requested'), null), 'leaving');
  assert.equal(beatOf(row('processing'), null), 'way');
  assert.equal(beatOf(row('in_review'), null), 'checking');
  assert.equal(beatOf(row('sent'), null), 'landed');
  assert.equal(beatOf(row('failed'), null), 'failed');
  assert.equal(beatOf(row('reversed'), null), 'reversed');
  assert.equal(beatOf(null, 'PROCESSING'), 'way');
  assert.equal(beatOf(null, 'PAID'), 'landed');
  assert.equal(beatOf(null, 'FAILED'), 'failed');
  assert.equal(beatOf(null, 'REVERSED'), 'reversed');
  assert.equal(beatOf(null, 'REQUESTED'), 'leaving');
  assert.equal(beatOf(null, null), 'leaving');
  assert.equal(beatOf(null, 'SOMETHING_NEW'), 'leaving');
  // The row wins over the request's first answer.
  assert.equal(beatOf(row('processing'), 'PAID'), 'way');
  assert.equal(beatOf(row('sent'), 'PROCESSING'), 'landed');
});

test('nextBeat: final beats stay; never back to leaving; never landed from a row on its way', () => {
  for (const end of ['landed', 'failed', 'reversed'])
    for (const real of [
      'leaving',
      'way',
      'checking',
      'landed',
      'failed',
      'reversed',
    ])
      assert.equal(nextBeat(end, real), end);
  assert.equal(nextBeat('way', 'leaving'), 'way');
  assert.equal(nextBeat('checking', 'leaving'), 'checking');
  assert.equal(nextBeat('leaving', 'leaving'), 'leaving');
  assert.equal(nextBeat('leaving', 'way'), 'way');
  assert.equal(nextBeat('way', 'checking'), 'checking');
  assert.equal(nextBeat('checking', 'way'), 'way');
  assert.equal(nextBeat('way', 'landed'), 'landed');
  assert.notEqual(nextBeat('way', 'way'), 'landed');
  assert.equal(nextBeat('leaving', 'failed'), 'failed');
  assert.equal(LEAVING_MS, 2500);
});

test('actWords: the six beats in the skill’s words, no provider named', () => {
  const o = { amount: '₦1,900', receive: '₦1,850', bank: 'GTBank ••6789' };
  assert.deepEqual(actWords('leaving', o), {
    title: 'Leaving TipMe',
    say: 'Hold tight. Your money is on the move.',
    stamp: null,
    dark: false,
  });
  assert.deepEqual(actWords('way', o), {
    title: 'On its way',
    say: 'Out of TipMe and heading to GTBank ••6789.',
    stamp: null,
    dark: false,
  });
  assert.deepEqual(actWords('checking', o), {
    title: 'Being checked',
    say: 'Our payment partner is checking it.',
    stamp: null,
    dark: false,
  });
  // Plan flag F9: a person who signs in by phone has no email, so no receipt clause.
  assert.deepEqual(actWords('landed', o), {
    title: 'Landed.',
    say: '₦1,850 is in your bank.',
    stamp: 'LANDED',
    dark: true,
  });
  // Only when the receipt email really goes (a verified email on the account): the reference's line.
  assert.equal(
    actWords('landed', { ...o, receiptEmailed: true }).say,
    '₦1,850 is in your bank. We’ve emailed you the receipt.',
  );
  assert.equal(
    actWords('landed', { ...o, receiptEmailed: false }).say,
    '₦1,850 is in your bank.',
  );
  assert.equal(
    actWords('failed', { ...o, receiptEmailed: true }).say,
    'Your money is back in your balance.',
  );
  assert.deepEqual(actWords('failed', o), {
    title: 'That didn’t go through.',
    say: 'Your money is back in your balance.',
    stamp: null,
    dark: true,
  });
  assert.deepEqual(actWords('reversed', o), {
    title: 'That didn’t go through.',
    say: 'The payment was reversed. Your balance shows where the money is.',
    stamp: null,
    dark: true,
  });
  for (const beat of [
    'leaving',
    'way',
    'checking',
    'landed',
    'failed',
    'reversed',
  ])
    assert.doesNotMatch(
      JSON.stringify(actWords(beat, o)),
      /bachs|paystack|flutterwave/i,
    );
});

test('withdrawActions: offline, every money action waits and says why (Home’s words)', () => {
  for (const phase of ['amount', 'blocked', 'collect-bank', 'collect-coming'])
    assert.deepEqual(withdrawActions({ online: false, phase }), {
      enabled: false,
      reason: OFFLINE_WITHDRAW,
    });
  assert.equal(OFFLINE_WITHDRAW, 'Withdraw when you’re back online');
  assert.deepEqual(withdrawActions({ online: true, phase: 'amount' }), {
    enabled: true,
    reason: null,
  });
});

// Review fixes (withdraw-review.md I1, I2).
test('bankLabel: the bank and last four without "to " (bankLine keeps it for sentences)', () => {
  const bank = { bankName: 'GTBank', last4: '4821' };
  assert.equal(bankLabel(bank), 'GTBank ••4821');
  assert.equal(bankLine(bank), 'to GTBank ••4821');
  assert.equal(bankLabel(null), null);
});

test('beatOf: a split request with a failed part is partly sent, never landed', () => {
  const parts = (...states) =>
    states.map((state) => ({ amountMinor: '100000', state }));
  assert.equal(
    beatOf({ state: 'sent', parts: parts('sent', 'failed') }, 'PAID'),
    'partial',
  );
  assert.equal(
    beatOf({ state: 'sent', parts: parts('sent', 'sent') }),
    'landed',
  );
  assert.equal(
    beatOf({ state: 'processing', parts: parts('processing', 'failed') }),
    'way',
  );
  assert.equal(nextBeat('partial', 'landed'), 'partial');
  const words = actWords('partial', {
    amount: '₦2,000',
    receive: '₦1,950',
    bank: 'GTBank ••4821',
  });
  assert.equal(words.title, 'Partly sent');
  assert.equal(words.stamp, null);
  assert.equal(words.dark, true);
  assert.doesNotMatch(words.say, /in your bank\.|back in your balance|₦/i);
});

// Owner, 13 Dec 2026: the reference's "Name on account" row, under "To", only when a name is stored.
test('confirmRows: a stored holder name adds "Name on account" under "To"; none leaves the rows as they were', () => {
  const base = {
    bank: 'GTBank ••6789',
    arrives: WITHDRAW_TIMING,
    feeMinor: 5_000n,
    feePaidBy: 'user',
    receiveMinor: 995_000n,
    leftMinor: 50_000n,
  };
  const without = confirmRows(base);
  assert.deepEqual(confirmRows({ ...base, holder: null }), without);
  assert.deepEqual(confirmRows({ ...base, holder: '' }), without);
  const named = confirmRows({ ...base, holder: 'Chidi Okeke' });
  assert.deepEqual(
    named.map((r) => r.label),
    ['To', 'Name on account', ...without.slice(1).map((r) => r.label)],
  );
  assert.deepEqual(named[1], {
    label: 'Name on account',
    value: { text: 'Chidi Okeke' },
  });
});
