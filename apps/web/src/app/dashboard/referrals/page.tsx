import type { Metadata } from 'next';
import { RedesignReferrals } from '@/components/dashboard-redesign/referrals';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import ReferralsPage from './referrals-view';

export const metadata: Metadata = { title: 'Referrals' };

// The dashboard renders only after the signed-in account loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/** The redesigned Referrals while the dashboard_redesign switch is on, today's page otherwise. */
async function Page() {
  return (await getDashboardRedesignOn()) ? (
    <RedesignOr today={<ReferralsPage />}>
      <RedesignReferrals />
    </RedesignOr>
  ) : (
    <ReferralsPage />
  );
}

export default drawnPage(Page);
