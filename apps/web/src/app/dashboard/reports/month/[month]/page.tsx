import type { Metadata } from 'next';
import { PosterMonth } from '@/components/dashboard-poster/reports/poster-month';
import { RedesignMonth } from '@/components/dashboard-redesign/month';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import MonthlyRecapPage from './recap-view';

export const metadata: Metadata = { title: 'Your month' };

export const instant = false;

/**
 * A monthly recap: the redesigned one while the dashboard_redesign switch is on; else the poster recap while the dashboard_poster switch is on (the reference's
 * #/month), today's recap otherwise. Both call useMonthRecap(), so the read and the card are the
 * same. The switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignMonth />;
  return (await getDashboardPosterOn()) ? (
    <PosterMonth />
  ) : (
    <MonthlyRecapPage />
  );
}

export default drawnPage(Page);
