import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDollarExchangePostings,
  buildDollarPaymentPosting,
  buildDollarRefundPosting,
  buildDollarTipPosting,
  buildDollarTipRefundPosting,
  dollarAmounts,
  dollarCardFee,
  dollarDisputeHold,
  dollarRefund,
  dollarTipValue,
  isBalanced,
  rateAfterCushion,
} from '../dist/index.js';

// Tips from abroad (docs/superpowers/specs/2026-12-28-tips-from-abroad-design.md). Cents and kobo,
// never added to each other.

const COST = { rateBps: 650n, fixedMinor: 43n };

test('a dollar tip is worth whole naira, rounded down', () => {
  // The spec's example: $10 at ₦1,485.00 is ₦14,850.
  assert.equal(dollarTipValue(1000n, 148_500n), 1_485_000n);
  // $5.55 at ₦1,485.37 is ₦8,243.8035: the kobo go.
  assert.equal(dollarTipValue(555n, 148_537n), 824_300n);
  assert.equal(dollarTipValue(1n, 148_500n), 1_400n);
  assert.throws(() => dollarTipValue(0n, 148_500n), RangeError);
  assert.throws(() => dollarTipValue(1000n, 0n), RangeError);
});

test('the cushion comes off the rate, rounded down', () => {
  assert.equal(rateAfterCushion(148_500n, 0n), 148_500n);
  assert.equal(rateAfterCushion(148_537n, 150n), 146_308n);
  assert.throws(() => rateAfterCushion(148_500n, 501n), RangeError);
  assert.throws(() => rateAfterCushion(148_500n, -1n), RangeError);
});

test('the card fee is the approved screens’', () => {
  assert.equal(dollarCardFee(1000n, COST), 116n);
  assert.equal(dollarCardFee(123_450n, COST), 8629n);
});

test('the card fee is the smallest that leaves the whole tip, at any tip and cost', () => {
  const cost = (x, c) => (x * c.rateBps + 9999n) / 10000n + c.fixedMinor;
  for (const c of [
    COST,
    { rateBps: 0n, fixedMinor: 0n },
    { rateBps: 0n, fixedMinor: 43n },
    { rateBps: 2999n, fixedMinor: 1n },
  ])
    for (let tip = 1n; tip < 20_000n; tip += 37n) {
      const fee = dollarCardFee(tip, c);
      assert.ok(tip + fee - cost(tip + fee, c) >= tip, `${tip}`);
      if (fee > 0n)
        assert.ok(tip + fee - 1n - cost(tip + fee - 1n, c) < tip, `${tip}`);
    }
  assert.throws(
    () => dollarCardFee(1000n, { rateBps: 10_000n, fixedMinor: 0n }),
    RangeError,
  );
});

test('the suggested amounts are the smallest, twice it and five times it', () => {
  assert.deepEqual(dollarAmounts(500n), [500n, 1000n, 2500n]);
});

test('a refund is the tip less TipMe’s fee, in dollars, rounded down', () => {
  assert.equal(
    dollarRefund({ tipMinor: 1000n, netMinor: 95n, nairaTipMinor: 100n }),
    950n,
  );
  assert.equal(
    dollarRefund({
      tipMinor: 333n,
      netMinor: 469_800n,
      nairaTipMinor: 494_500n,
    }),
    316n,
  );
  assert.throws(
    () => dollarRefund({ tipMinor: 1000n, netMinor: 2n, nairaTipMinor: 1n }),
    RangeError,
  );
});

test('a dispute holds the creator’s part of what is disputed, rounded up, never above their share', () => {
  const tip = { netMinor: 1_410_750n, totalMinor: 1116n };
  assert.equal(dollarDisputeHold({ ...tip, disputedMinor: 1116n }), 1_410_750n);
  assert.equal(dollarDisputeHold({ ...tip, disputedMinor: 1n }), 1265n);
  // The bank can dispute more than the charge (its own fees); the creator never loses more.
  assert.equal(dollarDisputeHold({ ...tip, disputedMinor: 9999n }), 1_410_750n);
});

const sum = (lines, account, side) =>
  lines
    .filter((l) => l.account === account && l.side === side)
    .reduce((n, l) => n + l.amountMinor, 0n);

test('the dollar side of a paid tip: the tip is owed to the exchange', () => {
  const lines = buildDollarPaymentPosting({
    tipMinor: 1000n,
    cardFeeMinor: 116n,
    actualFeeMinor: 96n,
  });
  assert.ok(isBalanced(lines));
  assert.equal(sum(lines, 'platform_clearing', 'debit'), 1020n);
  assert.equal(sum(lines, 'provider_fee_expense', 'debit'), 96n);
  assert.equal(sum(lines, 'provider_fee_recovered', 'credit'), 116n);
  assert.equal(sum(lines, 'currency_exchange', 'credit'), 1000n);
  assert.throws(
    () =>
      buildDollarPaymentPosting({
        tipMinor: 1000n,
        cardFeeMinor: 116n,
        actualFeeMinor: 1117n,
      }),
    RangeError,
  );
});

