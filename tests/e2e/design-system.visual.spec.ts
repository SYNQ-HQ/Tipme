import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/design-system');
  await page.evaluate(() => document.fonts.ready);
});

test('design authority exposes every governed specimen region', async ({
  page,
}) => {
  for (const region of [
    'type-specimen',
    'material-specimen',
    'control-specimen',
    'symbol-specimen',
    'motion-specimen',
    'responsive-specimen',
  ]) {
    await expect(page.getByTestId(region)).toBeVisible();
  }
});

// The baselines are Chromium's pixels; WebKit draws text differently, so a comparison there says
// nothing. The specimen test above still runs in WebKit.
const CHROMIUM_BASELINES =
  'Screenshot baselines are Chromium’s; WebKit draws text differently';

test('design authority is deterministic at desktop', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', CHROMIUM_BASELINES);
  await expect(page).toHaveScreenshot('design-system-desktop.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});

test('design authority is deterministic at mobile @mobile', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', CHROMIUM_BASELINES);
  await expect(page).toHaveScreenshot('design-system-mobile.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});
