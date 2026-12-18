import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MONEY_WORDS } from '@tipme/contracts/copy';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  limitRoomFromQuote,
  moneyBreakdown,
  moneyTotalMinor,
  readyFromQuote,
  readyByTime,
  readyLine,
} from '../src/lib/money-words.ts';

// Flow fixes #9 + #11 (owner, 18 Dec 2026): one money vocabulary and one total. Home's big number
// and Withdraw's top figure are the same total, with one "₦Y ready to withdraw" line under it.

const summary = (over = {}) => ({
  availableMinor: '0',
  confirmingMinor: '0',
  keptMinor: '0',
  onItsWayMinor: '0',
  refundHeldMinor: '0',
  disputeHeldMinor: '0',
  ...over,
});

const quote = (over = {}) => ({
  state: 'ready',
  withdrawableMinor: '180000',
  ledgerMinor: '180000',
  providerMinor: '500000',
  feeMinor: '5000',
  feePaidBy: 'user',
  destination: { bankName: 'GTBank', last4: '1234' },
  inReview: false,
  ...over,
});
const fromQuote = (q, over = {}) =>
  readyFromQuote({
    availableMinor: '180000',
    withdrawalsAvailable: true,
    quote: q,
    ...over,
  });

test('the three words are the owner’s', () => {
  assert.equal(MONEY_WORDS.arriving, 'Arriving');
  assert.equal(MONEY_WORDS.ready, 'Ready to withdraw');
  assert.equal(MONEY_WORDS.onHold, 'On hold');
  assert.equal(MONEY_WORDS.readyLine('₦1,500'), '₦1,500 ready to withdraw');
  assert.equal(MONEY_WORDS.nothingReady, 'Nothing ready to withdraw yet');
});

test('the total is everything that is the person’s: arriving, kept, ready and on hold', () => {
  assert.equal(
    moneyTotalMinor(
      summary({
        availableMinor: '100000',
        confirmingMinor: '20000',
        keptMinor: '3000',
        onItsWayMinor: '400',
        refundHeldMinor: '50',
        disputeHeldMinor: '5',
      }),
    ),
    '123455',
  );
  assert.equal(moneyTotalMinor(summary()), '0');
  // An API from before the dispute part (fix round 1, I4) leaves it out: read as nothing.
  const { disputeHeldMinor, ...older } = summary({ availableMinor: '7' });
  void disputeHeldMinor;
  assert.equal(moneyTotalMinor(older), '7');
});

test('the ready line says the amount, or that nothing is ready yet', () => {
  assert.equal(readyLine(BigInt(150000)), '₦1,500 ready to withdraw');
  assert.equal(readyLine(BigInt(0)), 'Nothing ready to withdraw yet');
  assert.equal(readyLine(null), null);
});

test('the parts list only the non-zero ones, in order, and add up to the total', () => {
  const s = summary({
    availableMinor: '100000',
    confirmingMinor: '20000',
    onItsWayMinor: '400',
    refundHeldMinor: '50',
  });
  const view = moneyBreakdown({ summary: s, ready: BigInt(100000) });
  assert.equal(view.totalMinor, '120450');
  assert.equal(view.readyLine, '₦1,000 ready to withdraw');
  assert.deepEqual(view.parts, [
    { key: 'arriving', label: 'Arriving', minor: '20400' },
    { key: 'ready', label: 'Ready to withdraw', minor: '100000' },
    { key: 'on_hold', label: 'On hold', minor: '50' },
  ]);
  const sum = view.parts.reduce((a, p) => a + BigInt(p.minor), BigInt(0));
  assert.equal(sum.toString(), view.totalMinor);
});

test('a You collect person with no bank keeps #536’s words for the kept part', () => {
  const view = moneyBreakdown({
    summary: summary({ keptMinor: '3000' }),
    ready: BigInt(0),
  });
  assert.deepEqual(view.parts, [
    {
      key: 'kept',
      label: 'Kept for you until you add your bank account',
      minor: '3000',
    },
  ]);
  assert.equal(view.readyLine, 'Nothing ready to withdraw yet');
});

