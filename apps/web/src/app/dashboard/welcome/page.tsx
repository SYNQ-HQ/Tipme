import type { Metadata } from 'next';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { PosterWelcome } from './poster-welcome';
import { RedesignWelcome } from './redesign-welcome';
import { WelcomeView } from './welcome-view';

export const metadata: Metadata = { title: 'Welcome' };

export const instant = false;

/**
 * The redesigned welcome (25 Dec 2026) while the dashboard_redesign switch is on; else the poster welcome (account entry board A6–A7) while the dashboard_poster switch is on, or for a
 * person on the preview list who chose it (as every poster dashboard page); today's otherwise.
 */
async function WelcomePage() {
  if (await getDashboardRedesignOn()) return <RedesignWelcome />;
  return (await getDashboardPosterOn()) ? <PosterWelcome /> : <WelcomeView />;
}

export default drawnPage(WelcomePage);
