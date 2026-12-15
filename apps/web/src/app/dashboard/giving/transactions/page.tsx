import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingTransactions } from '@/components/dashboard-poster/giving/poster-giving-transactions';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { GivingTransactionsView } from './transactions-view';

export const metadata: Metadata = {
  title: GIVING_COPY.dashboard.transactions.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Transactions: the poster Transactions while the dashboard_poster switch is on, or for a person on
 * the preview list (the Giving board's G3 on the base scene), today's page otherwise. Both call
 * useGivingOrganisation() and useGivingTransactions(), so every read, filter, page and download is
 * the same. The switch is read on the server for each request; a failed read is off.
 */
export default async function GivingTransactionsPage() {
  return (
    <Suspense>
      {(await getDashboardPosterOn()) ? (
        <PosterGivingTransactions />
      ) : (
        <GivingTransactionsView />
      )}
    </Suspense>
  );
}