test('what can’t go now is on hold, never ready, so the ready part and line agree', () => {
  // Paused, no bank or a check: the quote allows nothing.
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '5000' }),
    ready: BigInt(0),
  });
  assert.deepEqual(view.parts, [
    { key: 'on_hold', label: 'On hold', minor: '5000' },
  ]);
  assert.equal(view.readyLine, 'Nothing ready to withdraw yet');
});

test('money still reaching the account behind a ready quote is arriving', () => {
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '5000' }),
    ready: BigInt(2000),
    stillArrivingMinor: BigInt(3000),
  });
  assert.deepEqual(view.parts, [
    { key: 'arriving', label: 'Arriving', minor: '3000' },
    { key: 'ready', label: 'Ready to withdraw', minor: '2000' },
  ]);
});

test('before the quote answers, no parts and no line: nothing is guessed (fix round 1, I3)', () => {
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '5000', onItsWayMinor: '100' }),
    ready: null,
  });
  assert.equal(view.totalMinor, '5100');
  assert.equal(view.readyLine, null);
  assert.equal(view.readyMinor, null);
  assert.deepEqual(view.parts, []);
});

test('a negative balance shows the total but no parts (fix round 1, I2)', () => {
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '-100000', onItsWayMinor: '500000' }),
    ready: BigInt(0),
  });
  assert.equal(view.totalMinor, '400000');
  assert.deepEqual(view.parts, []);
});

test('money held for a dispute is in the total and on hold (fix round 1, I4)', () => {
  const view = moneyBreakdown({
    summary: summary({
      availableMinor: '10000',
      refundHeldMinor: '200',
      disputeHeldMinor: '3000',
    }),
    ready: BigInt(10000),
  });
  assert.equal(view.totalMinor, '13200');
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '10000' },
    { key: 'on_hold', label: 'On hold', minor: '3200' },
  ]);
});

test('money over the new-account limits is on hold with its reason, never arriving (fix round 1, I1)', () => {
  // ₦300,000 in the balance, a ₦50,000 first cap: both sides hold all of it.
  const read = readyFromQuote({
    availableMinor: '30000000',
    withdrawalsAvailable: true,
    quote: quote({
      withdrawableMinor: '5000000',
      ledgerMinor: '30000000',
      providerMinor: '30000000',
    }),
    collectLimits: true,
  });
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '30000000' }),
    ...read,
  });
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '5000000' },
    {
      key: 'limit',
      label: 'On hold',
      minor: '25000000',
      note: 'New account limit',
    },
  ]);
  assert.equal(view.readyLine, '₦50,000 ready to withdraw');
  assert.equal(view.readyMinor, '5000000');
});

test('only what the partner hasn’t received yet is arriving (fix round 1, I1)', () => {
  const read = readyFromQuote({
    availableMinor: '180000',
    withdrawalsAvailable: true,
    quote: quote({
      withdrawableMinor: '80000',
      ledgerMinor: '180000',
      providerMinor: '80000',
    }),
  });
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '180000' }),
    ...read,
  });
  assert.deepEqual(view.parts, [
    { key: 'arriving', label: 'Arriving', minor: '100000' },
    { key: 'ready', label: 'Ready to withdraw', minor: '80000' },
  ]);
});

test('ready comes from the quote’s rule; unknown while it loads, fails or must be checked again', () => {
  assert.equal(fromQuote(quote()).ready, BigInt(180000));
  assert.equal(fromQuote(null).ready, null);
  assert.equal(fromQuote({ state: 'provider_unavailable' }).ready, null);
  assert.equal(fromQuote(quote(), { needsCheck: true }).ready, null);
});

test('a quote that refuses leaves nothing ready', () => {
  assert.equal(
    fromQuote({ state: 'paused', reason: 'reversal' }).ready,
    BigInt(0),
  );
  assert.equal(fromQuote({ state: 'no_destination' }).ready, BigInt(0));
});

