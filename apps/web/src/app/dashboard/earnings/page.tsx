import type { Metadata } from 'next';
import { PosterEarnings } from '@/components/dashboard-poster/earnings/poster-earnings';
import { RedesignEarnings } from '@/components/dashboard-redesign/earnings';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import EarningsPage from './earnings-view';

export const metadata: Metadata = { title: 'Earnings' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Earnings: the redesigned Earnings while the dashboard_redesign switch is on; else the poster
 * Earnings while the dashboard_poster switch is on, today's Earnings otherwise. All call the hooks in use-earnings.ts, so the reads are the same. The switch is read
 * on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignEarnings />;
  return (await getDashboardPosterOn()) ? <PosterEarnings /> : <EarningsPage />;
}

export default drawnPage(Page);
