import { expect, test, type Route } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Withdraw behind the dashboard_poster switch (plan 2026-12-12-dashboard-withdraw-
// fidelity): /dashboard/withdraw picks it on the server while the switch is on, and today's
// Withdraw otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots. No
// real money: the test stack's pretend provider pays, and states it can't reach are answered with
// page.route at the API boundary.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (withdraw*.spec.ts expects today's Withdraw). The file runs in order in one worker:
// the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

test("@alone with the switch off, Withdraw is today's page", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
  await page.goto('/dashboard/withdraw');
  await expect(page.getByTestId('withdraw-available')).toHaveText('₦1,900');
  await expect(page.locator('.withdraw__meter')).toBeVisible();
  await expect(page.locator('.dpw')).toHaveCount(0);
  await expect(page.getByLabel('Amount (NGN)')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Withdraw again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the purple Withdraw', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/withdraw');
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    await expect(page.locator('.dpw h1')).toHaveText('Send it home.');
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Withdraw' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.locator('.withdraw__meter')).toHaveCount(0);
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    // The quote is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/withdrawal-quote', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.getByText('Send it home.')).toBeVisible();
    await expect(poster.getByText('How much?')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your balance')).toHaveCount(0);
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(poster.getByLabel('How much?')).toBeVisible();
    await expect(page.getByLabel('Loading your balance')).toHaveCount(0);
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ status: 500 }),
    );
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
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
