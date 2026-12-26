import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import {
  DASHBOARD_PREVIEW_COOKIE,
  DASHBOARD_TRIAL_HEADER,
} from '@tipme/contracts';
import {
  dashboardPreviewHeaders,
  resolveDashboardPoster,
} from './dashboard-poster-switch';
import { createSwitchReader } from './giving/give-poster';
import { createTicketReader, keepLastAnswer } from './last-answer';
import { API_ORIGIN } from './profiles-api';

/**
 * One API read's `data`, or a throw for anything that isn't a 2xx answer. With the preview key on
 * staging (its API refuses every route but /health* without it), and the ticket when there is one.
 */
async function readData(
  path: string,
  ticket?: string,
  timeoutMs = 3000,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      ...dashboardPreviewHeaders(process.env.PREVIEW_PASSWORD, ticket),
      ...headers,
    },
  });
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { data?: unknown }).data;
}

/** /health/release, read once per request however many switches ask (dashboard-redesign-api.ts). */
export const readDashboardRelease = cache(
  // A failed read keeps the last answer: nobody's dashboard changes because the API was slow.
  keepLastAnswer(() => readData('/health/release')),
);

/** /health/release for a page anyone can open: 1.5 seconds at most, as /give waits. */
export const readPublicRelease = () =>
  readData('/health/release', undefined, 1500);

/** Whether a trial ticket still draws the redesigned dashboard (`GET /v1/dashboard-trial`). */
export const readDashboardTrial = createTicketReader((ticket) =>
  readData('/v1/dashboard-trial', undefined, 3000, {
    [DASHBOARD_TRIAL_HEADER]: ticket,
  }),
);

/**
 * Whether this request draws the poster-style dashboard, at request time (never at build, where
 * there is no API). The dashboard_poster switch on: everyone. Off: only a person on the preview list
 * who chose it (owner, 13 Dec 2026), asked of the API with the ticket in the website's own HttpOnly
 * cookie, since the API's session cookie lives on the API's address. The ticket names its person;
 * this server cannot see who is signed in, so the shell clears a ticket that isn't the signed-in
 * person's after its own read (and on sign-out). Not kept between requests, so a switch
 * turned off or an email taken off the list takes effect at once. A failed read is today's
 * dashboard. Read once per request: the dashboard layout (the frame) and each page ask, and React's
 * `cache` gives them the same answer. Callers keep `getDashboardPosterOn()`, as before.
 */
export const getDashboardPosterOn = cache(async (): Promise<boolean> => {
  await connection();
  try {
    const ticket = (await cookies()).get(DASHBOARD_PREVIEW_COOKIE)?.value;
    return await resolveDashboardPoster({
      release: readDashboardRelease,
      ticket,
      preview: (value) => readData('/v1/dashboard-preview', value),
    });
  } catch {
    return false;
  }
});

/** The switch for /give, one reader per web instance (give-poster.ts createSwitchReader). */
const readGiveSwitch = createSwitchReader({
  read: readPublicRelease,
  now: Date.now,
});

/**
 * The same choice for the public giving page (the Giving board's G2), without slowing it: its own
 * page is cached for the Sunday rush (giving/public-api.ts), so the switch is kept per web instance
 * for 15 seconds rather than asked on every view, and the preview list is asked, briefly, only when
 * this browser holds a preview ticket. Anything unreadable is today's page.
 */
export const getGivePosterOn = cache(async (): Promise<boolean> => {
  await connection();
  try {
    const ticket = (await cookies()).get(DASHBOARD_PREVIEW_COOKIE)?.value;
    return await resolveDashboardPoster({
      release: async () => ({ dashboardPoster: await readGiveSwitch() }),
      ticket,
      preview: (value) => readData('/v1/dashboard-preview', value, 800),
    });
  } catch {
    return false;
  }
});

/**
 * The same choice for the poster account pages a signed-out person meets (the account entry board,
 * A1–A5: /sign-in and /sign-up), read exactly as /give reads it: the switch kept per web instance
 * for 15 seconds, and the preview list asked only when this browser still holds a preview ticket
 * (nobody is signed in here, so the switch alone decides for almost everyone). Anything unreadable
 * is today's page.
 */
export const getEntryPosterOn = getGivePosterOn;
