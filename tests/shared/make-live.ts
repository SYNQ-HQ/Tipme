import { expect, type Page } from '@playwright/test';

/**
 * Puts the signed-in person's own page live from Settings, on whichever dashboard they are shown:
 * the redesigned one has a switch where the one before it has a button. The release check runs on
 * staging, where `dashboard_redesign` may be on or off (it hung there on 26 Dec 2026, switched on).
 */
export async function makePageLive(page: Page) {
  // The redesigned Settings opens a part of itself for this address; the old one scrolls to it.
  await page.goto('/dashboard/settings#page');
  await turnPageOn(page);
}

/** The press itself, on Settings already open. */
export async function turnPageOn(page: Page) {
  await page
    .getByRole('button', { name: 'Make my page live' })
    .or(page.getByRole('switch', { name: 'People can open my page' }))
    // The redesigned Settings has both while the page is off: either turns it on.
    .first()
    .click();
  // The redesigned one says so twice: beside the switch and in a short message.
  await expect(page.getByText(/^Your page is live/).first()).toBeVisible();
}
