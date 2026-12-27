import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingGift } from '@/components/dashboard-poster/giving/poster-giving-gift';
import { RedesignGivingAddress } from '@/components/dashboard-redesign/giving-addresses';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { GivingGiftView } from './gift-view';

export const metadata: Metadata = { title: GIVING_COPY.dashboard.gift.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * With the dashboard_redesign switch on, the redesigned Giving with this open; else as before:
 * A gift: the poster Gift detail while the dashboard_poster switch is on, or for a person on the
 * preview list (the Giving board's G4 on the base scene), today's page otherwise. Both call
 * useGivingOrganisation() and useGivingGift(), so every read, role rule, number and link is the
 * same. The switch is read on the server for each request; a failed read is off.
 */
async function GivingGiftPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGivingGift /> : <GivingGiftView />;
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={today}>
          <RedesignGivingAddress part="gifts" />
        </RedesignOr>
      ) : (
        today
      )}
    </Suspense>
  );
}

export default drawnPage(GivingGiftPage);
