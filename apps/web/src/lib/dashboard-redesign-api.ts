import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import {
  dashboardRedesignOn,
  REDESIGN_PREVIEW_COOKIE,
  redesignPreview,
} from './dashboard-redesign';
import { readDashboardRelease } from './dashboard-poster-switch-api';
import { createSwitchReader } from './giving/give-poster';

/**
 * Whether the redesigned dashboard is on for this request (the dashboard_redesign switch), read on
 * the server at request time. The same /health/release answer as getDashboardPosterOn, so the two
 * switches cost one read. A failed read is off: today's screens.
 */
export const getDashboardRedesignOn = cache(() =>
  redesignFor(async () => dashboardRedesignOn(await readDashboardRelease())),
);

/** One reader per web instance: the answer is kept for 15 seconds. */
const readKeptSwitch = createSwitchReader({
  read: async () => ({
    dashboardPoster: dashboardRedesignOn(await readDashboardRelease()),
  }),
  now: Date.now,
});

/**
 * The same choice for the website's lost page, which anyone can open any number of times: the switch
 * is kept per web instance rather than asked of the API on every view (as getGivePosterOn does).
 */
export const getPublicRedesignOn = () => redesignFor(readKeptSwitch);

async function redesignFor(read: () => Promise<boolean>): Promise<boolean> {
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
    return await read();
  } catch {
    return false;
  }
}
