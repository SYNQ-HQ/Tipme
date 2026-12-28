import type { Metadata } from 'next';
import { PosterCampaigns } from '@/components/dashboard-poster/campaigns/poster-campaigns';
import { RedesignCampaigns } from '@/components/dashboard-redesign/campaigns';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import NewCampaignPage from './new-campaign-view';

export const metadata: Metadata = { title: 'New campaign' };

export const instant = false;

/** New campaign: the redesigned or the poster list with its New campaign sheet open while that switch is on. */
async function Page() {
  if (await getDashboardRedesignOn()) return <RedesignCampaigns />;
  return (await getDashboardPosterOn()) ? (
    <PosterCampaigns />
  ) : (
    <NewCampaignPage />
  );
}

export default drawnPage(Page);
