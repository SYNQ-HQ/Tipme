import { expect, type Page } from '@playwright/test';

/**
 * Asks for a sign-in code on a sign-in or sign-up page that is already open, on whichever design it
 * is shown in: the redesigned pages (`public_redesign`) say "Email" and "Send my code" where the ones
 * before them say "Email address" and "Send code". The release check runs on staging, where the
 * switch may be on or off (its sign-in failed on 26 Dec 2026, switched on).
 */
export async function askForCode(page: Page, email: string) {
  // With the business_signup switch on, /sign-up first asks "What brings you to TipMe?". This takes
  // the personal path, "Get tipped".
  const emailField = page.getByLabel(/^Email( address)?$/);
  const fork = page.getByRole('radiogroup', {
    name: 'What brings you to TipMe?',
  });
  await expect(emailField.or(fork)).toBeVisible();
  if (await fork.isVisible()) {
    await fork.getByRole('radio', { name: /^Get tipped/ }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  // The button can't be pressed until the page runs, and an email typed before that is lost.
  const send = page.getByRole('button', { name: /^Send (my )?code$/ });
  await expect(send).toBeEnabled({ timeout: 15_000 });
  await emailField.fill(email);
  await send.click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
}
