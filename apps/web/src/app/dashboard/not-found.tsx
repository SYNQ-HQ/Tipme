import { PosterLost } from '@/components/dashboard-poster/lost/poster-lost';
import { RedesignLost } from '@/components/dashboard-redesign/lost';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { SiteNotFound } from '@/components/site-not-found';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

/**
 * An unknown /dashboard/... path, inside the dashboard (the catch-all [...missing] raises it): the
 * redesigned lost page in the redesigned frame while the dashboard_redesign switch is on; else the
 * poster 404 while the dashboard_poster switch is on, the site's own not-found content (same
 * heading, text and both links as the root not-found) otherwise.
 */
async function DashboardNotFound() {
  const today = (await getDashboardPosterOn()) ? (
    <PosterLost />
  ) : (
    <SiteNotFound inline />
  );
  if (!(await getDashboardRedesignOn())) return today;
  return (
    <RedesignOr today={today}>
      <RedesignLost />
    </RedesignOr>
  );
}

export default drawnPage(DashboardNotFound);