test('no bank on a direct page, or a balance under the fee: no parts (fix round 1, M2)', () => {
  const noBank = moneyBreakdown({
    summary: summary({ availableMinor: '1000000' }),
    ...fromQuote({ state: 'no_destination' }, { availableMinor: '1000000' }),
  });
  assert.deepEqual(noBank.parts, []);
  assert.equal(noBank.readyLine, 'Nothing ready to withdraw yet');
  const small = moneyBreakdown({
    summary: summary({ availableMinor: '3000' }),
    ...fromQuote(
      quote({
        withdrawableMinor: '3000',
        ledgerMinor: '3000',
        providerMinor: '3000',
      }),
      { availableMinor: '3000' },
    ),
  });
  assert.deepEqual(small.parts, []);
  assert.equal(small.readyLine, 'Nothing ready to withdraw yet');
});

test('a ready quote that flags part of the balance leaves that part on hold, not arriving', () => {
  for (const flag of ['partial', 'bankDetailsNeeded', 'heldElsewhere']) {
    const view = moneyBreakdown({
      summary: summary({ availableMinor: '180000' }),
      ...fromQuote(
        quote({
          withdrawableMinor: '80000',
          providerMinor: '80000',
          [flag]: true,
        }),
      ),
    });
    assert.deepEqual(
      view.parts,
      [
        { key: 'ready', label: 'Ready to withdraw', minor: '80000' },
        { key: 'on_hold', label: 'On hold', minor: '100000' },
      ],
      flag,
    );
  }
});

test('Home and Withdraw share one rule for You collect: no bank yet or the bank to add again means nothing ready (fix round 1, M3)', () => {
  assert.equal(collectBlocksWithdraw(null), false);
  assert.equal(
    collectBlocksWithdraw({ verified: true, readdBank: false }),
    false,
  );
  assert.equal(
    collectBlocksWithdraw({ verified: false, readdBank: false }),
    true,
  );
  assert.equal(
    collectBlocksWithdraw({ verified: true, readdBank: true }),
    true,
  );
  // Even when the quote would allow it, a blocked person has nothing ready on both screens.
  assert.equal(fromQuote(quote(), { collectBlocked: true }).ready, BigInt(0));
});

test('a direct page’s queued withdrawals lower what can go, but that is plain On hold, never a new-account limit (fix round 2, I6)', () => {
  const read = fromQuote(
    quote({
      withdrawableMinor: '6000000',
      ledgerMinor: '8000000',
      providerMinor: '8000000',
    }),
    { availableMinor: '8000000' },
  );
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '8000000' }),
    ...read,
  });
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '6000000' },
    { key: 'on_hold', label: 'On hold', minor: '2000000' },
  ]);
});

test('the new-account limit is its own On hold row, apart from a dispute hold (fix round 2, I6)', () => {
  const read = fromQuote(
    quote({
      withdrawableMinor: '5000000',
      ledgerMinor: '30000000',
      providerMinor: '30000000',
    }),
    { availableMinor: '30000000', collectLimits: true },
  );
  const view = moneyBreakdown({
    summary: summary({
      availableMinor: '30000000',
      disputeHeldMinor: '200000',
    }),
    ...read,
  });
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '5000000' },
    { key: 'on_hold', label: 'On hold', minor: '200000' },
    {
      key: 'limit',
      label: 'On hold',
      minor: '25000000',
      note: 'New account limit',
    },
  ]);
  const sum = view.parts.reduce((a, p) => a + BigInt(p.minor), BigInt(0));
  assert.equal(sum.toString(), view.totalMinor);
});

test('new-account limits are a You collect person’s first cap or daily limit (fix round 2, I6)', () => {
  assert.equal(hasCollectLimits(null), false);
  assert.equal(
    hasCollectLimits({ firstWithdrawalCapMinor: null, dailyLimitMinor: null }),
    false,
  );
  assert.equal(
    hasCollectLimits({
      firstWithdrawalCapMinor: '5000000',
      dailyLimitMinor: null,
    }),
    true,
  );
  assert.equal(
    hasCollectLimits({
      firstWithdrawalCapMinor: null,
      dailyLimitMinor: '20000000',
    }),
    true,
  );
});

