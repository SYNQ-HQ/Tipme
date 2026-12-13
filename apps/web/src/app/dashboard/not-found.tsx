import { ActionLink } from '@tipme/ui';
import { PosterLost } from '@/components/dashboard-poster/lost/poster-lost';
import { QuietScreen } from '@/components/quiet-screen';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';

/**
 * An unknown /dashboard/... path, inside the dashboard (the catch-all [...missing] raises it):
 * the poster 404 while the dashboard_poster switch is on, today's quiet screen otherwise.
 */
export default async function DashboardNotFound() {
  return (await getDashboardPosterOn()) ? (
    <PosterLost />
  ) : (
    <QuietScreen
      inline
      title="We can’t find that page."
      action={
        <ActionLink variant="continue" href="/">
          Go to TipMe
        </ActionLink>
      }
    >
      <p>Check the link, or ask the person for their TipMe link or QR code.</p>
    </QuietScreen>
  );
}
