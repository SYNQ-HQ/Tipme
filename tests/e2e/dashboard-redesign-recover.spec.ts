import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { answer, heart } from './redesign-join';
import { redesignOn } from './redesign-preview';

// Getting back in, and the reset link, redesigned (batch 5, approved 25 Dec 2026). The real recovery
// and the real reset are covered by recovery.spec.ts and account-reset.spec.ts, which share these
// pages' logic; here each screen is reached by answering the API.

test.slow();

const TOKEN = 'e2eposterresettokenAAAAAAAAAAAAAAAAAAAAAAAA'.slice(0, 43);
const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
/** Read well, and nothing off the side. */
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}

test('someone without their email moves their account @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await page.goto('/recover');
  await title(page, 'Can’t get into your email?');
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await sound(page);
  const recovery = '/v1/auth/email-recovery';
  await answer(page, `${recovery}/start`, { data: {} });
  await page.getByLabel('Your sign-in email').fill('ada@example.com');
  await page.getByRole('button', { name: 'Send recovery code' }).click();

  await title(page, 'Check your recovery email');
  await expect(page.getByLabel('6-digit code')).toBeFocused();
  await expect(
    page.getByText(/^If that email matches an account/),
  ).toBeVisible();
  await answer(page, `${recovery}/propose`, {
    status: 400,
    error: 'CODE_INVALID',
  });
  await page.getByLabel('6-digit code').fill('204816');
  await page.getByLabel('Your new sign-in email').fill('new@example.com');
  const send = page.getByRole('button', {
    name: 'Send a code to my new email',
  });
  await send.click();
  await expect(page.getByText(/^That code isn’t right/)).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'oops');
  await sound(page);

  // An address that has had too many codes is a stop: no face there.
  await page.unroute((url) => url.pathname === `${recovery}/propose`);
  await page.unrouteAll();
  await answer(page, `${recovery}/propose`, {
    status: 429,
    error: 'TOO_MANY_CODES',
  });
  await send.click();
  await expect(
    page.getByText(/^That address can’t get a code right now/),
  ).toBeVisible();
  await expect(heart(page)).toHaveCount(0);

  await page.unrouteAll();
  await answer(page, `${recovery}/propose`, { data: {} });
  await answer(page, `${recovery}/confirm`, {
    data: { effectiveAt: '2026-12-26T14:10:00.000Z' },
  });
  await send.click();
  await title(page, 'Check your new email');
  await page.getByLabel('Code sent to your new email').fill('204816');
  await page.getByRole('button', { name: 'Move my account' }).click();
  await title(page, 'Your account moves in 24 hours');
  await expect(
    page.getByText(/^From 26 December, 15:10, sign in/),
  ).toBeVisible();
  await sound(page);
});

test('a code from support asks for both addresses', async ({ page }) => {
  await redesignOn(page);
  await page.goto('/recover');
  await page
    .getByRole('button', { name: 'I have a code from support' })
    .click();
  await title(page, 'Enter the code from support');
  await expect(page.getByLabel('Your old sign-in email')).toBeFocused();
  await expect(page.getByLabel('Your new sign-in email')).toBeVisible();
  await sound(page);
});

const PREVIEW = '/v1/me/account-reset/preview';
async function openReset(
  page: Page,
  reply: Parameters<typeof answer>[2],
): Promise<void> {
  await page.unrouteAll();
  await answer(page, PREVIEW, reply);
  await page.goto('about:blank');
  await page.goto(`/account/reset#r=${TOKEN}`);
}
const OPEN = {
  data: { state: 'open', handle: 'adaeze', paymentSetup: 'keep' },
};

test('the reset question: both lists, no heart, and nothing until they press @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await openReset(page, OPEN);
  await title(page, 'Reset your page?');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(heart(page)).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: 'This clears' }).getByRole('listitem'),
  ).toHaveCount(5);
  await expect(
    page
      .getByRole('list', { name: 'This keeps' })
      .getByRole('listitem')
      .first(),
  ).toHaveText('Your sign-in');
  await expect(page.getByText('This can’t be undone')).toBeVisible();
  await sound(page);

  // A confirm that failed, with the link still open: nothing changed.
  await answer(page, '/v1/me/account-reset/confirm', {
    status: 500,
    error: 'INTERNAL_ERROR',
  });
  await page.getByRole('button', { name: 'Reset my page' }).click();
  await expect(
    page.getByRole('alert').getByText('Nothing changed'),
  ).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
  await sound(page);

  await answer(page, '/v1/me/account-reset/decline', {
    data: { state: 'declined' },
  });
  await page.getByRole('button', { name: 'Don’t reset' }).click();
  await title(page, 'Nothing on your page changed');
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
});

test('every other end of a reset link', async ({ page }) => {
  await redesignOn(page);
  await openReset(page, OPEN);
  await answer(page, '/v1/me/account-reset/confirm', {
    data: { state: 'done' },
  });
  await page.getByRole('button', { name: 'Reset my page' }).click();
  await title(page, 'Your page is ready to set up again');
  await expect(
    page.getByRole('link', { name: 'Set up my page' }),
  ).toHaveAttribute('href', '/dashboard');
  await sound(page);

  const ends: [Parameters<typeof answer>[2], string, string | null][] = [
    [{ data: { state: 'expired' } }, 'This link has expired', 'wonder'],
    [{ data: { state: 'cancelled' } }, 'This reset was cancelled', 'glad'],
    [{ data: { state: 'invalid' } }, 'This link doesn’t work', 'wonder'],
    // Money on its way, a hold or a paused page: no face.
    [
      { data: { ...OPEN.data, refusal: 'PAYOUT_IN_PROGRESS' } },
      'We can’t reset your page yet',
      null,
    ],
    [
      { status: 429, error: 'RATE_LIMITED' },
      'We couldn’t check your link',
      null,
    ],
    [{ status: 401, error: 'UNAUTHENTICATED' }, 'Reset your page?', 'glad'],
  ];
  for (const [reply, words, mood] of ends) {
    await openReset(page, reply);
    await title(page, words);
    if (mood) await expect(heart(page)).toHaveAttribute('data-mood', mood);
    else await expect(heart(page)).toHaveCount(0);
    await sound(page);
  }
});

test('with the redesign off, both pages are today’s', async ({ page }) => {
  for (const path of ['/recover', `/account/reset#r=${TOKEN}`]) {
    await page.goto(path);
    await expect(page.locator('main.auth-page')).toBeVisible();
    await expect(page.locator('.pub')).toHaveCount(0);
  }
});
