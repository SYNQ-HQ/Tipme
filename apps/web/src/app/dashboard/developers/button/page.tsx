import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ButtonLinksScreen } from '@/components/dashboard-poster/developers/button-links';
import { DevButton } from '@/components/dashboard-redesign/dev-button';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import {
  getDashboardRedesignOn,
  getPublicRedesignOn,
} from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'Button & links · Developers' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Button & links (public API step 7, board B1). Drawn only in the poster dashboard, as every
 * Developers screen: with dashboard_poster off for this request it is not found. Whether
 * Developers is open at all is the overview's answer, read by the screen (D1.5 "Soon." when not).
 */
async function Page() {
  const redesign = await getDashboardRedesignOn();
  if (!redesign && !(await getDashboardPosterOn())) notFound();
  // The card in the preview is the one websites show: the public pages' own switch.
  const fresh = await getPublicRedesignOn();
  return (
    <Suspense>
      {redesign ? (
        <DevButton freshCard={fresh} />
      ) : (
        <ButtonLinksScreen freshCard={fresh} />
      )}
    </Suspense>
  );
}

export default drawnPage(Page);
