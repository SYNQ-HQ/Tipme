import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingCodes } from '@/components/dashboard-poster/giving/poster-giving-codes';
import { RedesignGivingCodes } from '@/components/dashboard-redesign/giving-codes-print';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { GivingCodesPrintView } from './print-view';

export const metadata: Metadata = { title: GIVING_COPY.setup.codes.printTitle };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Print your codes: the redesigned page while the dashboard_redesign switch is on, else the poster's
 * while dashboard_poster is on, or for a person on the preview list (the Giving board's G10 on the
 * lilac scene), else the first one. All call useGivingCodesPrint(), so the reads and the choice of
 * codes are the same. Each switch is read on the server for each request; a failed read is off.
 */
async function GivingCodesPrintPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGivingCodes /> : <GivingCodesPrintView />;
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={today}>
          <RedesignGivingCodes />
        </RedesignOr>
      ) : (
        today
      )}
    </Suspense>
  );
}

export default drawnPage(GivingCodesPrintPage);
