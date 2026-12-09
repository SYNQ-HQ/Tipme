import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/@ada');
  await page.evaluate(() => document.fonts.ready);
});

// The cover leads; the photo overlaps its lower edge and the tipping panel its lower right.
test('public profile has the cover-led overlapping composition', async ({
  page,
}) => {
  const box = async (selector: string) => {
    // boundingBox() does not wait for visibility; measure only rendered elements.
    await expect(page.locator(selector)).toBeVisible();
    const found = await page.locator(selector).boundingBox();
    if (!found) throw new Error(`${selector} is not rendered`);
    return found;
  };
  const cover = await box('[data-profile-cover]');
  const photo = await box('.profile-photo');
  const panel = await box('[data-tip-panel]');
  const bottom = cover.y + cover.height;

  expect(photo.y).toBeLessThan(bottom);
  expect(photo.y + photo.height).toBeGreaterThan(bottom);
  expect(photo.x).toBeLessThan(cover.x + cover.width / 2);
  expect(panel.y).toBeLessThan(bottom);
  expect(panel.x).toBeGreaterThan(cover.x + cover.width / 2);
  expect(panel.x + panel.width).toBeLessThanOrEqual(cover.x + cover.width + 1);
});

test('public profile photo falls back to initials when loading fails', async ({
  browser,
  page,
}) => {
  // A fresh context: WebKit reloads the photo from its memory cache, so a reload never fails it.
  const context = await browser.newContext();
  try {
    const fresh = await context.newPage();
    await fresh.route('**/_next/image**', (route) => route.abort());
    await fresh.goto(page.url());
    await fresh.getByRole('heading', { level: 1 }).waitFor();
    await expect(fresh.locator('.profile-photo')).toHaveText('AO');
  } finally {
    await context.close();
  }
});

// The baselines are Chromium's pixels; WebKit draws text differently, so a comparison there says
// nothing. The layout tests above still run in WebKit.
const CHROMIUM_BASELINES =
  'Screenshot baselines are Chromium’s; WebKit draws text differently';

test('public profile visual desktop', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', CHROMIUM_BASELINES);
  await expect(page).toHaveScreenshot('profile-desktop.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});

test('public profile visual mobile @mobile', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', CHROMIUM_BASELINES);
  await expect(page).toHaveScreenshot('profile-mobile.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});
