import { PosterTips } from '@/components/dashboard-poster/tips/poster-tips';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import TipDetailPage from './tip-view';

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * One tip: with the dashboard_poster switch on, the Tips feed with this tip's sheet open (plan
 * 2026-12-13-dashboard-tips-fidelity); today's tip page otherwise.
 */
export default async function Page({
  params,
}: {
  params: Promise<{ tipId: string }>;
}) {
  const { tipId } = await params;
  return (await getDashboardPosterOn()) ? (
    <PosterTips openTipId={tipId} />
  ) : (
    <TipDetailPage />
  );
}
