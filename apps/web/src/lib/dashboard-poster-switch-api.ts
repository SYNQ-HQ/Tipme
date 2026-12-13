import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import {
  DASHBOARD_PREVIEW_COOKIE,
  DASHBOARD_PREVIEW_HEADER,
} from '@tipme/contracts';
import { resolveDashboardPoster } from './dashboard-poster-switch';
import { API_ORIGIN } from './profiles-api';

/** One API read's `data`, or a throw for anything that isn't a 2xx answer. */
async function readData(path: string, headers?: HeadersInit): Promise<unknown> {
  const response = await fetch(`${API_ORIGIN}${path}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
    ...(headers ? { headers } : {}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { data?: unknown }).data;
}

/**
 * Whether this request draws the poster-style dashboard, at request time (never at build, where
 * there is no API). The dashboard_poster switch on: everyone. Off: only a person on the preview list
 * who chose it (owner, 13 Dec 2026), asked of the API with the ticket in the website's own cookie,
 * since the API's session cookie lives on the API's address. Not kept between requests, so a switch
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
      preview: (value) =>
        readData('/v1/dashboard-preview', {
          [DASHBOARD_PREVIEW_HEADER]: value,
        }),
    });
  } catch {
    return false;
  }
});
