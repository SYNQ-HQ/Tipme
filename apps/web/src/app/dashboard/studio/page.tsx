import type { Metadata } from 'next';
import { PosterStudio } from '@/components/dashboard-poster/studio/poster-studio';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { StudioEditorRoute } from './studio-editor';

export const metadata: Metadata = { title: 'Page Studio' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * Page Studio: the poster Studio while the dashboard_poster switch is on (reference #/studio), today's
 * editor otherwise. Both call useStudioEditor, so the draft, Publish and the check are the same.
 * The switch is read on the server for each request; a failed read is off.
 */
export default async function StudioPage() {
  return (await getDashboardPosterOn()) ? (
    <PosterStudio />
  ) : (
    <StudioEditorRoute />
  );
}
