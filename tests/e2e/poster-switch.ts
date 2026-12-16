import { expect } from '@playwright/test';
import { sql } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The global dashboard_poster switch, for a test of the switch itself only: it changes every page
// for every test on the lane, so such a test must be @alone. To show the poster in a test, use
// posterOn (poster-preview.ts), which needs neither.

/**
 * Sets the switch as staff would (written directly), then waits until the API answers with it: the
 * API keeps switches for up to 15 seconds. Off is the lane's seed (no DASHBOARD_POSTER_ENABLED in
 * playwright.config.ts), so off removes the row.
 */
export async function setPosterSwitch(on: boolean) {
  if (on)
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('dashboard_poster', true, 'staff', now(), 'e2e: the poster Home')
       ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
    );
  else await sql(`DELETE FROM feature_switches WHERE key = 'dashboard_poster'`);
  await expect
    .poll(
      async () => {
        const response = await fetch(`${API_ORIGIN}/health/release`);
        return (
          (await response.json()) as { data: { dashboardPoster: boolean } }
        ).data.dashboardPoster;
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on);
}
