import type { Metadata } from 'next';
import { PosterHelp } from '@/components/dashboard-poster/help/poster-help';
import { RedesignHelp } from '@/components/dashboard-redesign/help';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import HelpPage from './help-view';

export const metadata: Metadata = { title: 'Help' };

export const instant = false;

/**
 * The redesign while the dashboard_redesign switch is on; else the poster Get help while the
 * dashboard_poster switch is on, today's page otherwise.
 */
async function Page() {
  const today = (await getDashboardPosterOn()) ? <PosterHelp /> : <HelpPage />;
  if (!(await getDashboardRedesignOn())) return today;
  return (
    <RedesignOr today={today}>
      <RedesignHelp />
    </RedesignOr>
  );
}

export default drawnPage(Page);
