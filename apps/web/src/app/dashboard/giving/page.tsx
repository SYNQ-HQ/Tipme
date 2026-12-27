import type { Metadata } from 'next';
import { PosterGiving } from '@/components/dashboard-poster/giving/poster-giving';
import { RedesignGiving } from '@/components/dashboard-redesign/giving';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { GivingShell } from './giving-shell';

export const metadata: Metadata = { title: 'Giving' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Giving: the redesigned one while the dashboard_redesign switch is on, else the poster Giving home
 * while dashboard_poster is on, else the first page. All call useGivingPage(), so the reads are the
 * same. The switches are read on the server for each request; a failed read is off.
 */
async function GivingPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGiving /> : <GivingShell />;
  if (!redesign) return today;
  return (
    <RedesignOr today={today}>
      <RedesignGiving />
    </RedesignOr>
  );
}

export default drawnPage(GivingPage);
