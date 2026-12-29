import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  businessAmountProblem,
  businessCanSend,
  businessMoneyState,
  businessPayoutSteps,
} from '../src/lib/business/money-state.ts';

// Business release 2, PR R2-B: what a business's Money section says and allows, from its quote.

const ready = (over = {}) => ({
  state: 'ready',
  withdrawableMinor: '1800000',
  ledgerMinor: '1800000',
  providerMinor: '1800000',
  feeMinor: '0',
  feePaidBy: 'user',
  destination: { bankName: 'Pretend Guaranty Bank', last4: '6789' },
  inReview: false,
  ...over,
});

// The bank's checks (owner, 27 Dec 2026), as the quote names them.
const wait = (reason, until) => ({
  state: 'destination_pending',
  reason,
  ...(until ? { until } : {}),
  inReview: false,
});
const WAITS = [
  wait('name_check'),
  wait('name_changed'),
  wait('new_bank', '2026-12-28T13:05:00.000Z'),
];

test('ready: the owner can withdraw up to what the quote allows, to the business’s bank', () => {
  const state = businessMoneyState(ready());
  assert.equal(state.canWithdraw, true);
  assert.equal(state.withdrawableMinor, 1800000n);
  assert.match(state.notice.body, /Pretend Guaranty Bank ••6789/);
});

test('below zero after a reversal, or paused, nothing can be withdrawn and it says why', () => {
  const below = businessMoneyState({
    state: 'paused',
    reason: 'reversal',
    inReview: false,
  });
  assert.equal(below.canWithdraw, false);
  assert.equal(below.withdrawableMinor, 0n);
  assert.match(below.notice.body, /refund|chargeback/i);
  const off = businessMoneyState({
    state: 'paused',
    reason: 'switched_off',
    inReview: false,
  });
  assert.equal(off.canWithdraw, false);
  assert.match(off.notice.body, /paused/);
});

test('no bank yet points at the bank card; no quote is never a yes', () => {
  const none = businessMoneyState({ state: 'no_destination', inReview: false });
  assert.equal(none.canWithdraw, false);
  assert.equal(none.notice.href, '#business-bank');
  for (const quote of [
    null,
    { state: 'provider_unavailable', inReview: false },
  ])
    assert.equal(businessMoneyState(quote).canWithdraw, false);
  const nothing = businessMoneyState(
    ready({ withdrawableMinor: '0', ledgerMinor: '0' }),
  );
  assert.equal(nothing.canWithdraw, false);
});

test('copy never names the payment provider or implies approval', () => {
  const states = [
    ready(),
    { state: 'paused', reason: 'reversal', inReview: false },
    { state: 'paused', reason: 'review', inReview: false },
    { state: 'setup_needed', requirementsDue: [], inReview: false },
    { state: 'destination_pending', inReview: false },
    ...WAITS,
    null,
  ];
  for (const quote of states) {
    const { notice } = businessMoneyState(quote);
    assert.doesNotMatch(
      `${notice.title} ${notice.body}`,
      /bachs|licen[cs]ed|approved/i,
    );
  }
});

// Option B: a business sets up its own payout account with our payment partner, and withdraws in
// batches of at least the business minimum, or everything it has (owner, 12 Nov 2026: the business
// pays the ₦50 transfer fee from the amount, so taking everything costs TipMe nothing).
test('setup needed asks the owner to set up the business’s payout account', () => {
  const { notice, canWithdraw } = businessMoneyState({
    state: 'setup_needed',
    requirementsDue: [],
    inReview: false,
  });
  assert.equal(canWithdraw, false);
  assert.equal(notice.title, 'Set up the business’s payout account');
  assert.match(notice.body, /our payment partner/);
});

test('a business may send from its minimum up to what it can withdraw, or everything it has', () => {
  // The minimum is the minimum tip, ₦2,000 (owner, 14 Nov 2026), from the shared rule.
  const fee = BigInt(5000);
  assert.equal(businessCanSend(BigInt(199999), BigInt(600000), fee), false);
  assert.equal(businessCanSend(BigInt(200000), BigInt(600000), fee), true);
  assert.equal(businessCanSend(BigInt(600001), BigInt(600000), fee), false);
  assert.equal(businessCanSend(BigInt(0), BigInt(600000), fee), false);
  // Everything, though under the minimum: allowed again now the business pays the fee.
  assert.equal(businessCanSend(BigInt(199999), BigInt(199999), fee), true);
  assert.equal(businessCanSend(BigInt(5001), BigInt(5001), fee), true);
  // Not more than the fee: nothing would arrive.
  assert.equal(businessCanSend(BigInt(5000), BigInt(5000), fee), false);
});

