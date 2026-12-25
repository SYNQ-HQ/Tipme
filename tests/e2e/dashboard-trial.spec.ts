import { expect, test, type Page, type Request } from '@playwright/test';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { enrolOwner, sql } from './ops-helpers';
import { posterOn } from './poster-preview';
import { API_ORIGIN } from './stack';

// The redesigned dashboard's side-by-side trial (25 Dec 2026): staff list people in a new and an old
// group. The new group sees the redesign and can go back to today's and return; the old group and
// everyone else see no change; no public page changes for anyone.

test.slow();

const REASON = 'e2e: the side-by-side trial';
const TOGGLE = 'Use the new dashboard';
const COOKIE = 'tipme_dashboard_trial';

/** Puts this person in a group, as staff would on Ops → Switches (written directly). */
async function joinTrial(email: string, group: 'new' | 'old') {
  const [row] = await sql<{ id: string }>(
    `INSERT INTO dashboard_trial_people (id, email, group_name, reason, added_by, added_at)
     SELECT gen_random_uuid(), lower(email), $2, $3, id, now()
       FROM users WHERE lower(email) = lower($1)
     RETURNING id`,
    [email, group, REASON],
  );
  if (!row) throw new Error('no account to list');
  return row.id;
}
const leaveTrial = (id: string) =>
  sql(
    `UPDATE dashboard_trial_people
        SET removed_at = now(), removed_by = added_by, remove_reason = $2
      WHERE id = $1`,
    [id, REASON],
  );

/** Live updates answer nothing here (tests/e2e/AGENTS.md). */
const quietLive = (page: Page) =>
  page.route('**/v1/me/events', (route) => route.fulfill({ status: 204 }));
const trialCookie = async (page: Page) =>
  (await page.context().cookies()).find((c) => c.name === COOKIE);
const toggle = (page: Page) => page.getByRole('switch', { name: TOGGLE });

async function expectRedesign(page: Page) {
  await expect(page.locator('main.dr')).toBeVisible({ timeout: 15_000 });
}
async function expectToday(page: Page) {
  await expect(page.locator('.dashboard-bar')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('main.dr')).toHaveCount(0);
}
/** Opens the dashboard and waits until the API has said what this person may see. */
async function openDashboard(page: Page) {
  const asked = page.waitForResponse(
    (r) => r.url().endsWith('/v1/me/dashboard-preview') && r.ok(),
  );
  await page.goto('/dashboard');
  return (await (await asked).json()) as { data: Record<string, unknown> };
}
async function openMenu(page: Page) {
  await page
    .getByRole('button', { name: 'Your account and more pages' })
    .click();
  const menu = page.locator('dialog.dr-more');
  await expect(menu).toBeVisible();
  return menu;
}
/** With TRIAL_SHOTS set: this screen at 390 and 1280, for the pull request. */
async function shoot(page: Page, name: string) {
  const shots = process.env.TRIAL_SHOTS;
  if (!shots) return;
  const size = page.viewportSize();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.screenshot({ path: `${shots}/${name}-${width}.png` });
  }
  if (size) await page.setViewportSize(size);
}

test('the new group starts on the redesign, goes back to the old dashboard and returns @mobile', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  const entry = await joinTrial(email, 'new');
  await openDashboard(page);
  await expectRedesign(page);
  // Kept by the website's own route, where scripts can't read it, and sent to /dashboard only.
  const kept = await trialCookie(page);
  expect(kept).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
    path: '/dashboard',
  });

  const menu = await openMenu(page);
  await expect(menu.getByRole('switch', { name: TOGGLE })).toBeChecked();
  await expectAccessible(page);
  await shoot(page, 'toggle-new-dashboard');
  await menu.getByRole('switch', { name: TOGGLE }).click();
  await expectToday(page);
  await expect(toggle(page)).not.toBeChecked();
  expect(await fitsViewport(page)).toBe(true);
  await expectAccessible(page);
  await shoot(page, 'toggle-old-dashboard');
  // The choice is kept on the server: a reload stays on the old one.
  await openDashboard(page);
  await expectToday(page);
  await expect(toggle(page)).not.toBeChecked();

  await toggle(page).click();
  await expectRedesign(page);
  await page.reload();
  await expectRedesign(page);

  // Taken out of the trial: today's dashboard on the next load, and no toggle.
  await leaveTrial(entry);
  await openDashboard(page);
  await expectToday(page);
  await expect(toggle(page)).toHaveCount(0);
});

