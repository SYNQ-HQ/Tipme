import type { Metadata } from 'next';
import { PosterTips } from '@/components/dashboard-poster/tips/poster-tips';
import { RedesignTips } from '@/components/dashboard-redesign/tips';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import TipsPage from './tips-view';

export const metadata: Metadata = { title: 'Tips' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Tips: the redesigned Tips while the dashboard_redesign switch is on; else the poster Tips while the dashboard_poster switch is on (plan
 * 2026-12-13-dashboard-tips-fidelity), today's Tips otherwise. Both call useTips(), so the reads
 * are the same. The switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignTips />;
  return (await getDashboardPosterOn()) ? <PosterTips /> : <TipsPage />;
}

export default drawnPage(Page);
