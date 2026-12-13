import type { Metadata } from 'next';
import { PosterNews } from '@/components/dashboard-poster/news/poster-news';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import WhatsNewPage from './whats-new-view';

export const metadata: Metadata = { title: 'What’s new' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/** The poster What's new while the dashboard_poster switch is on, today's page otherwise. */
export default async function Page() {
  return (await getDashboardPosterOn()) ? <PosterNews /> : <WhatsNewPage />;
}
