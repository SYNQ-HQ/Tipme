import { useContext } from 'react';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { RecipientContext } from '@/components/account/recipient-context';
import { quickAnswers, smallestTipMinor } from '@/lib/poster-help';
import { usePlanFees } from '@/lib/use-plan-fees';

/** What live data can answer now. A login with no page has the smallest tip any page has. */
export function useQuickAnswers() {
  const profile = useContext(RecipientContext)?.profile;
  const fees = usePlanFees();
  const read = fees.state === 'read' ? fees.fees : null;
  return quickAnswers({
    keepFree: read && 100 - read.freePercent,
    keepPro: read && 100 - read.proPercent,
    minTipMinor: smallestTipMinor(
      profile?.tipAmounts,
      CURRENT_FEE_POLICY.minTipMinor,
    ),
  });
}
