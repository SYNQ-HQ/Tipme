import { expect, test, type Page } from '@playwright/test';
import { identity, signInWithEmail } from './helpers';

// Home is the landing page and its look is changing (owner, 12 Dec 2026: no look, layout or motion
// tests on it). What stays is what a person does there: a name typed on Home reaches sign-up.

const claim = (page: Page) => page.locator('form#claim');
const handle = (page: Page) => claim(page).locator('#handle');

test('the handle typed on Home is waiting, lowercased, at the handle step of sign-up', async ({
  page,
}, testInfo) => {
  const who = identity(testInfo);
  // Capitals typed on Home: the form lowercases them, as the handle rule requires.
  await page.goto('/');
  // Typed before hydration, the name would be replaced by the hydrated (empty) field.
  await expect(claim(page)).toHaveAttribute('data-ready', 'true');
  await handle(page).fill(who.handle.toUpperCase());
  await claim(page).getByRole('button', { name: 'Claim it' }).click();
  await expect(page).toHaveURL(/\/sign-up\?handle=/);
  // Through the email and the code (the handle must survive both) to the handle step.
  await signInWithEmail(page, who.email, page.url());
  const field = page.getByLabel('Username');
  await expect(field).toHaveValue(who.handle);
  await expect(page.getByText(`@${who.handle} is available`)).toBeVisible();
  // Still editable.
  await field.fill(`${who.handle}_x`);
  await expect(field).toHaveValue(`${who.handle}_x`);
});

test('a handle in the sign-up link that breaks the handle rule prefills nothing', async ({
  page,
}, testInfo) => {
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, '/sign-up?handle=not%20a-handle!');
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByLabel('Username')).toHaveValue('');
});
