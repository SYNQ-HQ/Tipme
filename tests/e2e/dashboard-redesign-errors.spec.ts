import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned error screens (batch 7, approved 25 Dec 2026). They read the switch through
// app/api/poster-switch, which honours the same preview cookie.

const screen = (page: Page) => page.locator('.pub');
const heart = (page: Page) => screen(page).locator('.dr-heart');
const title = (page: Page, name: string) =>
  expect(screen(page).getByRole('heading', { level: 1, name })).toBeVisible();
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}
const CALM =
  'If you were sending a tip, nothing was charged without your confirmation.';

test('a page that didn’t load: calm, no heart, and a reference when there is one @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await page.goto('/dev/crash');
  await title(page, 'This page didn’t load');
  await expect(screen(page).getByText(CALM)).toBeVisible();
  await expect(screen(page).getByText(/^Reference: \S+/)).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(
    screen(page).getByRole('link', { name: 'Go to TipMe' }),
  ).toHaveAttribute('href', '/');
  await sound(page);

  await page.goto('/dev/crash/browser');
  await title(page, 'This page didn’t load');
  await expect(
    screen(page).getByRole('button', { name: 'Try again' }),
  ).toBeVisible();
  await expect(screen(page).getByText(/^Reference/)).toHaveCount(0);
});

test('a person’s page has the heart; the whole site has only the way back @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await page.goto('/dev/error-screens?kind=person');
  await title(page, 'Let’s try that again');
  await expect(
    screen(page).getByText(/No tip has been sent, so nothing is lost\.$/),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await sound(page);

  await page.goto('/dev/error-screens?kind=global');
  await title(page, 'Something went wrong on our side');
  await expect(screen(page).getByText(CALM)).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
  await expect(screen(page).getByRole('link')).toHaveCount(0);
  await expect(
    screen(page).getByRole('button', { name: 'Try again' }),
  ).toBeVisible();
  await sound(page);
});

test('with the switch off, or unreadable, the screen is today’s', async ({
  page,
}) => {
  await page.goto('/dev/crash');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This page didn’t load.',
  );
  await redesignOn(page);
  await page.route('**/api/poster-switch', (route) => route.abort());
  const asked = page.waitForEvent('requestfailed');
  await page.goto('/dev/crash');
  await asked;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This page didn’t load.',
  );
  await expect(screen(page)).toHaveCount(0);
});