// G1 (owner, 18 Dec 2026): money follow-ups after #539.

test('a refund’s reservation is in the total and on hold, once (G1 item 2)', () => {
  const s = summary({
    availableMinor: '10000',
    refundHeldMinor: '200',
    refundReservedMinor: '700',
    disputeHeldMinor: '3000',
  });
  assert.equal(moneyTotalMinor(s), '13900');
  const view = moneyBreakdown({ summary: s, ready: BigInt(10000) });
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '10000' },
    { key: 'on_hold', label: 'On hold', minor: '3900' },
  ]);
  const sum = view.parts.reduce((a, p) => a + BigInt(p.minor), BigInt(0));
  assert.equal(sum.toString(), view.totalMinor);
  // An API from before G1 leaves it out: read as nothing.
  const { refundReservedMinor, ...older } = s;
  void refundReservedMinor;
  assert.equal(moneyTotalMinor(older), '13200');
});

// A moment before every time these tests name, so they never depend on today's date.
const BEFORE = new Date('2026-12-18T12:00:00.000Z');

test('arriving money with a known time says when it is ready, on Withdraw and Home (G1 item 1)', () => {
  assert.equal(
    MONEY_WORDS.readyBy('19 Dec, 14:05'),
    'Ready to withdraw by 19 Dec, 14:05',
  );
  // 13:05 UTC is 14:05 in Lagos.
  const at = '2026-12-19T13:05:00.000Z';
  assert.equal(readyByTime(at), '19 Dec, 14:05');
  const view = moneyBreakdown({
    summary: summary({
      availableMinor: '0',
      onItsWayMinor: '950000',
      arrivingReadyAt: at,
    }),
    ready: BigInt(0),
    now: BEFORE,
  });
  assert.deepEqual(view.parts, [
    {
      key: 'arriving',
      label: 'Ready to withdraw by 19 Dec, 14:05',
      minor: '950000',
    },
  ]);
  assert.equal(view.readyByLine, 'Ready to withdraw by 19 Dec, 14:05');
  assert.equal(view.readyLine, 'Nothing ready to withdraw yet');
});

test('the time is said only when it covers all the arriving money (G1 item 1)', () => {
  const at = '2026-12-19T13:05:00.000Z';
  // Money still being confirmed is arriving too, with no time of its own.
  const confirming = moneyBreakdown({
    summary: summary({
      onItsWayMinor: '950000',
      confirmingMinor: '5000',
      arrivingReadyAt: at,
    }),
    ready: BigInt(0),
    now: BEFORE,
  });
  assert.equal(confirming.parts[0].label, 'Arriving');
  assert.equal(confirming.readyByLine, null);
  // Money the payment partner hasn't received yet: no time either.
  const reaching = moneyBreakdown({
    summary: summary({
      availableMinor: '5000',
      onItsWayMinor: '950000',
      arrivingReadyAt: at,
    }),
    ready: BigInt(2000),
    stillArrivingMinor: BigInt(3000),
    now: BEFORE,
  });
  assert.equal(reaching.parts[0].label, 'Arriving');
  assert.equal(reaching.readyByLine, null);
  // No time known: plain Arriving, no line.
  const unknown = moneyBreakdown({
    summary: summary({ onItsWayMinor: '950000', arrivingReadyAt: null }),
    ready: BigInt(0),
  });
  assert.equal(unknown.parts[0].label, 'Arriving');
  assert.equal(unknown.readyByLine, null);
  // Nothing guessed while what can go isn't known: no parts, no line.
  const loading = moneyBreakdown({
    summary: summary({ onItsWayMinor: '950000', arrivingReadyAt: at }),
    ready: null,
  });
  assert.equal(loading.readyByLine, null);
});

