import type { Metadata } from 'next';
import { RedesignCampaign } from '@/components/dashboard-redesign/campaign';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import CampaignPage from './campaign-view';

export const metadata: Metadata = { title: 'One campaign' };

export const instant = false;

/**
 * One campaign: redesigned while the dashboard_redesign switch is on, today's page otherwise. Both
 * call useCampaign(). The switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  return (await getDashboardRedesignOn()) ? (
    <RedesignCampaign />
  ) : (
    <CampaignPage />
  );
}

export default drawnPage(Page);
