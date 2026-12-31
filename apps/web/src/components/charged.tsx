import type { DollarCharge, TipStatusView } from '@tipme/contracts';
import { aDollars } from '@/lib/dollars';
import { Money } from './money';

// What a supporter chose and what their card is charged. A tip from abroad (ADR-0018) is said in
// dollars and never in naira; any other tip in naira, as it always was.

/** The tip itself. */
export function TipAmount({
  tip: { charge, amountMinor },
}: {
  tip: { charge?: DollarCharge; amountMinor: string };
}) {
  return charge ? (
    <Money minor={charge.tipMinor} currency="USD" />
  ) : (
    <Money minor={amountMinor} />
  );
}

/** What is paid in all. */
export function PaidTotal({
  tip: { charge, totalMinor },
}: {
  tip: { charge?: DollarCharge; totalMinor: string };
}) {
  return charge ? (
    <Money minor={charge.totalMinor} currency="USD" />
  ) : (
    <Money minor={totalMinor} />
  );
}

/** Why the card is charged more than the tip: said once, before paying (owner, 28 Dec 2026). */
export function CardFeeLine({
  charge,
  className,
}: {
  charge: DollarCharge;
  className?: string;
}) {
  return (
    <p className={className}>
      Your <Money minor={charge.tipMinor} currency="USD" /> tip, plus{' '}
      {aDollars(charge.cardFeeMinor)}{' '}
      <Money minor={charge.cardFeeMinor} currency="USD" /> card fee
    </p>
  );
}

/** What the bank statement says of a card charged in dollars. */
export const STATEMENT_WORDS = 'Your bank statement will say TipMe.';

/** What went back to the supporter and what was kept, in the currency they paid; null if nothing did. */
export function refundOf({
  charge,
  refund,
}: Pick<TipStatusView, 'charge' | 'refund'>) {
  if (!charge)
    return refund
      ? {
          amount: <Money minor={Number(refund.refundedMinor)} />,
          kept: 'TipMe’s fee is kept',
        }
      : null;
  return charge.refundedMinor === undefined
    ? null
    : {
        amount: <Money minor={charge.refundedMinor} currency="USD" />,
        kept: 'TipMe’s fee and the card fee are kept',
      };
}
