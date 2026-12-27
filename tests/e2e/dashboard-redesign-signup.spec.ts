import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  expectAccessible,
  fitsViewport,
  identity,
  signInWithEmail,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { answer, heart, joinWithEmail } from './redesign-join';
import { redesignOn } from './redesign-preview';

// Sign up, redesigned (batch 5, approved 25 Dec 2026): today's steps in the new card. What each step
// sends is covered by the sign-up tests; here, that every step is there and says what it should.

test.slow();

const CLAIM = 'ABCDEFGHIJKLMNOPQRSTUVWX';
const claimed = (page: Page) => page.waitForURL(/\/dashboard\/welcome$/);
const username = (page: Page) => page.getByLabel('Username');

test('someone picks “Get tipped” and claims a username @mobile', async ({
  page,
}, testInfo) => {
  await redesignOn(page);
  const who = identity(testInfo);
  await page.goto('/sign-up');
  const pick = page.getByRole('radiogroup', {
    name: 'What brings you to TipMe?',
  });
  await expect(pick).toBeVisible();
  await expect(page.locator('header.site-header')).toBeHidden();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByText('Choose one. You can add the other later.'),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  await pick.getByRole('radio', { name: /Get tipped/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByRole('heading', { name: 'Start with your email' }),
  ).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
  const steps = page.getByRole('list', { name: 'Creating your page' });
  await expect(steps.getByRole('listitem')).toHaveCount(4);
  await expect(steps.locator('[aria-current="step"]')).toHaveText('Your email');
  await expectAccessible(page);
  await joinWithEmail(page, who.email);

  await expect(username(page)).toBeFocused();
  await username(page).fill('ad');
  await expect(page.getByText(/^Use 3–30 letters/)).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await expectAccessible(page);
  await username(page).fill(who.handle);
  await expect(
    page.getByText(`@${who.handle} is yours if you want it.`),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await page.getByRole('button', { name: `Claim @${who.handle}` }).click();
  await claimed(page);
});

test('a username from the home page is kept, and a check that fails says so', async ({
  page,
}, testInfo) => {
  await redesignOn(page);
  const who = identity(testInfo);
  await page.goto(`/sign-up?handle=${who.handle}`);
  await expect(
    page.getByRole('heading', { name: `Get @${who.handle}` }),
  ).toBeVisible();
  await joinWithEmail(page, who.email);
  await expect(username(page)).toHaveValue(who.handle);
  await expect(
    page.getByRole('button', { name: `Claim @${who.handle}` }),
  ).toBeEnabled();
  await page.route('**/v1/handles/*/availability', (route) => route.abort());
  await username(page).fill(`${who.handle.slice(0, 20)}x`);
  await expect(page.getByText(/^We couldn’t check that name/)).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'oops');
  await expect(
    page.getByRole('button', { name: 'Claim username' }),
  ).toBeDisabled();
});

test('a business signs up in four steps', async ({ page }, testInfo) => {
  await redesignOn(page);
  const who = identity(testInfo);
  const slug = `suya-${randomUUID().slice(0, 8)}`;
  await page.goto('/sign-up?for=business');
  await expect(
    page.getByRole('heading', { name: 'Your business on TipMe' }),
  ).toBeVisible();
  await joinWithEmail(page, who.email);

  await expect(page.getByLabel('Business name')).toBeFocused();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter your business’s name.')).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await page.getByLabel('Business name').fill('Tunde’s Suya Spot');
  await expect(page.getByLabel('Link')).toHaveValue(/^tunde/);
  await page.getByLabel('Link').fill(slug);
  await page.getByLabel('Logo, if you have one').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(page.getByText(/^logo\.png\./)).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Place name').fill('Allen Avenue');
  await page.getByLabel('Link').fill('allen');
  await page.getByLabel('Street address').fill('14 Allen Avenue, Ikeja');
  // Back keeps what was typed.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Business name')).toHaveValue(
    'Tunde’s Suya Spot',
  );
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Place name')).toHaveValue('Allen Avenue');
  await page.getByLabel('Your name').fill('Tunde Bakare');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await page.getByRole('button', { name: 'Send to TipMe' }).click();
  await page.waitForURL(/\/dashboard\/business\?business=[0-9a-f-]{36}$/);
});