test('the naira side: the creator is owed their net, waiting for the exchange, and nothing is held yet', () => {
  const lines = buildDollarTipPosting({
    tipMinor: 1_485_000n,
    platformFeeMinor: 51_975n,
    quotedProviderFeeMinor: 22_275n,
    recipientNetMinor: 1_410_750n,
    profileId: 'p1',
  });
  assert.ok(isBalanced(lines));
  assert.equal(sum(lines, 'awaiting_exchange', 'debit'), 1_410_750n);
  assert.equal(sum(lines, 'currency_exchange', 'debit'), 74_250n);
  assert.equal(sum(lines, 'recipient_payable', 'credit'), 1_410_750n);
  assert.ok(!lines.some((l) => l.account === 'held_for_recipients'));
  // A tip with TipMe's fee waived has no fee lines and still balances.
  const free = buildDollarTipPosting({
    tipMinor: 1_485_000n,
    platformFeeMinor: 0n,
    quotedProviderFeeMinor: 0n,
    recipientNetMinor: 1_485_000n,
    profileId: 'p1',
  });
  assert.equal(free.length, 2);
  assert.ok(isBalanced(free));
  assert.throws(
    () =>
      buildDollarTipPosting({
        tipMinor: 1_485_000n,
        platformFeeMinor: 1n,
        quotedProviderFeeMinor: 0n,
        recipientNetMinor: 1_485_000n,
        profileId: 'p1',
      }),
    RangeError,
  );
});

test('an exchange releases each creator’s net, and only TipMe gains or loses', () => {
  const batch = {
    dollarsMinor: 2000n,
    promisedMinor: 2_970_000n,
    shares: [
      { profileId: 'p1', amountMinor: 1_410_750n },
      { profileId: 'p2', amountMinor: 1_410_750n },
    ],
  };
  for (const [nairaMinor, side, difference] of [
    [2_960_000n, 'debit', 10_000n],
    [3_000_000n, 'credit', 30_000n],
    [2_970_000n, 'debit', 0n],
    // A terrible rate: TipMe tops up from its own naira, and nobody else notices.
    [1_000_000n, 'debit', 1_970_000n],
  ]) {
    const { usd, ngn } = buildDollarExchangePostings({ ...batch, nairaMinor });
    assert.ok(isBalanced(usd));
    assert.ok(isBalanced(ngn));
    assert.equal(sum(usd, 'currency_exchange', 'debit'), 2000n);
    assert.equal(sum(usd, 'platform_clearing', 'credit'), 2000n);
    assert.equal(sum(ngn, 'held_for_recipients', 'debit'), 2_821_500n);
    assert.equal(sum(ngn, 'awaiting_exchange', 'credit'), 2_821_500n);
    assert.equal(sum(ngn, 'exchange_difference', side), difference);
    assert.equal(
      sum(ngn, 'platform_clearing', 'debit') -
        sum(ngn, 'platform_clearing', 'credit'),
      nairaMinor - 2_821_500n,
    );
    // Held never grows by more than the naira that arrived plus TipMe's own.
  }
  assert.throws(
    () =>
      buildDollarExchangePostings({
        ...batch,
        promisedMinor: 2_821_499n,
        nairaMinor: 1n,
      }),
    RangeError,
  );
});

test('a refund in dollars, and the creator’s side before and after the exchange', () => {
  const usd = buildDollarRefundPosting({
    refundedMinor: 950n,
    refundFeeMinor: 5n,
  });
  assert.ok(isBalanced(usd));
  assert.equal(sum(usd, 'platform_clearing', 'credit'), 955n);
  assert.equal(sum(usd, 'currency_exchange', 'debit'), 950n);
  const before = buildDollarTipRefundPosting({
    netMinor: 1_410_750n,
    profileId: 'p1',
    exchanged: false,
  });
  assert.ok(isBalanced(before));
  assert.equal(sum(before, 'recipient_payable', 'debit'), 1_410_750n);
  assert.equal(sum(before, 'awaiting_exchange', 'credit'), 1_410_750n);
  assert.equal(before.length, 2);
  const after = buildDollarTipRefundPosting({
    netMinor: 1_410_750n,
    profileId: 'p1',
    exchanged: true,
  });
  assert.ok(isBalanced(after));
  assert.equal(sum(after, 'held_for_recipients', 'credit'), 1_410_750n);
  assert.equal(sum(after, 'platform_clearing', 'debit'), 1_410_750n);
  assert.equal(sum(after, 'currency_exchange', 'credit'), 1_410_750n);
});
