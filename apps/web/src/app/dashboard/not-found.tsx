import { PosterLost } from '@/components/dashboard-poster/lost/poster-lost';
import { SiteNotFound } from '@/components/site-not-found';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';

/**
 * An unknown /dashboard/... path, inside the dashboard (the catch-all [...missing] raises it):
 * the poster 404 while the dashboard_poster switch is on, the site's own not-found content
 * (same heading, text and both links as the root not-found) otherwise.
 */
export default async function DashboardNotFound() {
  return (await getDashboardPosterOn()) ? (
    <PosterLost />
  ) : (
    <SiteNotFound inline />
  );
}
