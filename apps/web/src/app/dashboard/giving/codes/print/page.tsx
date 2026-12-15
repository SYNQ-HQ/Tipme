import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingCodes } from '@/components/dashboard-poster/giving/poster-giving-codes';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { GivingCodesPrintView } from './print-view';

export const metadata: Metadata = { title: GIVING_COPY.setup.codes.printTitle };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Print your codes: the poster page while the dashboard_poster switch is on, or for a person on the
 * preview list (the Giving board's G10 on the lilac scene), today's page otherwise. Both call
 * useGivingCodesPrint() and draw the same printed sheets (Sheet), so the reads, the choices and the
 * paper are the same. The switch is read on the server for each request; a failed read is off.
 */
export default async function GivingCodesPrintPage() {
  return (
    <Suspense>
      {(await getDashboardPosterOn()) ? (
        <PosterGivingCodes />
      ) : (
        <GivingCodesPrintView />
      )}
    </Suspense>
  );
}
