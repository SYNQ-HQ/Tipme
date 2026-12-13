import { PosterEarnings } from '@/components/dashboard-poster/earnings/poster-earnings';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import EarningsPage from './earnings-view';

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Earnings: the poster Earnings while the dashboard_poster switch is on, today's Earnings
 * otherwise. Both call the hooks in use-earnings.ts, so the reads are the same. The switch is read
 * on the server for each request; a failed read is off.
 */
export default async function Page() {
  return (await getDashboardPosterOn()) ? <PosterEarnings /> : <EarningsPage />;
}
