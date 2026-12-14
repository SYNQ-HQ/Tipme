import { PilotNotice } from '@/components/pilot-notice';
import { PosterWithdraw } from '@/components/dashboard-poster/withdraw/poster-withdraw';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import WithdrawPage from './withdraw-view';

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Withdraw: the poster Withdraw while the dashboard_poster switch is on (plan
 * 2026-12-12-dashboard-withdraw-fidelity), today's Withdraw otherwise. Both call useWithdraw(), so
 * the request is the same. The switch is read on the server for each request; a failed read is off.
 */
export default async function Page() {
  return (await getDashboardPosterOn()) ? (
    <PosterWithdraw pilotNotice={<PilotNotice />} />
  ) : (
    <WithdrawPage pilotNotice={<PilotNotice />} />
  );
}
