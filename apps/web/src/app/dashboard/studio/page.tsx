import type { Metadata } from 'next';
import { PosterStudio } from '@/components/dashboard-poster/studio/poster-studio';
import { StudioRedesign } from '@/components/dashboard-redesign/studio';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { StudioEditorRoute } from './studio-editor';

export const metadata: Metadata = { title: 'Page Studio' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Page Studio: the redesigned Design my page while the dashboard_redesign switch is on (a login with
 * no page keeps the one below), the poster Studio while the dashboard_poster switch is on (reference #/studio), today's
 * editor otherwise. All three call useStudioEditor, so the draft, Publish and the check are the same.
 * The switch is read on the server for each request; a failed read is off.
 */
async function StudioPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterStudio /> : <StudioEditorRoute />;
  return redesign ? <StudioRedesign today={today} /> : today;
}

export default drawnPage(StudioPage);
