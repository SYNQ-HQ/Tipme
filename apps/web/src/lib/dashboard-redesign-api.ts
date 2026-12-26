import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import { DASHBOARD_TRIAL_COOKIE } from '@tipme/contracts';
import {
  publicRedesignOn,
  REDESIGN_PREVIEW_COOKIE,
  redesignPreview,
  resolveDashboardRedesign,
  type RedesignDrawnBy,
} from './dashboard-redesign';
import {
  readDashboardRelease,
  readDashboardTrial,
  readPublicRelease,
} from './dashboard-poster-switch-api';
import { createSwitchReader } from './giving/give-poster';

/**
 * Whether this request draws the redesigned dashboard, and why, read on the server at request time:
 * the dashboard_redesign switch, or this person's place in the trial (resolveDashboardRedesign). The
 * same /health/release answer as getDashboardPosterOn, so the two switches cost one read. A failed
 * read keeps the last answer (last-answer.ts). Only pages under /dashboard may ask, each through
 * drawnPage (drawn-page.tsx), so a page and its frame are never in two looks.
 */
export const getDashboardRedesign = cache(
  async (): Promise<RedesignDrawnBy> => {
    await connection();
    try {
      const jar = await cookies();
      if (testPreview(jar)) return 'switch';
      return await resolveDashboardRedesign({
        release: readDashboardRelease,
        ticket: jar.get(DASHBOARD_TRIAL_COOKIE)?.value,
        trial: readDashboardTrial,
      });
    } catch {
      return null;
    }
  },
);

/** Whether this browser sent a trial ticket at all, so the shell can clear one that is no use now. */
export const holdsTrialTicket = async (): Promise<boolean> =>
  (await cookies()).has(DASHBOARD_TRIAL_COOKIE);

export const getDashboardRedesignOn = async (): Promise<boolean> =>
  (await getDashboardRedesign()) !== null;

/** One browser's test cookie, honoured only with the web server's own test setting. */
const testPreview = (jar: Awaited<ReturnType<typeof cookies>>): boolean =>
  redesignPreview(
    process.env.DASHBOARD_REDESIGN_PREVIEW,
    jar.get(REDESIGN_PREVIEW_COOKIE)?.value,
  );

/** One reader per web instance: the answer is kept for 15 seconds. */
const readPublicSwitch = createSwitchReader({
  read: async () => ({
    // The reader's own field name; the switch is public_redesign. Waits 1.5 seconds (as /give).
    dashboardPoster: publicRedesignOn(await readPublicRelease()),
  }),
  now: Date.now,
});

/**
 * Whether the pages anyone can open are the redesigned ones: the public_redesign switch alone, the
 * same for everybody, signed in or not. It is kept per web instance rather than asked of the API on
 * every view (as getGivePosterOn does). Anything unreadable is off.
 */
export async function getPublicRedesignOn(): Promise<boolean> {
  await connection();
  try {
    // Without the test setting no cookie is even read here.
    if (process.env.DASHBOARD_REDESIGN_PREVIEW && testPreview(await cookies()))
      return true;
    return await readPublicSwitch();
  } catch {
    return false;
  }
}
