import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { PosterGivingSettlement } from '@/components/dashboard-poster/giving/poster-giving-settlement';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { GivingSettlementView } from './settlement-view';

export const metadata: Metadata = {
  title: GIVING_SETTLEMENT_COPY.settlement.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Settlement: the poster Settlement while the dashboard_poster switch is on, or for a person on the
 * preview list (the Giving board's G6 on the purple scene, its withdraw a sheet), today's page
 * otherwise. Both call useGivingOrganisation() and the shared settlement hooks, so every read, role
 * check, money rule and withdrawal step is the same. The switch is read on the server for each
 * request; a failed read is off.
 */
export default async function GivingSettlementPage() {
  return (
    <Suspense>
      {(await getDashboardPosterOn()) ? (
        <PosterGivingSettlement />
      ) : (
        <GivingSettlementView />
      )}
    </Suspense>
  );
}
