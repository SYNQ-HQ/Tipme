import { expect, test, type Page, type Route } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Earnings behind the dashboard_poster switch: /dashboard/earnings picks it on the
// server while the switch is on, and today's page otherwise. Behaviour only: how it looks is
// checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's earnings specs expect today's Earnings). The file runs in order in one
// worker: the switch-off test first, then the rest with the switch on. Every test answers the live
// stream with 204 where a request is held, so no event arrives mid-test.
test.describe.configure({ mode: 'serial' });

type Info = Parameters<typeof signUpRecipient>[1];

/** A new recipient on the given plan, the live stream answered with 204. */
async function recipient(page: Page, testInfo: Info, plan: 'free' | 'pro') {
  // Before sign-up: it opens the welcome and Settings pages with the live stream held.
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(`UPDATE profiles SET plan = $2 WHERE handle_lower = $1`, [
    handle,
    plan,
  ]);
  return handle;
}

const failure = {
  status: 500,
  json: { error: { code: 'INTERNAL', message: 'No' } },
} as const;

test("@alone with the switch off, Earnings is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await recipient(page, testInfo, 'free');
  await page.goto('/dashboard/earnings');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Earnings' }),
  ).toBeVisible();
  await expect(page.locator('.dpe')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Download as CSV' }),
  ).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Earnings again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the ink Earnings', async ({
    page,
  }, testInfo) => {
    await recipient(page, testInfo, 'free');
    await page.goto('/dashboard/earnings');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    await expect(page.locator('.dpe')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'What you’ve earned.' }),
    ).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Earnings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
  }, testInfo) => {
    await recipient(page, testInfo, 'pro');
    // The trend is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/earnings/trend?*', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/earnings');
    await expect(page.locator('.dpe')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your earnings')).toHaveCount(0);
    await expect(
      page.locator('.dpe').getByLabel('Loading the chart'),
    ).toBeVisible();
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(
      page
        .locator('.dpe')
        .getByRole('group', { name: 'Earnings, Last 12 weeks' }),
    ).toBeVisible();
  });

  test('@alone free: the all-time total from real tips, and what Pro adds', async ({
    page,
    browser,
  }, testInfo) => {
    const handle = await recipient(page, testInfo, 'free');
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await page.goto('/dashboard/earnings');
    const poster = page.locator('.dpe');
    await expect(poster.getByTestId('earnings-total')).toContainText(/₦[1-9]/);
    await expect(poster.getByTestId('earnings-sentence')).toContainText(
      'kept from 1 tip. All time.',
    );
    // No range switch and no chart of their own numbers on Free.
    await expect(poster.getByRole('group', { name: 'Range' })).toHaveCount(0);
    await expect(poster.getByText('Example')).toBeVisible();
    await expect(
      poster.getByRole('link', { name: 'See TipMe Pro' }),
    ).toHaveAttribute('href', '/pro');
    // The figures for all time: the reference's four stamps, on Free's rate.
    const stamps = poster.getByTestId('earnings-stamps');
    await expect(stamps).toContainText('Supporters gave');
    await expect(stamps).toContainText('before the fee');
    await expect(stamps).toContainText('Average tip');
    await expect(stamps).toContainText('Fees paid');
    await expect(stamps).toContainText('% on Free');
    await expect(stamps).toContainText('Best month');
    const sources = poster.getByRole('region', {
      name: 'Where tips came from',
    });
    await expect(sources).toContainText('Your page');
    await expect(sources).toContainText('100%');
    // What Pro would have kept, from the tip's own fee, and the way to Pro.
    const card = poster.getByTestId('earnings-prokept');
    await expect(card).toContainText(/On Pro you’d have kept ₦[0-9,.]+ more/);
    await expect(card).toContainText(
      /Pro takes \d+(\.\d+)?% instead of \d+(\.\d+)?%/,
    );
    await expect(card).toContainText('lets you set your own minimum tip');
    await expect(card.getByRole('link', { name: 'Go Pro' })).toHaveAttribute(
      'href',
      '/dashboard/settings#plan',
    );
  });

  test('@alone pro: twelve weeks, then twelve months', async ({
    page,
    browser,
  }, testInfo) => {
    const handle = await recipient(page, testInfo, 'pro');
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await page.goto('/dashboard/earnings');
    const poster = page.locator('.dpe');
    const weeks = poster.getByRole('button', { name: 'Weeks' });
    await expect(weeks).toHaveAttribute('aria-pressed', 'true');
    const chart = poster.getByRole('group', {
      name: 'Earnings, Last 12 weeks',
    });
    await expect(chart.getByRole('button')).toHaveCount(12);
    await expect(poster.getByTestId('earnings-sentence')).toContainText(
      'kept from 1 tip. Last 12 weeks.',
    );
    // The current week holds the tip: its bar is the best one.
    await expect(chart.locator('.dp-col.dp-hi')).toHaveCount(1);
    await poster.getByRole('button', { name: 'Months' }).click();
    await expect(
      poster.getByRole('button', { name: 'Months' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(weeks).toHaveAttribute('aria-pressed', 'false');
    const months = poster.getByRole('group', {
      name: 'Earnings, Last 12 months',
    });
    await expect(months.getByRole('button')).toHaveCount(12);
    await expect(poster.getByTestId('earnings-sentence')).toContainText(
      'Last 12 months.',
    );
    // The stamps are the reference's four, from the figures read (what was given, before any fee).
    const stamps = poster.getByTestId('earnings-stamps');
    await expect(stamps).toContainText('Supporters gave');
    await expect(stamps).toContainText('before the fee');
    await expect(stamps).toContainText('Average tip');
    await expect(stamps).toContainText('Fees paid');
    await expect(stamps).toContainText('% on Pro');
    await expect(stamps).toContainText('Best month');
    // Where tips came from: the one tip came through the page, all of what was kept.
    const sources = poster.getByRole('region', {
      name: 'Where tips came from',
    });
    await expect(sources).toContainText('Your page');
    await expect(sources).toContainText('100%');
    // Pro kept more, from the tip's own recorded fee: a naira figure, never a guess.
    await expect(poster.getByTestId('earnings-prokept')).toContainText(
      /Pro kept ₦[0-9,.]+ more for you/,
    );
    // The years range covers the years that have tips.
    await poster.getByRole('button', { name: 'Years' }).click();
    await expect(poster.getByRole('button', { name: 'Years' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const years = poster.getByRole('group', { name: 'Earnings, By year' });
    await expect(years.getByRole('button')).toHaveCount(1);
    await expect(years).toContainText(String(new Date().getFullYear()));
    await expect(poster.getByTestId('earnings-sentence')).toContainText(
      'By year.',
    );
    await expect(poster.getByTestId('earnings-stamps')).toContainText(
      'Best year',
    );
    await expect(poster.getByTestId('earnings-prokept')).toContainText(
      'over the years',
    );
  });

  test('@alone pro: a new account says there is nothing in the range yet', async ({
    page,
  }, testInfo) => {
    await recipient(page, testInfo, 'pro');
    await page.goto('/dashboard/earnings');
    await expect(page.getByTestId('earnings-sentence')).toHaveText(
      'Nothing in this range yet.',
    );
    await expect(page.getByTestId('earnings-total')).toContainText('₦0');
  });

  test('@alone pro: the period card steps and switches', async ({
    page,
    browser,
  }, testInfo) => {
    const handle = await recipient(page, testInfo, 'pro');
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await page.goto('/dashboard/earnings');
    const card = page.locator('.dpe .dpe-period');
    await expect(card.getByRole('button', { name: 'Month' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(card.getByText('Received')).toBeVisible();
    await expect(
      card.getByRole('group', { name: /^Tips by day of the week/ }),
    ).toBeVisible();
    // Later is off while the period is still running.
    await expect(card.getByRole('button', { name: 'Later' })).toBeDisabled();
    await card.getByRole('button', { name: 'Year' }).click();
    await expect(card.getByRole('button', { name: 'Year' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(card.getByRole('heading', { level: 2 })).toHaveText(
      String(new Date().getFullYear()),
    );
  });

  test('@alone bar: CSV downloads', async ({ page, browser }, testInfo) => {
    const handle = await recipient(page, testInfo, 'free');
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await page.goto('/dashboard/earnings');
    const download = page.waitForEvent('download');
    await page
      .locator('.dpe')
      .getByRole('button', { name: 'Download as CSV' })
      .click();
    expect((await download).suggestedFilename()).toMatch(/^tipme-tips-/);
    await expect(
      page.locator('.dpe').getByRole('status').first(),
    ).toContainText('Downloaded.');
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await recipient(page, testInfo, 'free');
    await page.route('**/v1/me/earnings', (route) => route.fulfill(failure));
    await page.goto('/dashboard/earnings');
    const poster = page.locator('.dpe');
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

  test('@alone pro: a failed chart read says so and tries again', async ({
    page,
  }, testInfo) => {
    await recipient(page, testInfo, 'pro');
    let fail = true;
    await page.route('**/v1/me/earnings/trend?*', (route) =>
      fail ? route.fulfill(failure) : route.continue(),
    );
    await page.goto('/dashboard/earnings');
    const poster = page.locator('.dpe');
    await expect(poster.getByText('We couldn’t load the chart.')).toBeVisible();
    fail = false;
    await poster.getByRole('button', { name: 'Try again' }).click();
    await expect(
      poster.getByRole('group', { name: 'Earnings, Last 12 weeks' }),
    ).toBeVisible();
  });

  test.describe('in the dark theme', () => {
    test.use({ colorScheme: 'dark' });
    test('@alone frame: the ink scene looks the same', async ({
      page,
    }, testInfo) => {
      await recipient(page, testInfo, 'free');
      await page.goto('/dashboard/earnings');
      const main = page.locator('main.dps');
      await expect(main).toHaveAttribute('data-scene', 'ink');
      await expect(main).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    });
  });
});
