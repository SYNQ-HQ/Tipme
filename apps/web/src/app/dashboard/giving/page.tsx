import type { Metadata } from 'next';
import { PosterGiving } from '@/components/dashboard-poster/giving/poster-giving';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { GivingShell } from './giving-shell';

export const metadata: Metadata = { title: 'Giving' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Giving: the poster Giving home while the dashboard_poster switch is on (the Giving board's G1 on
 * ink), today's page otherwise. Both call useGivingPage() and useGivingOverview(), so the reads are
 * the same, and the poster opens today's setup sections for every change. The switch is read on the
 * server for each request; a failed read is off.
 */
export default async function GivingPage() {
  return (await getDashboardPosterOn()) ? <PosterGiving /> : <GivingShell />;
}
