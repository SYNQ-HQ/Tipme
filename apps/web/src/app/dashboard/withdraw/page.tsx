import type { Metadata } from 'next';
import { PilotNotice } from '@/components/pilot-notice';
import { PosterWithdraw } from '@/components/dashboard-poster/withdraw/poster-withdraw';
import { RedesignWithdraw } from '@/components/dashboard-redesign/withdraw';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import WithdrawPage from './withdraw-view';

export const metadata: Metadata = { title: 'Withdraw' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Withdraw: the redesigned Withdraw while the dashboard_redesign switch is on, else the poster Withdraw while the dashboard_poster switch is on (plan
 * 2026-12-12-dashboard-withdraw-fidelity), today's Withdraw otherwise. Both call useWithdraw(), so
 * the request is the same. The switch is read on the server for each request; a failed read is off.
 */
async function Page() {
  if (await getDashboardRedesignOn())
    return <RedesignWithdraw pilotNotice={<PilotNotice />} />;
  return (await getDashboardPosterOn()) ? (
    <PosterWithdraw pilotNotice={<PilotNotice />} />
  ) : (
    <WithdrawPage pilotNotice={<PilotNotice />} />
  );
}

export default drawnPage(Page);
