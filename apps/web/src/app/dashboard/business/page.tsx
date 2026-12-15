import type { Metadata } from 'next';
import { PosterBusiness } from '@/components/dashboard-poster/business/poster-business';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { BusinessView } from './business-view';

export const metadata: Metadata = { title: 'Business' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Business: the poster business home while the dashboard_poster switch is on (the reference's
 * #/business on ink), today's page otherwise. Both call useBusinessPage(), so the reads are the
 * same, and the poster draws today's sections for every change. The switch is read on the server
 * for each request; a failed read is off.
 */
export default async function BusinessPage() {
  return (await getDashboardPosterOn()) ? <PosterBusiness /> : <BusinessView />;
}
