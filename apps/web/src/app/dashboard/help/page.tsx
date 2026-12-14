import { PosterHelp } from '@/components/dashboard-poster/help/poster-help';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import HelpPage from './help-view';

export const instant = false;

/** The poster Get help while the dashboard_poster switch is on, today's page otherwise. */
export default async function Page() {
  return (await getDashboardPosterOn()) ? <PosterHelp /> : <HelpPage />;
}
