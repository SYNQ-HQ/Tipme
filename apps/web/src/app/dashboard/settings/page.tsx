import type { Metadata } from 'next';
import { PosterSettings } from '@/components/dashboard-poster/settings/poster-settings';
import { SettingsRedesign } from '@/components/dashboard-redesign/settings';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { SettingsView } from './settings-view';

export const metadata: Metadata = { title: 'Settings' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Settings: the redesigned one while the dashboard_redesign switch is on, the poster Settings while
 * the dashboard_poster switch is on (SCREENS.md §8), today's Settings otherwise. The last two draw the same section components, so the reads and rules are the same.
 * The switch is read on the server for each request; a failed read is off.
 */
async function SettingsPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  if (redesign) return <SettingsRedesign />;
  return poster ? <PosterSettings /> : <SettingsView />;
}

export default drawnPage(SettingsPage);
