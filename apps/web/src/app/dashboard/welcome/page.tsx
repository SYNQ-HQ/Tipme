import type { Metadata } from 'next';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { PosterWelcome } from './poster-welcome';
import { WelcomeView } from './welcome-view';

export const metadata: Metadata = { title: 'Welcome' };

export const instant = false;

/**
 * The poster welcome (account entry board A6–A7) while the dashboard_poster switch is on, or for a
 * person on the preview list who chose it (as every poster dashboard page); today's otherwise.
 */
export default async function WelcomePage() {
  return (await getDashboardPosterOn()) ? <PosterWelcome /> : <WelcomeView />;
}
