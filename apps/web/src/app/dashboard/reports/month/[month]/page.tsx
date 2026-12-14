import { PosterMonth } from '@/components/dashboard-poster/reports/poster-month';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import MonthlyRecapPage from './recap-view';

export const instant = false;

/**
 * A monthly recap: the poster recap while the dashboard_poster switch is on (the reference's
 * #/month), today's recap otherwise. Both call useMonthRecap(), so the read and the card are the
 * same. The switch is read on the server for each request; a failed read is off.
 */
export default async function Page() {
  return (await getDashboardPosterOn()) ? (
    <PosterMonth />
  ) : (
    <MonthlyRecapPage />
  );
}