test('an invite link shows its code; without one the field opens on a press', async ({
  page,
  browser,
}, testInfo) => {
  const context = await browser.newContext();
  const inviter = identity(testInfo);
  await signInWithEmail(await context.newPage(), inviter.email);
  await context.close();
  const code = `E${randomUUID().replace(/-/g, '').slice(0, 7).toUpperCase()}`;
  await sql(
    `INSERT INTO referral_codes (id, code, user_id, custom)
       SELECT gen_random_uuid(), $1, id, true FROM users WHERE lower(email) = lower($2)`,
    [code, inviter.email],
  );
  await redesignOn(page);
  await page.goto('/sign-up?handle=somebody');
  await page.getByRole('button', { name: 'Have an invite code?' }).click();
  await expect(page.getByLabel('Invite code')).toBeFocused();
  await expectAccessible(page);

  // The link asks first, and saves nothing until Yes.
  await page.goto(`/r/${code}`);
  await page.getByRole('button', { name: 'Yes, remember it' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto('/sign-up?handle=somebody');
  await expect(page.getByText(`Invite code: ${code}`)).toBeVisible();
  await expect(page.getByLabel('Invite code')).toBeHidden();
});

test('a claim link: signed out, used, too many tries @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await page.goto('/sign-in');
  const preview = '/v1/handles/claim-link/preview';
  await answer(page, preview, {
    data: {
      state: 'open',
      name: 'examplebrand',
      expiresAt: '2026-12-31T12:00:00.000Z',
    },
  });
  await page.goto(`/sign-up/claim#claim=${CLAIM}`);
  await expect(
    page.getByRole('heading', { name: '@examplebrand is waiting for you' }),
  ).toBeVisible();
  await expect(page.getByText(/until 31 December 2026\./)).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  await page.unrouteAll();
  await answer(page, preview, { data: { state: 'used' } });
  await page.goto('about:blank');
  await page.goto(`/sign-up/claim#claim=${CLAIM}`).catch(() => {});
  await expect(
    page.getByRole('heading', { name: 'This link has been used' }),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await expect(
    page.getByRole('link', { name: 'Create a page' }),
  ).toHaveAttribute('href', '/sign-up');
  await expectAccessible(page);

  await page.unrouteAll();
  await answer(page, preview, { status: 429, error: 'RATE_LIMITED' });
  await page.goto('about:blank');
  await page.goto(`/sign-up/claim#claim=${CLAIM}`).catch(() => {});
  await expect(
    page.getByRole('heading', { name: 'Too many tries from here' }),
  ).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
});

test('a claim link, signed in: it says what changes, then that it is theirs', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await answer(page, '/v1/handles/claim-link/preview', {
    data: {
      state: 'open',
      name: 'examplebrand',
      expiresAt: '2026-12-31T12:00:00.000Z',
    },
  });
  await page.goto(`/sign-up/claim#claim=${CLAIM}`);
  await expect(
    page.getByText(
      `Your username changes from @${who.handle} to @examplebrand.`,
    ),
  ).toBeVisible();
  const claim = '/v1/me/username-claim';
  await answer(page, claim, { status: 409, error: 'HANDOVER_ACCOUNT_CHANGED' });
  await page.getByRole('button', { name: 'Claim @examplebrand' }).click();
  await expect(page.getByRole('alert').getByText('Not claimed')).toBeVisible();
  await expect(heart(page)).toHaveCount(0);
  await expectAccessible(page);
  await page.unroute((url) => url.pathname === claim);
  await answer(page, claim, {
    data: { handle: 'examplebrand', previous: who.handle, created: false },
  });
  await page.getByRole('button', { name: 'Claim @examplebrand' }).click();
  await expect(
    page.getByRole('heading', { name: '@examplebrand is yours' }),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
  await expectAccessible(page);
});

test('with the redesign off, sign up is today’s', async ({ page }) => {
  await page.goto('/sign-up');
  await expect(
    page.getByRole('radio', { name: /^For businesses/ }),
  ).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
  await page.goto('/sign-up/claim#claim=NOTACODE');
  await expect(
    page.getByRole('heading', { name: 'We don’t recognise this link' }),
  ).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
