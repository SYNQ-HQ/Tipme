import {
  expect,
  test,
  type Browser,
  type Page,
  type Route,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { startTip } from '../shared/tip-flow';
import { setPosterSwitch } from './poster-switch';

// The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity):
// /dashboard/tips and /dashboard/tips/<id> pick it on the server while the switch is on, and
// today's pages otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's tips specs expect today's Tips). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

/**
 * A recipient with four tips: one with a note, one anonymous, one named and one still being
 * checked (set by SQL: a real one settles within seconds). Opens the poster Tips.
 */
async function withMixedTips(
  page: Page,
  browser: Browser,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, {
    name: 'Ada M.',
    message: 'Thanks for the patience.',
  });
  await tipAsVisitor(browser, handle, {});
  await tipAsVisitor(browser, handle, { name: 'Bayo' });
  // The fourth is left at the checkout (awaiting payment), then moved to being checked.
  const supporter = await browser.newContext();
  const visit = await supporter.newPage();
  await visit.goto(`/@${handle}`);
  await startTip(visit, { name: 'Chidi' });
  await visit.waitForURL(/\/mock-checkout\//);
  await supporter.close();
  await sql(
    `UPDATE tips SET status = 'PENDING_VERIFICATION'
      WHERE id = (SELECT id FROM tips WHERE status = 'AWAITING_PAYMENT'
                  ORDER BY created_at DESC LIMIT 1)`,
  );
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard/tips');
  await expect(page.locator('.dpt-card').first()).toBeVisible();
}

test("@alone with the switch off, Tips is today's page", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await page.goto('/dashboard/tips');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Your tips' }),
  ).toBeVisible();
  await expect(page.locator('.dpt')).toHaveCount(0);
  await page.locator('a.tip-row').first().click();
  await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
  await expect(page.getByRole('link', { name: 'Back to tips' })).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Tips again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the lilac Tips', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    await expect(page.locator('main.dps[data-scene="lilac"]')).toBeVisible();
    await expect(page.locator('.dpt')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Tips' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    // The list is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/tips?*', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
    // The frame is there and says it is still reading.
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
  });

  test('@alone head: count, sentence and stamps from real tips', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, {
      name: 'Ada M.',
      message: 'Thanks for the patience.',
    });
    await tipAsVisitor(browser, handle, { name: 'Bayo' });
    await tipAsVisitor(browser, handle, {});
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(
      poster.getByRole('heading', { level: 1, name: 'Every tip. Every note.' }),
    ).toBeVisible();
    await expect(poster.getByTestId('tips-count')).toHaveText('3tips');
    await expect(poster.getByTestId('tips-sentence')).toContainText(
      '1 came with a note.',
    );
    const stamps = poster.getByTestId('tips-stamps');
    await expect(stamps.locator('.dp-stamp').first()).toContainText('Today');
    await expect(stamps.locator('.dp-stamp').first()).toContainText('3 tips');
    await expect(poster.locator('.dp-tape').first()).toContainText(
      '“Thanks for the patience.”',
    );
  });

  test('@alone head: a new account reads Share your link', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(poster.getByTestId('tips-sentence')).toContainText(
      'Share your link. Your first tip lands right here.',
    );
    await expect(poster.getByTestId('tips-count')).toHaveText('0tips');
    await expect(poster.getByTestId('tips-stamps')).toHaveCount(0);
    await expect(poster.locator('.dp-tape')).toHaveCount(0);
  });

  test('@alone bar: each chip lists what its count says', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const chips = page.getByRole('group', { name: 'Filter tips' });
    const cards = page.locator('.dpt-card');
    const counts: Record<string, number> = {};
    for (const name of ['All', 'With a note', 'Anonymous', 'Being checked']) {
      const chip = chips.getByRole('button', {
        name: new RegExp(`^${name} \\d+$`),
      });
      await expect(chip).toBeVisible();
      const n = Number(await chip.locator('.n').textContent());
      counts[name] = n;
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(cards).toHaveCount(n);
    }
    expect(counts).toEqual({
      All: 4,
      'With a note': 1,
      Anonymous: 1,
      'Being checked': 1,
    });
  });

  test('@alone bar: search finds a note’s words', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const search = page.getByLabel('Search tips');
    await search.fill('patience');
    await expect(page.locator('.dpt-card')).toHaveCount(1);
    await search.fill('zzz');
    await expect(page.getByText('Nothing matches')).toBeVisible();
    await expect(page.locator('.dpt-card')).toHaveCount(0);
  });

  test('@alone bar: CSV downloads', async ({ page, browser }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(/^tipme-tips-/);
    await expect(page.locator('.dpt').getByRole('status')).toContainText(
      'Downloaded.',
    );
  });

  test('@alone bar: the layout choice is remembered', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    await expect(page.locator('.dpt-wall')).toHaveCount(0);
    await page.getByRole('button', { name: 'No ropes' }).click();
    await expect(page.locator('.dpt-wall')).toBeVisible();
    await page.reload();
    await expect(page.locator('.dpt-wall')).toBeVisible();
    await page.getByRole('button', { name: 'On ropes' }).click();
    await expect(page.locator('.dpt-wall')).toHaveCount(0);
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/tips?*', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'No' } },
      }),
    );
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(
      poster.getByRole('heading', { name: 'That didn’t load.' }),
    ).toBeVisible();
    await expect(
      poster.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await expect(poster.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
  });
});
