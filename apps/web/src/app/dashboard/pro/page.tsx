import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PosterPro } from '@/components/dashboard-poster/pro/poster-pro';
import { RedesignPro } from '@/components/dashboard-redesign/pro';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'Pro' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Pro: the redesigned Pro page while the dashboard_redesign switch is on; else the poster Pro while the dashboard_poster switch is on (SCREENS §14). The dashboard has no
 * Pro page of its own today (nothing links here with the switch off): Pro is sold on /pro and
 * managed in Settings, so with the switch off this path goes to /pro, and no page's DOM changes.
 * The switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignPro />;
  if (!(await getDashboardPosterOn())) redirect('/pro');
  return <PosterPro />;
}

export default drawnPage(Page);
