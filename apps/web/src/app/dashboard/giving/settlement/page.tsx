import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { GivingSettlementView } from './settlement-view';

export const metadata: Metadata = {
  title: GIVING_SETTLEMENT_COPY.settlement.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

export default function GivingSettlementPage() {
  return (
    <Suspense>
      <GivingSettlementView />
    </Suspense>
  );
}
