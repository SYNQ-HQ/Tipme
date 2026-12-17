import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';

/**
 * Whether this browser sees the poster pages (the dashboard_poster switch, or a preview ticket the
 * API still answers for), for the screens that have no server read of their own: the error screens
 * (error boundaries are client components, and global-error replaces the whole frame). Read as
 * /give reads it (getGivePosterOn: the switch kept 15 seconds per web instance); anything
 * unreadable is off, so today's screen stays. Never cached.
 */
export async function GET(): Promise<Response> {
  const on = await getGivePosterOn();
  return Response.json(
    { on },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
