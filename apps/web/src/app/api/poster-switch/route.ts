import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';

/**
 * Whether this browser sees the poster pages (the dashboard_poster switch, or a preview ticket the
 * API still answers for), for the screens that have no server read of their own: the error screens
 * (error boundaries are client components, and global-error replaces the whole frame). Read as
 * /give reads it (getGivePosterOn: the switch kept 15 seconds per web instance); anything
 * unreadable is off, so today's screen stays. Never cached. `redesign` is the dashboard_redesign
 * switch, for the website's lost page (approved 24 Dec 2026).
 */
export async function GET(): Promise<Response> {
  const [on, redesign] = await Promise.all([
    getGivePosterOn(),
    getPublicRedesignOn(),
  ]);
  return Response.json(
    { on, redesign },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
