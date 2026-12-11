import type { LedgerLine } from './ledger.js';

/**
 * Giving phase 2, slice 2 (§5.1): a gift charged on the organisation's own partner account. The
 * giver pays the amount A; the partner keeps its actual fee P and holds the rest, A - P, across the
 * organisation's balance and TipMe's fee. TipMe earns its fee F (taken from the gift, so the
 * organisation is owed O = A - F). The partner's money is TipMe's `provider_clearing` asset: it is
 * the organisation's balance on its own account, which only TipMe's withdrawals spend.
 */
export function buildGiftDirectPosting(input: {
  amountMinor: bigint;
  feeMinor: bigint;
  organisationMinor: bigint;
  actualProviderFeeMinor: bigint;
  organisationId: string;
}): LedgerLine[] {
  const {
    amountMinor,
    feeMinor,
    organisationMinor,
    actualProviderFeeMinor,
    organisationId,
  } = input;
  if (amountMinor <= 0n) throw new RangeError('a gift must be positive');
  if (feeMinor < 0n || organisationMinor < 0n)
    throw new RangeError('a gift part cannot be negative');
  if (feeMinor + organisationMinor !== amountMinor)
    throw new RangeError(
      'fee and organisation share do not add up to the gift',
    );
  if (actualProviderFeeMinor < 0n || actualProviderFeeMinor > amountMinor)
    throw new RangeError('provider fee out of range');
  if (!organisationId)
    throw new RangeError('an organisation payable needs its organisation');
  const lines: LedgerLine[] = [
    {
      account: 'provider_clearing',
      side: 'debit',
      amountMinor: amountMinor - actualProviderFeeMinor,
    },
    {
      account: 'provider_fee_expense',
      side: 'debit',
      amountMinor: actualProviderFeeMinor,
    },
    // TODO(O5): VAT on TipMe's fee would apply to the fee line here (§2).
    { account: 'platform_fee_revenue', side: 'credit', amountMinor: feeMinor },
    {
      account: 'organisation_payable',
      side: 'credit',
      amountMinor: organisationMinor,
      organisationId,
    },
  ];
  return lines.filter((entry) => entry.amountMinor > 0n);
}
