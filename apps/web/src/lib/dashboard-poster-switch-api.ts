import { connection } from 'next/server';
import { cache } from 'react';
import { dashboardPosterOn } from './dashboard-poster-switch';
import { API_ORIGIN } from './profiles-api';

/**
 * Asks the API whether the poster-style dashboard Home is on, at request time (never at build,
 * where there is no API). Not kept between requests, so a switch turned off takes effect at once. A failed read is
 * off, which keeps today's Home. Read once per request: the dashboard layout (the frame) and Home
 * (the poster) both ask, and React's `cache` gives them the same answer.
 */
export const getDashboardPosterOn = cache(async (): Promise<boolean> => {
  await connection();
  try {
    const response = await fetch(`${API_ORIGIN}/health/release`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return false;
    return dashboardPosterOn(
      ((await response.json()) as { data?: unknown }).data,
    );
  } catch {
    return false;
  }
});
