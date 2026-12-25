import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { RequestLogScreen } from '@/components/dashboard-poster/developers/request-log';
import { DevLog } from '@/components/dashboard-redesign/dev-log';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'Request log · Developers' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Request log (public API step 6b, board D4). The developer dashboard is drawn only in the
 * poster design (its boards): with the dashboard_poster switch off for this request, it is not
 * found, and no link leads here. Whether the developer API is open is the page's own read.
 */
async function Page() {
  const redesign = await getDashboardRedesignOn();
  if (!redesign && !(await getDashboardPosterOn())) notFound();
  return <Suspense>{redesign ? <DevLog /> : <RequestLogScreen />}</Suspense>;
}

export default drawnPage(Page);