test('a balance not more than the ₦50 fee can’t be withdrawn, and it says why in plain words', () => {
  for (const withdrawableMinor of ['5000', '1200']) {
    const state = businessMoneyState(
      ready({
        withdrawableMinor,
        ledgerMinor: withdrawableMinor,
        feeMinor: '5000',
      }),
    );
    assert.equal(state.canWithdraw, false);
    assert.equal(state.withdrawableMinor, 0n);
    assert.match(state.notice.body, /₦50 transfer fee/);
    assert.match(state.notice.body, /stays in the business’s balance/);
    assert.doesNotMatch(
      `${state.notice.title} ${state.notice.body}`,
      /bachs|WITHDRAWAL_BELOW_FEE/i,
    );
  }
  // Just above the fee: the owner can take it all.
  const above = businessMoneyState(
    ready({ withdrawableMinor: '5001', ledgerMinor: '5001', feeMinor: '5000' }),
  );
  assert.equal(above.canWithdraw, true);
});

test('the business’s ready notice says the fee comes off the amount, never that TipMe pays', () => {
  const state = businessMoneyState(ready({ feeMinor: '5000' }));
  assert.match(state.notice.body, /₦50 transfer fee comes off/);
  assert.doesNotMatch(state.notice.body, /TipMe pays/);
});

// Per-provider balances, Task 9 fix round 1: the business's Money section says what of its balance
// can't go now, in the business's words, beside a usable form. Never a provider's name.
test('a ready business quote adds its notices in the business’s words', () => {
  assert.deepEqual(businessMoneyState(ready()).extraNotices, []);
  const all = businessMoneyState(
    ready({ partial: true, bankDetailsNeeded: true, heldElsewhere: true }),
  );
  assert.equal(all.canWithdraw, true);
  assert.deepEqual(
    all.extraNotices.map((notice) => notice.body),
    [
      'Some of the business’s balance can’t be withdrawn right now. Try again later.',
      'Add the business’s bank account again to withdraw all of its balance.',
      'Some of the business’s tips were paid in a way TipMe can’t pay out from yet. They’re safe, and stay in the business’s balance until withdrawals open.',
    ],
  );
  const bank = all.extraNotices[1];
  assert.equal(bank.href, '#business-bank');
  assert.equal(bank.linkLabel, 'Add bank account again');
  assert.deepEqual(
    all.extraNotices.map((notice) => notice.title),
    [
      'Some of the business’s balance is on hold',
      'Bank account needed',
      'Some tips can’t be paid out yet',
    ],
  );
  for (const notice of all.extraNotices) {
    assert.ok(!notice.body.startsWith(notice.title), notice.title);
    assert.doesNotMatch(JSON.stringify(notice), /\byour\b|mock|bachs/i);
  }
  // A quote that isn't ready, or none: its own notice says it.
  assert.deepEqual(businessMoneyState(null).extraNotices, []);
  assert.deepEqual(
    businessMoneyState({ state: 'no_destination', inReview: false })
      .extraNotices,
    [],
  );
});

// Audit #15: both setup steps, numbered, in plain words; done and current marked.
test('account not set up: two numbered steps, the first current', () => {
  for (const account of ['needed', 'setting_up']) {
    const steps = businessPayoutSteps(account, { state: 'setup_needed' });
    assert.deepEqual(
      steps.map((step) => [step.title, step.status]),
      [
        ['Set up your payout account', 'current'],
        ['Add your bank account', 'upcoming'],
      ],
    );
  }
  const steps = businessPayoutSteps('needed', null);
  assert.equal(
    steps[0].body,
    'Our payment partner checks who owns the business. It opens on their site and takes a few minutes.',
  );
  assert.equal(steps[1].body, 'Where your business’s tips are paid.');
});

test('account ready, no bank yet: the first step is done, the second current', () => {
  const steps = businessPayoutSteps('ready', { state: 'no_destination' });
  assert.deepEqual(
    steps.map((step) => step.status),
    ['done', 'current'],
  );
});

test('no steps once the bank is added, or when no account is needed, or when paused', () => {
  assert.equal(
    businessPayoutSteps('ready', { state: 'destination_pending' }),
    null,
  );
  assert.equal(businessPayoutSteps('ready', ready()), null);
  assert.equal(businessPayoutSteps('not_needed', ready()), null);
  assert.equal(
    businessPayoutSteps('ready', { state: 'paused', reason: 'switched_off' }),
    null,
  );
});

test('the steps never name the provider', () => {
  const text = JSON.stringify(businessPayoutSteps('needed', null));
  assert.doesNotMatch(text, /bachs|paystack|flutterwave|bank details/i);
});

