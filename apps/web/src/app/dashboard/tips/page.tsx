import { PosterTips } from '@/components/dashboard-poster/tips/poster-tips';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import TipsPage from './tips-view';

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Tips: the poster Tips while the dashboard_poster switch is on (plan
 * 2026-12-13-dashboard-tips-fidelity), today's Tips otherwise. Both call useTips(), so the reads
 * are the same. The switch is read on the server for each request; a failed read is off.
 */
export default async function Page() {
  return (await getDashboardPosterOn()) ? <PosterTips /> : <TipsPage />;
}