test('the old group and people outside the trial see today’s dashboard and can’t tell there is one', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  const outside = await openDashboard(page);
  await expectToday(page);
  await expect(toggle(page)).toHaveCount(0);

  const old = await joinTrial(email, 'old');
  const listed = await openDashboard(page);
  await expectToday(page);
  await expect(toggle(page)).toHaveCount(0);
  expect(await trialCookie(page)).toBeUndefined();
  // Word for word the answer an unlisted person gets.
  expect(listed.data).toEqual(outside.data);

  // Moved to the new group after a week: the redesign from the next load, with the toggle.
  await leaveTrial(old);
  await joinTrial(email, 'new');
  await openDashboard(page);
  await expectRedesign(page);
  const menu = await openMenu(page);
  await expect(menu.getByRole('switch', { name: TOGGLE })).toBeChecked();
});

test('a trial ticket never reaches or changes a public page', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email, handle } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new');
  await openDashboard(page);
  await expectRedesign(page);
  expect(await trialCookie(page)).toBeDefined();
  for (const path of [`/@${handle}`, '/sign-in', '/account/recover']) {
    const asked: Request[] = [];
    const note = (r: Request) => {
      if (r.isNavigationRequest()) asked.push(r);
    };
    page.on('request', note);
    await page.goto(path);
    page.off('request', note);
    expect(asked.length).toBeGreaterThan(0);
    for (const request of asked) {
      if (new URL(request.url()).pathname.startsWith('/dashboard')) continue;
      expect((await request.allHeaders()).cookie ?? '').not.toContain(COOKIE);
    }
    await expect(page.locator('.pub')).toHaveCount(0);
  }
});

test('signing out forgets the ticket, and somebody else’s is put right on their first load', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  const { email } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new');
  await openDashboard(page);
  await expectRedesign(page);
  const ticket = await trialCookie(page);
  if (!ticket) throw new Error('no ticket kept');
  const menu = await openMenu(page);
  await menu.getByRole('button', { name: 'Sign out' }).click();
  await menu.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/sign-in/);
  await expect.poll(() => trialCookie(page)).toBeUndefined();

  // The next person on this browser, with the first one's ticket somehow left behind.
  await signUpRecipient(page, testInfo);
  await page.context().addCookies([ticket]);
  await openDashboard(page);
  await expectToday(page);
  await expect.poll(() => trialCookie(page)).toBeUndefined();
  await expect(toggle(page)).toHaveCount(0);

  // A ticket nobody issued draws nothing either.
  await page
    .context()
    .addCookies([{ ...ticket, value: `${ticket.value.slice(0, -4)}AAAA` }]);
  await page.goto('/dashboard');
  await expectToday(page);
});

test('with the poster dashboard on, the new group’s choice is between it and the redesign', async ({
  page,
}, testInfo) => {
  await quietLive(page);
  await posterOn(page);
  const { email } = await signUpRecipient(page, testInfo);
  await openDashboard(page);
  await expect(page.locator('main.dps')).toBeVisible();
  await joinTrial(email, 'new');
  await openDashboard(page);
  await expectRedesign(page);
  const menu = await openMenu(page);
  await menu.getByRole('switch', { name: TOGGLE }).click();
  await expect(page.locator('main.dps')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('main.dr')).toHaveCount(0);
  await page.locator('.dps-me').click();
  const more = page.getByRole('dialog', { name: 'More' });
  // One choice only: the poster's own preview toggle isn't beside it.
  await expect(more.getByRole('switch')).toHaveCount(1);
  await expect(more.getByRole('switch', { name: TOGGLE })).not.toBeChecked();
  await more.getByRole('switch', { name: TOGGLE }).click();
  await expectRedesign(page);
});

