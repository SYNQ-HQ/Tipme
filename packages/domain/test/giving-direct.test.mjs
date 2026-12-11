import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGiftDirectPosting, isBalanced } from '../dist/index.js';

// Giving phase 2, slice 2 (§5.1): a direct gift's posting. The partner holds A - P across the
// organisation's balance and TipMe's fee; TipMe earns F; the organisation is owed O = A - F.
const ORG = '3c1f6c52-6e2e-4d6b-9a77-1f0c2a6a9b10';
const base = {
  amountMinor: 1_000_000n,
  feeMinor: 30_000n,
  organisationMinor: 970_000n,
  actualProviderFeeMinor: 15_000n,
  organisationId: ORG,
};

test('a direct gift of ₦10,000 on Free books clearing, fee expense, revenue and the payable', () => {
  const lines = buildGiftDirectPosting(base);
  assert.deepEqual(lines, [
    { account: 'provider_clearing', side: 'debit', amountMinor: 985_000n },
    { account: 'provider_fee_expense', side: 'debit', amountMinor: 15_000n },
    { account: 'platform_fee_revenue', side: 'credit', amountMinor: 30_000n },
    {
      account: 'organisation_payable',
      side: 'credit',
      amountMinor: 970_000n,
      organisationId: ORG,
    },
  ]);
  assert.equal(isBalanced(lines), true);
});

test('a waived gift has no revenue line', () => {
  const lines = buildGiftDirectPosting({
    ...base,
    feeMinor: 0n,
    organisationMinor: 1_000_000n,
  });
  assert.equal(
    lines.some((l) => l.account === 'platform_fee_revenue'),
    false,
  );
  assert.equal(isBalanced(lines), true);
});

test('a zero partner fee drops its line', () => {
  const lines = buildGiftDirectPosting({ ...base, actualProviderFeeMinor: 0n });
  assert.equal(
    lines.some((l) => l.account === 'provider_fee_expense'),
    false,
  );
  assert.equal(isBalanced(lines), true);
});

test('parts that do not add up, or are out of range, are refused', () => {
  assert.throws(
    () => buildGiftDirectPosting({ ...base, organisationMinor: 969_999n }),
    RangeError,
  );
  assert.throws(
    () =>
      buildGiftDirectPosting({
        ...base,
        amountMinor: 0n,
        feeMinor: 0n,
        organisationMinor: 0n,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      buildGiftDirectPosting({
        ...base,
        feeMinor: -1n,
        organisationMinor: 1_000_001n,
      }),
    RangeError,
  );
  assert.throws(
    () => buildGiftDirectPosting({ ...base, actualProviderFeeMinor: -1n }),
    RangeError,
  );
  assert.throws(
    () =>
      buildGiftDirectPosting({ ...base, actualProviderFeeMinor: 1_000_001n }),
    RangeError,
  );
  assert.throws(
    () => buildGiftDirectPosting({ ...base, organisationId: '' }),
    RangeError,
  );
});
