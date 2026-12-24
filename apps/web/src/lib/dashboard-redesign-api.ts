import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import {
  dashboardRedesignOn,
  REDESIGN_PREVIEW_COOKIE,
  redesignPreview,
} from './dashboard-redesign';
import { readDashboardRelease } from './dashboard-poster-switch-api';

/**
 * Whether the redesigned dashboard is on for this request (the dashboard_redesign switch), read on
 * the server at request time. The same /health/release answer as getDashboardPosterOn, so the two
 * switches cost one read. A failed read is off: today's screens.
 */
export const getDashboardRedesignOn = cache(async (): Promise<boolean> => {
  await connection();
  try {
    const setting = process.env.DASHBOARD_REDESIGN_PREVIEW;
    if (
      setting &&
      redesignPreview(
        setting,
        (await cookies()).get(REDESIGN_PREVIEW_COOKIE)?.value,
      )
    )
      return true;
    return dashboardRedesignOn(await readDashboardRelease());
  } catch {
    return false;
  }
});