test('when only the daily limit applies, its On hold row says Daily limit (G1 item 5)', () => {
  assert.equal(MONEY_WORDS.dailyLimit, 'Daily limit');
  assert.equal(collectLimitNote(null), null);
  assert.equal(
    collectLimitNote({ firstWithdrawalCapMinor: null, dailyLimitMinor: null }),
    null,
  );
  // The first withdrawal: its cap applies (with the daily limit), so New account limit.
  assert.equal(
    collectLimitNote({
      firstWithdrawalCapMinor: '5000000',
      dailyLimitMinor: '20000000',
    }),
    'New account limit',
  );
  assert.equal(
    collectLimitNote({
      firstWithdrawalCapMinor: null,
      dailyLimitMinor: '20000000',
    }),
    'Daily limit',
  );
  const daily = { firstWithdrawalCapMinor: null, dailyLimitMinor: '20000000' };
  const read = fromQuote(
    quote({
      withdrawableMinor: '5000000',
      ledgerMinor: '30000000',
      providerMinor: '30000000',
    }),
    {
      availableMinor: '30000000',
      collectLimits: hasCollectLimits(daily),
      limitNote: collectLimitNote(daily),
    },
  );
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '30000000' }),
    ...read,
  });
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '5000000' },
    { key: 'limit', label: 'On hold', minor: '25000000', note: 'Daily limit' },
  ]);
});

// G1 fix round 1 (controller's rulings, I1 and minors).

test('no time when the new-account limits would hold any of it: ₦120k arriving under a ₦50k cap (fix round 1, I1)', () => {
  const at = '2026-12-19T13:05:00.000Z';
  const s = summary({
    availableMinor: '0',
    onItsWayMinor: '12000000',
    arrivingReadyAt: at,
  });
  const capped = moneyBreakdown({
    summary: s,
    ready: BigInt(0),
    limitsApply: true,
    limitRoomMinor: BigInt(5000000),
    now: BEFORE,
  });
  assert.deepEqual(capped.parts, [
    { key: 'arriving', label: 'Arriving', minor: '12000000' },
  ]);
  assert.equal(capped.readyByLine, null);
  // Room for all of it, what is ready now included: the time is said.
  const room = moneyBreakdown({
    summary: summary({
      availableMinor: '1000000',
      onItsWayMinor: '12000000',
      arrivingReadyAt: at,
    }),
    ready: BigInt(1000000),
    limitsApply: true,
    limitRoomMinor: BigInt(13000000),
    now: BEFORE,
  });
  assert.equal(room.readyByLine, 'Ready to withdraw by 19 Dec, 14:05');
  // One naira over the room with what is ready: no time.
  const over = moneyBreakdown({
    summary: summary({
      availableMinor: '1000001',
      onItsWayMinor: '12000000',
      arrivingReadyAt: at,
    }),
    ready: BigInt(1000001),
    limitsApply: true,
    limitRoomMinor: BigInt(13000000),
    now: BEFORE,
  });
  assert.equal(over.readyByLine, null);
  // Limits apply but the room isn't known (no quote): nothing is promised.
  const unknown = moneyBreakdown({
    summary: s,
    ready: BigInt(0),
    limitsApply: true,
    now: BEFORE,
  });
  assert.equal(unknown.readyByLine, null);
  // From the quote: its room rides along with the limits.
  const read = fromQuote(
    quote({
      withdrawableMinor: '0',
      ledgerMinor: '0',
      providerMinor: '0',
      limitRoomMinor: '5000000',
    }),
    { availableMinor: '0', collectLimits: true },
  );
  assert.equal(read.limitsApply, true);
  assert.equal(read.limitRoomMinor, BigInt(5000000));
  assert.equal(limitRoomFromQuote(quote({ limitRoomMinor: null })), null);
  assert.equal(limitRoomFromQuote(null), null);
  assert.equal(
    moneyBreakdown({ summary: s, ...read, now: BEFORE }).readyByLine,
    null,
  );
});

test('once the time has passed it is no longer said: plain Arriving (fix round 1)', () => {
  const at = '2026-12-19T13:05:00.000Z';
  const view = moneyBreakdown({
    summary: summary({ onItsWayMinor: '950000', arrivingReadyAt: at }),
    ready: BigInt(0),
    now: new Date(at),
  });
  assert.equal(view.parts[0].label, 'Arriving');
  assert.equal(view.readyByLine, null);
});
