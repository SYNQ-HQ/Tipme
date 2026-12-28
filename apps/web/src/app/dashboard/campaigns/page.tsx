import type { Metadata } from 'next';
import { PosterCampaigns } from '@/components/dashboard-poster/campaigns/poster-campaigns';
import { RedesignCampaigns } from '@/components/dashboard-redesign/campaigns';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import CampaignsPage from './campaigns-view';

export const metadata: Metadata = { title: 'Campaigns' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Campaigns: the redesigned Campaigns while the dashboard_redesign switch is on; else the poster
 * Campaigns while the dashboard_poster switch is on, today's page otherwise. All call useCampaigns(), so the reads are the same. The switch is read on the server for each
 * request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignCampaigns />;
  return (await getDashboardPosterOn()) ? (
    <PosterCampaigns />
  ) : (
    <CampaignsPage />
  );
}

export default drawnPage(Page);