test('a bank that can’t be paid to yet says why, and when or how that ends', () => {
  const [check, renamed, fresh] = WAITS.map(businessMoneyState);
  for (const state of [check, renamed, fresh])
    assert.equal(state.canWithdraw, false);
  assert.match(check.notice.body, /doesn’t clearly match the business’s name/);
  assert.equal(check.bankWord, 'Being checked');
  // Renamed since the check: adding the bank again checks it against the new name.
  assert.match(renamed.notice.body, /Add the bank account again/);
  assert.equal(renamed.notice.href, '#business-bank');
  assert.equal(renamed.bankWord, 'Add it again');
  // The time comes from the server, on Lagos time.
  assert.match(fresh.notice.body, /from 28 Dec, 14:05/);
  assert.match(fresh.notice.body, /support@usetipme\.xyz/);
  assert.equal(fresh.bankWord, 'From 28 Dec, 14:05');
});

test('a bank with nothing to wait for keeps its own word', () => {
  assert.equal(businessMoneyState(ready()).bankWord, null);
  assert.equal(businessMoneyState(null).bankWord, null);
  assert.equal(
    businessMoneyState({ state: 'destination_pending', inReview: false })
      .bankWord,
    null,
  );
});

test('a suspended business says TipMe paused it, with staff’s reason, and nothing can be withdrawn', () => {
  const state = businessMoneyState(
    { state: 'paused', reason: 'business_suspended', inReview: false },
    'Its documents don’t match its name.',
  );
  assert.equal(state.canWithdraw, false);
  assert.equal(state.withdrawableMinor, 0n);
  assert.equal(state.notice.title, 'TipMe paused this business');
  assert.match(
    state.notice.body,
    /can’t be withdrawn and the bank account can’t be changed for now\. The balance is safe\. TipMe’s reason: Its documents don’t match its name\. Questions/,
  );
  assert.doesNotMatch(
    businessMoneyState({
      state: 'paused',
      reason: 'business_suspended',
      inReview: false,
    }).notice.body,
    /reason/,
  );
});

// Owner, 28 Dec 2026: a business can withdraw up to a limit in a day; the quote is already within it.
const limited = (leftMinor, over = {}) =>
  ready({
    withdrawableMinor: leftMinor,
    ledgerMinor: '350000000',
    providerMinor: '350000000',
    feeMinor: '5000',
    dailyLimit: { limitMinor: '200000000', leftMinor },
    ...over,
  });

test('a balance over the daily limit: the owner can take the rest of today’s, and it says so', () => {
  const state = businessMoneyState(limited('200000000'));
  assert.equal(state.canWithdraw, true);
  assert.equal(state.withdrawableMinor, 200000000n);
  assert.deepEqual(state.extraNotices, [
    {
      title: 'There’s a daily limit',
      body: 'The business can withdraw up to ₦2,000,000 a day. The rest of its ₦3,500,000 stays safe, and you can withdraw more tomorrow.',
    },
  ]);
  // Part of today's used already: what is left is offered, and the limit is still the limit.
  const later = businessMoneyState(limited('50000000'));
  assert.equal(later.withdrawableMinor, 50000000n);
  assert.match(later.extraNotices[0].body, /up to ₦2,000,000 a day/);
});

test('a balance within the daily limit never mentions one', () => {
  for (const quote of [
    ready(),
    ready({ dailyLimit: { limitMinor: '200000000', leftMinor: '200000000' } }),
    // Exactly the limit: all of it can go today.
    ready({
      withdrawableMinor: '200000000',
      ledgerMinor: '200000000',
      dailyLimit: { limitMinor: '200000000', leftMinor: '200000000' },
    }),
  ])
    assert.deepEqual(businessMoneyState(quote).extraNotices, []);
});

test('today’s limit reached: nothing left, not more than the fee, or under the smallest withdrawal', () => {
  for (const left of ['0', '4000', '150000']) {
    const state = businessMoneyState(limited(left));
    assert.equal(state.canWithdraw, false, left);
    assert.equal(state.withdrawableMinor, 0n);
    assert.deepEqual(state.notice, {
      title: 'Today’s limit is reached',
      body: 'The business has reached its limit of ₦2,000,000 for today. The rest stays safe in its balance, and you can withdraw more tomorrow.',
    });
    assert.deepEqual(state.extraNotices, [], 'said once');
  }
});

test('an amount that can’t be sent says why: over today’s limit, over the balance, or too small', () => {
  const within = limited('200000000');
  assert.equal(
    businessAmountProblem(within, 250000000n),
    'That’s over today’s limit. You can withdraw up to ₦2,000,000 now.',
  );
  assert.equal(
    businessAmountProblem(ready(), 1900000n),
    'That’s more than you have ready.',
  );
  assert.equal(
    businessAmountProblem(ready(), 100n),
    'The smallest withdrawal is ₦2,000, or everything you have.',
  );
  // With a limit in the way, "everything" is not on offer.
  assert.equal(
    businessAmountProblem(within, 100n),
    'The smallest withdrawal is ₦2,000.',
  );
});
