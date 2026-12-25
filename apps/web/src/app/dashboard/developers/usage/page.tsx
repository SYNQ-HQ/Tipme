import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { UsageScreen } from '@/components/dashboard-poster/developers/usage';
import { DevUsage } from '@/components/dashboard-redesign/dev-usage';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'Usage and limits · Developers' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Usage and limits (public API step 6b, board D5). The developer dashboard is drawn only in the
 * poster design (its boards): with the dashboard_poster switch off for this request, it is not
 * found, and no link leads here. Whether the developer API is open is the page's own read.
 */
async function Page() {
  const redesign = await getDashboardRedesignOn();
  if (!redesign && !(await getDashboardPosterOn())) notFound();
  return <Suspense>{redesign ? <DevUsage /> : <UsageScreen />}</Suspense>;
}

export default drawnPage(Page);
