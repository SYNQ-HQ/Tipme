import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingReceipt } from '@/components/dashboard-poster/giving/poster-giving-receipt';
import { RedesignGivingReceipt } from '@/components/dashboard-redesign/giving-receipt';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { GivingGiftReceiptView } from './receipt-view';

export const metadata: Metadata = {
  title: GIVING_COPY.dashboard.receiptPage.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * With the dashboard_redesign switch on, the redesigned Giving's receipt; else as before:
 * A gift's receipt: the poster Gift receipt while the dashboard_poster switch is on, or for a person
 * on the preview list (the Giving board's G7 on the base scene), today's page otherwise. Both call
 * useGivingOrganisation() and useGivingGiftReceipt(), so every read, number and word is the same.
 * The switch is read on the server for each request; a failed read is off.
 */
async function GivingGiftReceiptPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGivingReceipt /> : <GivingGiftReceiptView />;
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={today}>
          <RedesignGivingReceipt />
        </RedesignOr>
      ) : (
        today
      )}
    </Suspense>
  );
}

export default drawnPage(GivingGiftReceiptPage);
