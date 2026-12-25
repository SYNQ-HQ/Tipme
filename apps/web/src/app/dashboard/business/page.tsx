import type { Metadata } from 'next';
import { PosterBusiness } from '@/components/dashboard-poster/business/poster-business';
import { RedesignBusiness } from '@/components/dashboard-redesign/business';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { BusinessView } from './business-view';

export const metadata: Metadata = { title: 'Business' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Business: the redesigned one while the dashboard_redesign switch is on, else the poster business
 * home while dashboard_poster is on, else the first page. All call useBusinessPage(), so the reads
 * are the same. The switches are read on the server for each request; a failed read is off.
 */
async function BusinessPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterBusiness /> : <BusinessView />;
  if (!redesign) return today;
  return (
    <RedesignOr today={today}>
      <RedesignBusiness />
    </RedesignOr>
  );
}

export default drawnPage(BusinessPage);
