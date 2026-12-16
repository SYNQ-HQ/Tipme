import type { BrowserContext, Page } from '@playwright/test';
import {
  dashboardPreviewKey,
  signDashboardPreviewTicket,
} from '../../apps/api/src/dashboard/dashboard-preview-ticket';
import { DASHBOARD_PREVIEW_COOKIE } from '../../packages/contracts/src/dashboard-preview';
import { E2E_AUTH_CODE_SECRET, WEB_ORIGIN } from './stack';

/*
 * The poster design for one browser, without the global dashboard_poster switch (owner, 16 Dec
 * 2026: the switch is shared by every test on the lane, so specs that flipped it had to run @alone,
 * one at a time). It uses the preview list the product already has (owner, 13 Dec 2026): the web
 * draws the poster for a request carrying a preview ticket the API still answers true for
 * (dashboard-poster-switch-api.ts, getDashboardPosterOn and getGivePosterOn), so nothing in the app
 * changes for tests. The ticket is sealed with the lane's own AUTH_CODE_SECRET (an e2e-only value),
 * so it means nothing to any other API.
 *
 * - Pages nobody is signed in on (/give, /sign-in, /sign-up, /recover…) and /ops: the ticket alone
 *   decides, so the browser gets the ticket of a lane-wide listed person (KEYHOLDER).
 * - The dashboard: its shell asks the API about the signed-in person and clears a ticket that isn't
 *   theirs, so that person's email must be on the list too. posterOn lists any emails given, and
 *   signInWithEmail (helpers.ts) lists the email it signs in with in a browser posterOn marked, so
 *   a test can turn the poster on before it knows who will sign up.
 *
 * Signing out of the dashboard clears the ticket (dashboard-shell.tsx): call posterOn again after.
 */

const REASON = 'e2e: the poster per browser (tests/e2e/poster-preview.ts)';
/** One listed, verified account per lane whose ticket every poster browser carries. */
const KEYHOLDER = 'poster-keyholder@e2e-poster.example';

const posterBrowsers = new WeakSet<BrowserContext>();

/** SQL without a load-time import of ops-helpers.ts, which imports helpers.ts (which imports this). */
async function sql<T = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const { sql: run } = await import('./ops-helpers');
  return run<T>(text, values);
}

/**
 * Puts emails on the preview list (lower-cased, as staff's form does), with or without an account
 * yet: the API matches a verified account's email when the dashboard asks. Listing twice is a no-op.
 */
export async function listForPoster(...emails: string[]) {
  // Two statements: a worker that loses the race to create it reads the winner's row afterwards.
  await sql(
    `INSERT INTO users (id, email, email_verified_at)
     VALUES (gen_random_uuid(), $1, now()) ON CONFLICT DO NOTHING`,
    [KEYHOLDER],
  );
  const [keyholder] = await sql<{ id: string }>(
    `SELECT id FROM users WHERE lower(email) = $1
       AND email_verified_at IS NOT NULL AND deleted_at IS NULL`,
    [KEYHOLDER],
  );
  if (!keyholder) throw new Error('poster keyholder: no account');
  for (const email of [KEYHOLDER, ...emails])
    await sql(
      `INSERT INTO dashboard_preview_emails (id, email, reason, added_by, added_at)
       VALUES (gen_random_uuid(), lower($1), $2, $3, now())
       ON CONFLICT DO NOTHING`,
      [email, REASON, keyholder.id],
    );
  return keyholder.id;
}

/** The keyholder's ticket, as the API would issue it (dashboard-preview-ticket.ts). */
async function keyholderTicket() {
  const userId = await listForPoster();
  const [entry] = await sql<{ id: string }>(
    `SELECT id FROM dashboard_preview_emails WHERE email = $1 AND removed_at IS NULL`,
    [KEYHOLDER],
  );
  if (!entry) throw new Error('poster keyholder: not listed');
  return signDashboardPreviewTicket(dashboardPreviewKey(E2E_AUTH_CODE_SECRET), {
    entryId: entry.id,
    userId,
    issuedAt: Date.now(),
  });
}

/**
 * The poster design in this browser (a page's context, or a context), and only there: every other
 * test on the lane keeps today's pages. Lists `emails` for the dashboard, and from now on any email
 * signInWithEmail signs in with here. Call before the first page load that should be the poster.
 */
export async function posterOn(
  target: Page | BrowserContext,
  ...emails: string[]
) {
  const context = 'context' in target ? target.context() : target;
  posterBrowsers.add(context);
  await listForPoster(...emails);
  await context.addCookies([
    {
      name: DASHBOARD_PREVIEW_COOKIE,
      value: await keyholderTicket(),
      url: WEB_ORIGIN,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/** Whether posterOn marked this page's browser (signInWithEmail lists its email then). */
export const posterBrowser = (page: Page) => posterBrowsers.has(page.context());

/**
 * Signs this browser out by clearing its cookies, as context.clearCookies() does, but keeps the
 * poster in a browser posterOn marked (clearing would drop its preview ticket too).
 */
export async function clearCookiesKeepPoster(page: Page) {
  await page.context().clearCookies();
  if (posterBrowser(page)) await posterOn(page);
}
