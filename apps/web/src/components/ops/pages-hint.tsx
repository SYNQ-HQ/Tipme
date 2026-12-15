'use client';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { usePlanFees } from '@/lib/use-plan-fees';
import { naira } from '@/lib/money';
import { WITHDRAWAL_FEE_COPY } from '@/lib/fee-share';

/** The smallest tip (and withdrawal), from the fee policy, as ₦2,000. */
export const MINIMUM_TIP_TEXT = naira(
  CURRENT_FEE_POLICY.minTipMinor.toString(),
);

/**
 * What Pro lets a recipient do, the live fee per plan and the withdrawal fee: today's Pages words
 * (lifted out of app/ops/pages/page.tsx, shared with the poster).
 */
export function PagesHint({ className = 'tm-hint' }: { className?: string }) {
  const planFeeRead = usePlanFees();
  const copy = paymentModeCopy(usePaymentMode());
  return (
    <p className={className}>
      Pro lets a recipient choose their own tip amounts and minimum (never below{' '}
      <span className="money">{MINIMUM_TIP_TEXT}</span>) and change their
      username.{' '}
      {/* Only the fees actually read (UI-01); staff see where they're set either way. */}
      {planFeeRead.state === 'read'
        ? `TipMe keeps ${planFeeRead.fees.proPercent}% of each tip on Pro and ${planFeeRead.fees.freePercent}% on Free, payment processing included (set in Fees).`
        : planFeeRead.state === 'failed'
          ? 'The fees per plan couldn’t be read; they’re set in Fees.'
          : 'TipMe’s fee per plan is set in Fees.'}{' '}
      {WITHDRAWAL_FEE_COPY} {copy.opsBilling}
    </p>
  );
}
