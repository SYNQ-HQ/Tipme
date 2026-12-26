import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppScreen } from '@/components/dashboard-poster/developers/apps/app-page';
import { DevApp } from '@/components/dashboard-redesign/dev-app';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'App · Developers' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * One app: Settings, Credentials, Review (boards A2–A4) (public API step 8). Drawn only in the poster design: with the dashboard_poster switch off for
 * this request, it is not found. While the oauth_apps switch is off the routes it reads answer 404.
 */
async function Page({ params }: { params: Promise<{ appId: string }> }) {
  const redesign = await getDashboardRedesignOn();
  if (!redesign && !(await getDashboardPosterOn())) notFound();
  const { appId } = await params;
  // A client id only (app_ and 24 letters or digits); anything else is not an app.
  if (!/^app_[0-9A-Za-z]{24}$/.test(appId)) notFound();
  return (
    <Suspense>
      {redesign ? <DevApp clientId={appId} /> : <AppScreen clientId={appId} />}
    </Suspense>
  );
}

export default drawnPage(Page);
