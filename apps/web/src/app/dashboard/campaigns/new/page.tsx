import { PosterCampaigns } from '@/components/dashboard-poster/campaigns/poster-campaigns';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import NewCampaignPage from './new-campaign-view';

export const instant = false;

/** New campaign: the poster list with its New campaign sheet open while the switch is on. */
export default async function Page() {
  return (await getDashboardPosterOn()) ? (
    <PosterCampaigns />
  ) : (
    <NewCampaignPage />
  );
}
