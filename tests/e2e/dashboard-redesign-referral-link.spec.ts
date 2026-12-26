import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// A referral link passed through, redesigned (batch 7, approved 25 Dec 2026). The visit, the device
// script and the move on are today's (ReferralVisit), which referrals.spec.ts covers.

/** The welcome on screen: while the page streams, a hidden copy can sit beside it. */
const hello = (page: Page) => page.locator('.pub-hello:visible');

/** Holds the visit open, so the page can be looked at. */
async function hold(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/v1/referrals/config', async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  return () => release();
}

test('a welcome, then on to where the link points; the same for any code @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  const said: string[] = [];
  for (const code of ['NOSUCHCODE', 'ANOTHERCODE']) {
    const release = await hold(page);
    await page.goto(`/r/${code}?next=/pro`);
    await expect(
      hello(page).getByRole('heading', { level: 1, name: 'Welcome to TipMe' }),
    ).toBeVisible();
    await expect(page.locator('.site-header')).toBeHidden();
    await expect(hello(page).getByRole('link')).toHaveCount(0);
    said.push(await hello(page).innerText());
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    release();
    await page.waitForURL(`${WEB_ORIGIN}/pro`);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  expect(said[0]).toBe(said[1]);
});

test('with the switch off, the line is today’s', async ({ page }) => {
  const release = await hold(page);
  await page.goto('/r/NOSUCHCODE?next=/pro');
  // While the page streams in, its hidden copy sits beside the one on the screen for a moment.
  await expect(
    page.locator('main.referral-visit').filter({ visible: true }),
  ).toContainText('Taking you to TipMe…');
  await expect(page.locator('.pub')).toHaveCount(0);
  release();
  await page.waitForURL(`${WEB_ORIGIN}/pro`);
});