test('staff add someone, move them and take them out, with emails masked', async ({
  page,
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
  });
  const member = await context.newPage();
  await quietLive(member);
  const { email } = await signUpRecipient(member, testInfo);
  await enrolOwner(page, testInfo);
  await page.goto('/ops/switches');
  const trial = page.getByTestId('dashboard-trial-people');
  await expect(
    trial.getByRole('heading', { name: 'Side-by-side trial' }),
  ).toBeVisible();
  const reason = `${REASON} ${email.split('@')[0]?.slice(-8)}`;
  const row = (group: 'new' | 'old') =>
    page
      .getByTestId(`dashboard-trial-${group}`)
      .getByTestId('dashboard-trial-person')
      .filter({ hasText: reason });

  await trial.getByLabel('Email to add').fill(email);
  await trial.getByLabel('Group').selectOption('old');
  await trial.getByLabel('Reason for adding them').fill(reason);
  await trial.getByRole('button', { name: 'Add to the trial' }).click();
  await expect(row('old')).toBeVisible();
  await expect(trial).not.toContainText(email);
  await expect(
    page.getByTestId('dashboard-trial-old').getByRole('heading'),
  ).toHaveText(/^Old dashboard: \d+ (person|people)$/);
  await openDashboard(member);
  await expectToday(member);
  await expectAccessible(page);
  const size = page.viewportSize();
  if (process.env.TRIAL_SHOTS)
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await trial.screenshot({
        path: `${process.env.TRIAL_SHOTS}/ops-list-${width}.png`,
      });
    }
  if (size) await page.setViewportSize(size);

  await row('old')
    .getByRole('button', { name: /^Move .* to the new group…$/ })
    .click();
  await row('old')
    .getByLabel(/^Why move/)
    .fill(reason);
  await row('old').getByRole('button', { name: 'Move', exact: true }).click();
  await expect(row('new')).toBeVisible();
  await expect(row('old')).toHaveCount(0);
  await openDashboard(member);
  await expectRedesign(member);

  await row('new')
    .getByRole('button', { name: /^Remove /, exact: false })
    .click();
  await row('new')
    .getByLabel(/^Why remove/)
    .fill(reason);
  await row('new').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(row('new')).toHaveCount(0);
  await openDashboard(member);
  await expectToday(member);
  await context.close();
});

/** Written directly, then waited for (the API keeps 15 s). */
async function setSwitch(
  key: 'dashboard_redesign' | 'public_redesign',
  on: boolean,
) {
  if (on)
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ($1, true, 'staff', now(), $2)
       ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
      [key, REASON],
    );
  else await sql(`DELETE FROM feature_switches WHERE key = $1`, [key]);
  const field =
    key === 'dashboard_redesign' ? 'dashboardRedesign' : 'publicRedesign';
  await expect
    .poll(
      async () =>
        (
          (await (await fetch(`${API_ORIGIN}/health/release`)).json()) as {
            data: Record<string, boolean>;
          }
        ).data[field],
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on);
}

// @alone: the real switches change every page on the lane.
test('@alone each switch changes its own half, and the dashboard one ends the choice', async ({
  page,
  browser,
}, testInfo) => {
  await quietLive(page);
  const { email, handle } = await signUpRecipient(page, testInfo);
  await joinTrial(email, 'new');
  const guest = await (
    await browser.newContext({ baseURL: testInfo.project.use.baseURL })
  ).newPage();
  /** The web keeps its own copy for up to 15 s, so each look is taken again until it shows. */
  const tipPage = (redesigned: boolean) =>
    expect(async () => {
      await guest.goto(`/@${handle}`);
      await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await guest.locator('.pub').count()).toBe(redesigned ? 1 : 0);
    }).toPass({ timeout: 40_000 });
  try {
    await setSwitch('dashboard_redesign', true);
    await expect(async () => {
      await openDashboard(page);
      await expectRedesign(page);
      const menu = await openMenu(page);
      await expect(menu.getByRole('switch', { name: TOGGLE })).toHaveCount(0);
    }).toPass({ timeout: 60_000 });
    await tipPage(false);

    await setSwitch('public_redesign', true);
    await tipPage(true);

    await setSwitch('dashboard_redesign', false);
    await tipPage(true);
    // Back in the trial, with the choice.
    await expect(async () => {
      await openDashboard(page);
      await expectRedesign(page);
      const menu = await openMenu(page);
      await expect(menu.getByRole('switch', { name: TOGGLE })).toBeChecked({
        timeout: 3000,
      });
    }).toPass({ timeout: 60_000 });
  } finally {
    await setSwitch('dashboard_redesign', false);
    await setSwitch('public_redesign', false);
    await guest.context().close();
  }
});
