import type { Metadata } from 'next';
import { PosterTips } from '@/components/dashboard-poster/tips/poster-tips';
import { RedesignTips } from '@/components/dashboard-redesign/tips';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import TipDetailPage from './tip-view';

export const metadata: Metadata = { title: 'One tip' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * One tip: with the dashboard_redesign switch on, the redesigned Tips with this tip's sheet open; else
 * with the dashboard_poster switch on, the Tips feed with this tip's sheet open (plan
 * 2026-12-13-dashboard-tips-fidelity); today's tip page otherwise.
 */
async function Page({ params }: { params: Promise<{ tipId: string }> }) {
  const { tipId } = await params;
  if (await getDashboardRedesignOn()) return <RedesignTips openTipId={tipId} />;
  return (await getDashboardPosterOn()) ? (
    <PosterTips openTipId={tipId} />
  ) : (
    <TipDetailPage />
  );
}

export default drawnPage(Page);
