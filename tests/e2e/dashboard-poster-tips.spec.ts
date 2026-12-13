import { expect, test, type Route } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity):
// /dashboard/tips and /dashboard/tips/<id> pick it on the server while the switch is on, and
// today's pages otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's tips specs expect today's Tips). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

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
