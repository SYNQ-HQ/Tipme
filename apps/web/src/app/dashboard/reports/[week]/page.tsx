import type { Metadata } from 'next';
import { PosterWeek } from '@/components/dashboard-poster/reports/poster-week';
import { RedesignWeek } from '@/components/dashboard-redesign/week';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import WeeklyReportPage from './report-view';

export const metadata: Metadata = { title: 'Your week' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * A weekly report: the redesigned one while the dashboard_redesign switch is on; else the poster report while the dashboard_poster switch is on (the reference's
 * #/week), today's report otherwise. Both call useWeekReport(), so the reads are the same. The
 * switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignWeek />;
  return (await getDashboardPosterOn()) ? <PosterWeek /> : <WeeklyReportPage />;
}

export default drawnPage(Page);
