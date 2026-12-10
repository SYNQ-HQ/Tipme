import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGiftCollectPosting, isBalanced } from '../dist/index.js';

// Giving phase 2, slice 1 (plan Task 5, C3): a You collect gift on TipMe's own account. The
// organisation pays the fee all-in out of the gift; the giver pays exactly the amount.

const ORG = 'org-grace-assembly';
const posting = (overrides = {}) =>
  buildGiftCollectPosting({
    amountMinor: 600_000n,
    feeMinor: 18_000n,
    organisationMinor: 582_000n,
    actualProviderFeeMinor: 9_000n,
    organisationId: ORG,
    ...overrides,
  });
const find = (lines, account, side) =>
  lines.filter((l) => l.account === account && l.side === side);

test('a Free ₦6,000 collect gift with a ₦90 partner fee', () => {
  const lines = posting();
  assert.deepEqual(lines, [
    {
      account: 'held_for_recipients',
      side: 'debit',
      amountMinor: 582_000n,
      organisationId: ORG,
    },
    { account: 'platform_clearing', side: 'debit', amountMinor: 9_000n },
    { account: 'provider_fee_expense', side: 'debit', amountMinor: 9_000n },
    { account: 'platform_fee_revenue', side: 'credit', amountMinor: 18_000n },
    {
      account: 'organisation_payable',
      side: 'credit',
      amountMinor: 582_000n,
      organisationId: ORG,
    },
  ]);
  assert.ok(isBalanced(lines));
});

test("a fee above TipMe's share credits platform_clearing", () => {
  const lines = posting({ actualProviderFeeMinor: 20_000n });
  assert.deepEqual(find(lines, 'platform_clearing', 'credit'), [
    { account: 'platform_clearing', side: 'credit', amountMinor: 2_000n },
  ]);
  assert.deepEqual(find(lines, 'platform_clearing', 'debit'), []);
  assert.ok(isBalanced(lines));
});

test('a fee exactly at the partner cost leaves no platform_clearing line', () => {
  const lines = posting({ actualProviderFeeMinor: 18_000n });
  assert.equal(
    lines.some((l) => l.account === 'platform_clearing'),
    false,
  );
  assert.ok(isBalanced(lines));
});

test('a waived gift: TipMe pays the partner fee and books no revenue', () => {
  const lines = posting({
    amountMinor: 500_000n,
    feeMinor: 0n,
    organisationMinor: 500_000n,
    actualProviderFeeMinor: 7_500n,
  });
  assert.equal(
    lines.some((l) => l.account === 'platform_fee_revenue'),
    false,
  );
  assert.deepEqual(find(lines, 'platform_clearing', 'credit'), [
    { account: 'platform_clearing', side: 'credit', amountMinor: 7_500n },
  ]);
  assert.deepEqual(find(lines, 'held_for_recipients', 'debit'), [
    {
      account: 'held_for_recipients',
      side: 'debit',
      amountMinor: 500_000n,
      organisationId: ORG,
    },
  ]);
  assert.ok(isBalanced(lines));
});

test('a bank-transfer gift with no partner fee books no expense line', () => {
  const lines = posting({ actualProviderFeeMinor: 0n });
  assert.equal(
    lines.some((l) => l.account === 'provider_fee_expense'),
    false,
  );
  assert.deepEqual(find(lines, 'platform_clearing', 'debit'), [
    { account: 'platform_clearing', side: 'debit', amountMinor: 18_000n },
  ]);
  assert.ok(isBalanced(lines));
});

test('every gift posting balances and keeps the organisation on its two lines', () => {
  for (const amount of [10_000n, 600_000n, 1_200_000n, 50_000_000n]) {
    for (const bps of [0n, 250n, 300n, 1000n]) {
      const fee = (amount * bps + 5_000n) / 10_000n;
      for (const actual of [0n, fee / 2n, fee, fee + 50n, amount]) {
        const lines = posting({
          amountMinor: amount,
          feeMinor: fee,
          organisationMinor: amount - fee,
          actualProviderFeeMinor: actual,
        });
        assert.ok(isBalanced(lines), `unbalanced ${amount} @ ${bps}`);
        assert.ok(lines.every((l) => l.amountMinor > 0n));
        for (const l of lines)
          assert.equal(
            l.organisationId !== undefined,
            l.account === 'held_for_recipients' ||
              l.account === 'organisation_payable',
          );
        assert.ok(lines.every((l) => !('profileId' in l || 'businessId' in l)));
      }
    }
  }
});

test('it refuses a price that does not add up, a negative part or an actual fee out of range', () => {
  assert.throws(() => posting({ organisationMinor: 581_999n }), RangeError);
  assert.throws(
    () =>
      posting({
        feeMinor: -1n,
        organisationMinor: 600_001n,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      posting({
        amountMinor: -600_000n,
        feeMinor: 0n,
        organisationMinor: -600_000n,
      }),
    RangeError,
  );
  assert.throws(
    () => posting({ actualProviderFeeMinor: 600_001n }),
    RangeError,
  );
  assert.throws(() => posting({ actualProviderFeeMinor: -1n }), RangeError);
  assert.throws(() => posting({ organisationId: '' }), RangeError);
});
