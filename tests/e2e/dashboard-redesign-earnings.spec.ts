import { expect, test, type Browser, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Earnings behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures.

type Info = Parameters<typeof signUpRecipient>[1];

async function earner(
  page: Page,
  testInfo: Info,
  plan: 'free' | 'pro',
  browser?: Browser,
) {
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(`UPDATE profiles SET plan = $2 WHERE handle_lower = $1`, [
    handle,
    plan,
  ]);
  if (browser) await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await redesignOn(page);
  return handle;
}

const failure = {
  status: 500,
  json: { error: { code: 'INTERNAL', message: 'No' } },
} as const;

test('Earnings starts with the first tip', async ({ page }, testInfo) => {
  await earner(page, testInfo, 'pro');
  await page.goto('/dashboard/earnings');
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(
    page.getByText('Your earnings start with your first tip'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0);
});

test('Pro: the range, its figures, one period, and the file @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await earner(page, testInfo, 'pro', browser);
  await page.goto('/dashboard/earnings');
  await expect(page.getByTestId('earnings-total')).toContainText(/₦[1-9]/);
  await expect(page.getByTestId('earnings-from')).toHaveText(
    'You kept this from 1 tip in the last 12 weeks, after TipMe’s fee',
  );
  const tiles = page.getByTestId('earnings-tiles');
  await expect(tiles).toContainText('Supporters gave');
  await expect(tiles).toContainText(/TipMe’s fee, \d+%/);
  await expect(tiles).toContainText('This week');

  await page
    .getByRole('group', { name: 'Range' })
    .getByRole('button', { name: 'Months' })
    .click();
  await expect(page.getByTestId('earnings-from')).toContainText(
    'in the last 12 months',
  );
  await expect(tiles).toContainText('Best month');

  const period = page.getByRole('region', { name: 'One week, month or year' });
  await expect(period.getByRole('heading', { level: 2 })).toHaveText(
    /^Week of .* so far$/,
  );
  await expect(period.getByRole('button', { name: 'Later' })).toBeDisabled();
  // The button pressed keeps the keyboard while the next week is read.
  const earlier = period.getByRole('button', { name: 'Earlier' });
  if (await earlier.isEnabled()) {
    await earlier.click();
    await expect(period.getByRole('heading', { level: 2 })).not.toHaveText(
      /so far|Loading/,
    );
    await expect(earlier).toBeFocused();
  }
  await period.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(period.getByRole('heading', { level: 2 })).toHaveText(
    /^[A-Z][a-z]+ \d{4} so far$/,
  );
  await expect(page.getByTestId('earnings-period')).toContainText(
    'Not enough tips yet',
  );

  await expect(
    page.getByRole('region', { name: 'Where tips came from' }),
  ).toContainText('Your page100%');
  await expect(page.getByTestId('earnings-plan')).toContainText(
    /Pro kept ₦[\d,.]+ more for you/,
  );
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^tipme-tips-.*\.csv$/);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('Free: all time, where tips came from, and what Pro adds', async ({
  page,
  browser,
}, testInfo) => {
  await earner(page, testInfo, 'free', browser);
  await page.goto('/dashboard/earnings');
  await expect(page.getByTestId('earnings-from')).toHaveText(
    'You kept this from 1 tip, all time, after TipMe’s fee',
  );
  await expect(page.getByRole('group', { name: 'Range' })).toHaveCount(0);
  await expect(
    page.getByRole('img', { name: 'An example chart, not your tips' }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Where tips came from' }),
  ).toContainText('100%');
  const plan = page.getByTestId('earnings-plan');
  await expect(plan).toContainText(/On Pro you’d have kept ₦[\d,.]+ more/);
  await expect(plan.getByRole('link', { name: 'See Pro' })).toHaveAttribute(
    'href',
    '/dashboard/settings#plan',
  );
});

test('hidden amounts are nowhere on Earnings', async ({
  page,
  browser,
}, testInfo) => {
  await earner(page, testInfo, 'pro', browser);
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto('/dashboard/earnings');
  await expect(page.getByTestId('earnings-total')).toContainText(
    'Amount hidden',
  );
  await expect(page.getByTestId('earnings-period')).toBeVisible();
  for (const part of [
    page.getByTestId('earnings-total'),
    page.getByTestId('earnings-tiles'),
    page.getByTestId('earnings-period'),
    page.getByTestId('earnings-plan').getByRole('heading'),
  ])
    await expect(part).not.toContainText(/₦\s?\d/);
  await expect(
    page.getByRole('img', { name: /^What you kept over/ }),
  ).toHaveAccessibleName(/Amounts hidden$/);
});

test('a part that fails says so and leaves the rest; Try again brings it back', async ({
  page,
  browser,
}, testInfo) => {
  await earner(page, testInfo, 'pro', browser);
  const broken = new Set(['trend', 'period']);
  await page.route('**/v1/me/earnings/*', (route) => {
    const part = new URL(route.request().url()).pathname.split('/').at(-1);
    return part && broken.has(part) ? route.fulfill(failure) : route.continue();
  });
  await page.goto('/dashboard/earnings');
  await expect(page.getByText('We couldn’t load the chart.')).toBeVisible();
  // The figures still give the total.
  await expect(page.getByTestId('earnings-total')).toContainText(/₦[1-9]/);
  const period = page.getByRole('region', { name: 'One week, month or year' });
  await expect(period).toContainText('We couldn’t load this period.');

  broken.clear();
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(
    page.getByRole('img', { name: /^What you kept over/ }),
  ).toBeVisible();
  await period.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('earnings-period')).toBeVisible();

  // A range that can't be read never shows under the last one's figures.
  broken.add('trend').add('figures');
  await page
    .getByRole('group', { name: 'Range' })
    .getByRole('button', { name: 'Years' })
    .click();
  await expect(page.getByText('We couldn’t load this range.')).toBeVisible();
  await expect(page.getByTestId('earnings-total')).toHaveCount(0);
});
