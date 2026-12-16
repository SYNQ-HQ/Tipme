import { expect, test, type Page } from '@playwright/test';
import { signOutOfDashboard, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN } from './stack';

// Preview emails for the new dashboard (owner, 13 Dec 2026): staff list emails on the
// dashboard_poster switch; with the switch off a listed person flips between the new dashboard and
// today's ("Try the new dashboard (preview)"), everyone else sees today's and never the toggle; with
// the switch on everyone sees the new one, as before. Behaviour only.
//
// The switch-off tests run beside the rest of the suite: the switch is off on the lane. The last
// test is @alone: it turns the real switch on for every account on the lane (dashboard*.spec.ts
// expects today's Home), the one test that covers the global switch end to end; the other poster
// specs turn the poster on per browser (poster-preview.ts).
test.describe.configure({ mode: 'serial' });

const REASON = 'e2e: dashboard preview';
const TOGGLE = /^Try the new dashboard \(preview\)/;

/** As dashboard-poster-home.spec.ts: written directly, then waited for (the API keeps 15 s). */
async function setPosterSwitch(on: boolean) {
  if (on)
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('dashboard_poster', true, 'staff', now(), 'e2e: dashboard preview')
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

/** Lists this person's sign-in email, as staff would on Ops → Switches (written directly). */
async function listEmail(email: string): Promise<string> {
  const [user] = await sql<{ id: string }>(
    `SELECT id FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  if (!user) throw new Error(`no account for ${email}`);
  const [row] = await sql<{ id: string }>(
    `INSERT INTO dashboard_preview_emails (id, email, reason, added_by, added_at)
     VALUES (gen_random_uuid(), lower($1), $2, $3, now()) RETURNING id`,
    [email, REASON, user.id],
  );
  if (!row) throw new Error(`could not list ${email}`);
  return row.id;
}

/** Takes every email this file listed off the list, and forgets their choices. */
async function clearList() {
  await sql(
    `DELETE FROM dashboard_preview_choices WHERE user_id IN
       (SELECT added_by FROM dashboard_preview_emails WHERE reason = $1)`,
    [REASON],
  );
  await sql(`DELETE FROM dashboard_preview_emails WHERE reason = $1`, [REASON]);
}

/** Live updates answer nothing here (tests/e2e/AGENTS.md); registered before signing up. */
async function quietLive(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

const previewCookie = async (page: Page) =>
  (await page.context().cookies()).find(
    (c) => c.name === 'tipme_dashboard_preview',
  );

/** Today's dashboard: its bar, and no poster frame. */
async function expectToday(page: Page) {
  await expect(page.locator('.dashboard-bar')).toBeVisible();
  await expect(page.locator('main.dps')).toHaveCount(0);
}

/** The new dashboard's More sheet, opened from the account chip (desktop). */
async function openMore(page: Page) {
  await expect(page.locator('main.dps')).toBeVisible();
  await page.locator('.dps-me').click();
  const sheet = page.getByRole('dialog', { name: 'More' });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.use({ viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await setPosterSwitch(false);
  await clearList();
});

test('switch off: someone not on the list sees today’s dashboard and never the toggle', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const preview = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/dashboard-preview') && r.ok(),
  );
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Get your page ready to share' }),
  ).toBeVisible();
  // The shell has asked and been told no: nothing to wait for after this.
  await preview;
  await expectToday(page);
  await expect(page.getByRole('switch', { name: TOGGLE })).toHaveCount(0);
  await expect(page.getByTestId('dashboard-preview-toggle')).toHaveCount(0);
  expect(await previewCookie(page)).toBeUndefined();
});

test('switch off: a listed person starts on the new dashboard and can switch both ways', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  const entry = await listEmail(email);
  try {
    // Today's is drawn first (no ticket yet); the shell keeps the ticket and draws the new one.
    await page.goto('/dashboard');
    let sheet = await openMore(page);
    // Kept by the website's own route: scripts can't read it.
    const kept = await previewCookie(page);
    expect(kept?.httpOnly).toBe(true);
    expect(kept?.sameSite).toBe('Lax');
    const inMore = sheet.getByRole('switch', { name: TOGGLE });
    await expect(inMore).toBeChecked();

    // Off: back to today's, with the toggle under the bar, off.
    await inMore.click();
    await expectToday(page);
    const underBar = page.getByRole('switch', { name: TOGGLE });
    await expect(underBar).not.toBeChecked();
    expect(await previewCookie(page)).toBeUndefined();
    // Kept on the server: a reload stays on today's.
    await page.reload();
    await expectToday(page);
    await expect(underBar).not.toBeChecked();

    // On again: the new dashboard, and a reload keeps it.
    await underBar.click();
    sheet = await openMore(page);
    await expect(sheet.getByRole('switch', { name: TOGGLE })).toBeChecked();
    await page.reload();
    await expect(page.locator('main.dps')).toBeVisible();

    // Taken off the list: today's from the next page load, and no toggle. The cookie may stay
    // until sign-out or expiry, but its ticket no longer works.
    await sql(
      `UPDATE dashboard_preview_emails
       SET removed_at = now(), removed_by = added_by, remove_reason = $2
       WHERE id = $1`,
      [entry, 'e2e: the preview is over'],
    );
    await page.reload();
    await expectToday(page);
    await expect(
      page.getByRole('heading', { name: 'Get your page ready to share' }),
    ).toBeVisible();
    await expect(page.getByRole('switch', { name: TOGGLE })).toHaveCount(0);

    // Signing out clears the cookie (its ticket names this person), dead or not.
    // Business sign-up is on in the e2e stack: Sign out sits in the account menu.
    await signOutOfDashboard(page);
    await page.waitForURL(/\/sign-in/);
    await expect.poll(() => previewCookie(page)).toBeUndefined();
  } finally {
    await clearList();
  }
});

test('@alone switch on: everyone sees the new dashboard, and nobody is offered the toggle', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await quietLive(page);
  const preview = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/dashboard-preview') && r.ok(),
  );
  const { email } = await signUpRecipient(page, testInfo);
  // Listed or not, the switch decides.
  await listEmail(email);
  await page.goto('/dashboard');
  const sheet = await openMore(page);
  await preview;
  await expect(sheet.getByRole('switch', { name: TOGGLE })).toHaveCount(0);
  await expect(page.getByTestId('dashboard-preview-toggle')).toHaveCount(0);
  expect(await previewCookie(page)).toBeUndefined();
});
