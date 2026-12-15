import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import { DASHBOARD_PREVIEW_COOKIE } from '@tipme/contracts';
import {
  dashboardPreviewHeaders,
  resolveDashboardPoster,
} from './dashboard-poster-switch';
import { API_ORIGIN } from './profiles-api';

/**
 * One API read's `data`, or a throw for anything that isn't a 2xx answer. With the preview key on
 * staging (its API refuses every route but /health* without it), and the ticket when there is one.
 */
async function readData(path: string, ticket?: string): Promise<unknown> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
    headers: dashboardPreviewHeaders(process.env.PREVIEW_PASSWORD, ticket),
  });
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { data?: unknown }).data;
}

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
      release: () => readData('/health/release'),
      ticket,
      preview: (value) => readData('/v1/dashboard-preview', value),
    });
  } catch {
    return false;
  }
});
