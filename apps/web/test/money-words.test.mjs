import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MONEY_WORDS } from '@tipme/contracts/copy';
import {
  moneyBreakdown,
  moneyTotalMinor,
  readyFromQuote,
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
      }),
    ),
    '123450',
  );
  assert.equal(moneyTotalMinor(summary()), '0');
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

test('before the quote answers, the balance is shown as ready and no line is said', () => {
  const view = moneyBreakdown({
    summary: summary({ availableMinor: '5000' }),
    ready: null,
  });
  assert.equal(view.readyLine, null);
  assert.deepEqual(view.parts, [
    { key: 'ready', label: 'Ready to withdraw', minor: '5000' },
  ]);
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

test('ready comes from the quote’s rule; unknown while it loads, fails or must be checked again', () => {
  assert.deepEqual(fromQuote(quote()), {
    ready: BigInt(180000),
    stillArrivingMinor: BigInt(0),
  });
  assert.deepEqual(fromQuote(null), { ready: null });
  assert.deepEqual(fromQuote({ state: 'provider_unavailable' }), {
    ready: null,
  });
  assert.deepEqual(fromQuote(quote(), { needsCheck: true }), { ready: null });
});

test('a quote that refuses leaves nothing ready; a ready quote allowing less says the rest is arriving', () => {
  assert.deepEqual(fromQuote({ state: 'paused', reason: 'reversal' }), {
    ready: BigInt(0),
  });
  assert.deepEqual(fromQuote({ state: 'no_destination' }), {
    ready: BigInt(0),
  });
  assert.deepEqual(fromQuote(quote({ withdrawableMinor: '80000' })), {
    ready: BigInt(80000),
    stillArrivingMinor: BigInt(100000),
  });
});

test('a ready quote that flags part of the balance leaves that part on hold, not arriving', () => {
  for (const flag of ['partial', 'bankDetailsNeeded', 'heldElsewhere'])
    assert.deepEqual(
      fromQuote(quote({ withdrawableMinor: '80000', [flag]: true })),
      { ready: BigInt(80000), stillArrivingMinor: BigInt(0) },
      flag,
    );
});
