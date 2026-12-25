import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  codeEmails,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { redesignOn } from './redesign-preview';

// Sign in, redesigned (batch 5, approved 25 Dec 2026): today's steps in the new card, with the heart
// peeking over it. The steps themselves are covered by the sign-in tests.

test.slow();

const card = (page: Page) => page.locator('.pub[data-pub="sign-in"]');
const heart = (page: Page) => card(page).locator('.pub-peek .dr-heart');

async function askForCode(page: Page, email: string) {
  await expect(page.getByRole('button', { name: 'Send my code' })).toBeEnabled({
    timeout: 15_000,
  });
  await expect(async () => {
    if (await page.getByLabel('6-digit code').isVisible()) return;
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send my code' }).click();
    await expect(page.getByLabel('6-digit code')).toBeVisible({
      timeout: 6000,
    });
  }).toPass({ timeout: 30_000 });
}

async function newestCode(page: Page, email: string) {
  let code = '';
  await expect(async () => {
    code =
      /\b(\d{6})\b/.exec((await codeEmails(page, email))[0] ?? '')?.[1] ?? '';
    expect(code).not.toBe('');
  }).toPass({ timeout: 25_000 });
  return code;
}

test('someone signs in, and the heart follows how it goes @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { email } = await signUpRecipient(page, testInfo);
  const context = await browser.newContext();
  await redesignOn(context);
  const guest = await context.newPage();
  await guest.goto('/sign-in?next=/dashboard/tips');
  await expect(
    guest.getByRole('heading', { level: 1, name: 'Sign in' }),
  ).toBeVisible();
  await expect(guest.locator('header.site-header')).toBeHidden();
  await expect(guest.locator('body > .site-footer')).toBeHidden();
  await expect(heart(guest)).toHaveAttribute('data-mood', 'glad');
  await expectAccessible(guest);
  expect(await fitsViewport(guest)).toBe(true);

  await askForCode(guest, email);
  await expect(guest.getByLabel('6-digit code')).toBeFocused();
  await expect(
    card(guest).getByText(/We sent 6 digits to .•••@/),
  ).toBeVisible();
  await expectAccessible(guest);
  const code = await newestCode(guest, email);
  await guest
    .getByLabel('6-digit code')
    .fill(code === '000000' ? '000001' : '000000');
  await guest.getByRole('button', { name: 'Continue' }).click();
  await expect(card(guest).getByText(/^That code isn’t right/)).toBeVisible();
  await expect(heart(guest)).toHaveAttribute('data-mood', 'oops');
  await expectAccessible(guest);
  expect(await fitsViewport(guest)).toBe(true);

  await guest.getByLabel('6-digit code').fill(code);
  await guest.getByRole('button', { name: 'Continue' }).click();
  await expect(guest).toHaveURL(/\/dashboard\/tips$/, { timeout: 20_000 });
  await context.close();
});

test('locked out: the words say for how long, and the heart keeps away', async ({
  page,
}) => {
  await redesignOn(page);
  const email = `lock-${randomUUID().slice(0, 8)}@redesign-signin.example`;
  await page.goto('/sign-in');
  await askForCode(page, email);
  const code = await newestCode(page, email);
  for (let n = 0; n < 5; n++) {
    await page
      .getByLabel('6-digit code')
      .fill(code === '000000' ? '000001' : '000000');
    const answered = page.waitForResponse('**/v1/auth/verify');
    await page.getByRole('button', { name: 'Continue' }).click();
    await answered;
  }
  await expect(card(page).getByText(/^Too many wrong codes/)).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
  await expectAccessible(page);
});

test('a code that ran out leaves one way on, until another is typed', async ({
  page,
}) => {
  await redesignOn(page);
  await page.route('**/v1/auth/verify', (route) =>
    route.fulfill({
      status: 400,
      json: { error: { code: 'CODE_EXPIRED', message: 'x', requestId: 'x' } },
    }),
  );
  await page.goto('/sign-in');
  await askForCode(page, `late-${randomUUID().slice(0, 8)}@redesign.example`);
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(card(page).getByText(/^That code has expired/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Send a new code' }),
  ).toHaveCount(1);
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await page.getByLabel('6-digit code').fill('123457');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
});

test('someone already signed in goes on without seeing the form', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/sign-in');
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
});

test('with the redesign off, sign in is today’s', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
