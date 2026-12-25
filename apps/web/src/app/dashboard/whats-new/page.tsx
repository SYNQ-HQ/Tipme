import type { Metadata } from 'next';
import { PosterNews } from '@/components/dashboard-poster/news/poster-news';
import { RedesignWhatsNew } from '@/components/dashboard-redesign/whats-new';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import WhatsNewPage from './whats-new-view';

export const metadata: Metadata = { title: 'What’s new' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * The redesign while the dashboard_redesign switch is on; else the poster What’s new while the
 * dashboard_poster switch is on, today's page otherwise.
 */
async function Page() {
  const today = (await getDashboardPosterOn()) ? (
    <PosterNews />
  ) : (
    <WhatsNewPage />
  );
  if (!(await getDashboardRedesignOn())) return today;
  return (
    <RedesignOr today={today}>
      <RedesignWhatsNew />
    </RedesignOr>
  );
}

export default drawnPage(Page);
