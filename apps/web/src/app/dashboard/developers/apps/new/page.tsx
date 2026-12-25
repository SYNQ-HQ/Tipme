import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { NewAppScreen } from '@/components/dashboard-poster/developers/apps/app-page';
import { DevNewApp } from '@/components/dashboard-redesign/dev-apps';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'Make an app · Developers' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Make an app (board A2) (public API step 8). Drawn only in the poster design: with the dashboard_poster switch off for
 * this request, it is not found. While the oauth_apps switch is off the routes it reads answer 404.
 */
async function Page() {
  const redesign = await getDashboardRedesignOn();
  if (!redesign && !(await getDashboardPosterOn())) notFound();
  return <Suspense>{redesign ? <DevNewApp /> : <NewAppScreen />}</Suspense>;
}

export default drawnPage(Page);
