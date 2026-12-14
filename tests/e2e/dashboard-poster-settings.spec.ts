import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { setPosterSwitch } from './poster-switch';

// Fix batch C (owner, 14 Dec 2026): the poster Settings' "On this device" choices, kept in this
// browser. Money moments can be turned off; the cursor is Heart or Normal; the wipe and the heart
// run on calm screens like Settings too. Reduced motion, lite and touch still turn the effects off.
//
// @alone: the switch changes /dashboard for every account on the lane. The automated browser is
// lite and the lane reduces motion, so the effect tests open with ?lite=0 and motion allowed. The
// @alone run has one worker, so the tests run one after another; each stands on its own.

test.describe('poster Settings, this device', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  const device = (page: Page) =>
    page.getByRole('region', { name: 'On this device' });
  const cursorOf = (page: Page) =>
    page.locator('main.dps').evaluate((el) => getComputedStyle(el).cursor);

  async function openSettings(page: Page, query = '') {
    await page.goto(`/dashboard/settings${query}`);
    await expect(device(page)).toBeVisible({ timeout: 20_000 });
  }

  test('@alone moments: turned off, a new tip plays no moment', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    await openSettings(page);
    const moments = device(page).getByRole('checkbox', {
      name: 'Money moments',
    });
    await expect(moments).toBeChecked();
    await moments.uncheck();
    await page.goto('/dashboard');
    const balance = page.locator('.dp').getByTestId('balance');
    await expect(balance).toBeVisible({ timeout: 20_000 });
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    // The live signal re-reads Home: the tip is listed, and still no moment.
    await expect(page.locator('.dp-trow')).toHaveCount(1, { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await expect(
      page.getByRole('dialog', { name: 'You got tipped.' }),
    ).toHaveCount(0);
  });

  test('@alone cursor: Normal takes the heart away at once; Heart brings it back', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signUpRecipient(page, testInfo);
    await openSettings(page, '?lite=0');
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
    const cursor = device(page).getByRole('group', { name: 'Cursor' });
    await expect(cursor.getByRole('radio', { name: 'Heart' })).toBeChecked();
    await cursor.getByRole('radio', { name: 'Normal' }).check();
    await expect.poll(() => cursorOf(page)).not.toContain('data:image');
    // Nothing in the dashboard keeps the heart: the links and buttons are the system's too.
    const link = page.locator('.dps-tabs a').first();
    expect(
      await link.evaluate((el) => getComputedStyle(el).cursor),
    ).not.toContain('data:image');
    await cursor.getByRole('radio', { name: 'Heart' }).check();
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
  });

  test('@alone calm screens: the heart and the wipe run on Settings', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/settings?lite=0');
    // Today's Settings switches (the Emails card), not only the new ones.
    const emails = page.locator('#emails');
    await expect(emails).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
    // Every switch row and switch takes the black heart, as links and buttons do; never the text
    // bar that fields get.
    const row = emails.locator('.tip-remember').first();
    expect(await row.evaluate((el) => getComputedStyle(el).cursor)).toContain(
      '0b0b0b',
    );
    const box = emails.getByRole('checkbox').first();
    expect(await box.evaluate((el) => getComputedStyle(el).cursor)).toContain(
      '0b0b0b',
    );
    await page.evaluate(() => {
      const w = window as unknown as { __wiped: boolean };
      w.__wiped = false;
      new MutationObserver(() => {
        if (document.querySelector('.dps-wipe')) w.__wiped = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/, { timeout: 15_000 });
    expect(
      await page.evaluate(
        () => (window as unknown as { __wiped: boolean }).__wiped,
      ),
    ).toBe(true);
  });

  test('@alone the choices survive a reload', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await openSettings(page);
    await device(page)
      .getByRole('checkbox', { name: 'Money moments' })
      .uncheck();
    await device(page)
      .getByRole('group', { name: 'Cursor' })
      .getByRole('radio', { name: 'Normal' })
      .check();
    await page.reload();
    await expect(device(page)).toBeVisible({ timeout: 20_000 });
    await expect(
      device(page).getByRole('checkbox', { name: 'Money moments' }),
    ).not.toBeChecked();
    await expect(
      device(page)
        .getByRole('group', { name: 'Cursor' })
        .getByRole('radio', { name: 'Normal' }),
    ).toBeChecked();
  });

  test('@alone targets: each choice is at least 44px tall', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpRecipient(page, testInfo);
    await openSettings(page);
    const rows = device(page).locator('label');
    await expect(rows).toHaveCount(3);
    for (const box of await rows.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    ))
      expect(box).toBeGreaterThanOrEqual(44);
  });
});
