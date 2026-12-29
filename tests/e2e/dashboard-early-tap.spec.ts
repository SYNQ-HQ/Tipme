import { expect, test } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

test.setTimeout(120_000);

// 27 Dec 2026: on a slow phone, a tap on another page before the first had finished starting hid
// the whole dashboard for good. React's walk that hides the old page never met its end marker, so
// it hid everything after it too (next 16.4.6; fixed in the React that next 16.5 ships).
for (const design of ['today’s', 'redesigned'] as const)
  test(`${design} dashboard: a tap the moment the page appears opens the next page, not a blank one @mobile`, async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    if (design === 'redesigned') await redesignOn(page);
    const phone = await page.context().newCDPSession(page);
    await phone.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    // The moment differs from one opening to the next, so several.
    for (let opening = 1; opening <= 4; opening++) {
      await page.goto('/dashboard', { waitUntil: 'commit' });
      const tips = page.locator('main a[href="/dashboard/tips"]:visible');
      await tips.first().waitFor({ timeout: 20_000 });
      // In the page, so nothing waits for it to settle first.
      await tips.first().evaluate((link: HTMLElement) => link.click());
      await expect(page).toHaveURL(/\/dashboard\/tips$/, { timeout: 15_000 });
      // It went blank a moment after the address changed.
      await page.waitForTimeout(1_500);
      await expect(
        page.getByRole('heading', { level: 1 }),
        `opening ${opening}`,
      ).toBeVisible();
    }
  });
