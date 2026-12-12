import { expect, test, type Page } from '@playwright/test';
import {
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
} from '../../packages/contracts/src/studio-templates';

// Every test here compares pixels with Chromium's baselines; WebKit draws text differently, so a
// comparison there says nothing. Studio pages still run in WebKit in the other studio specs.
test.skip(
  ({ browserName }) => browserName === 'webkit',
  'Screenshot baselines are Chromium’s; WebKit draws text differently',
);

/**
 * The header logo and "Powered by tipme" draw the same two mask PNGs at two sizes (40 and 14 px
 * tall), and the small one's pixels depend on whether the big one was drawn first: a race, so two
 * runs gave two images. Call before `goto`: it holds the header logo back. Call what it returns
 * once the page has settled: a capture draws the small logo (if the page has one), then the header
 * logo comes back, so every run draws them in the same order.
 */
async function drawSmallLogoFirst(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const hold = new CSSStyleSheet();
    hold.replaceSync('.site-header .brand__mark { visibility: hidden; }');
    document.adoptedStyleSheets = [hold];
  });
  return async () => {
    const mark = await page.locator('.studio-powered__mark').boundingBox();
    if (mark) await page.screenshot({ clip: mark, fullPage: true });
    await page.evaluate(() => {
      document.adoptedStyleSheets = [];
    });
  };
}

// Each new style's lab example at a phone and a wide desktop, light (spec 2026-11-17-page-studio-
// styles §14.4). Linux CI is the authority for these images: the Linux baselines come only from a
// CI run's artifacts. The Darwin copies are for local runs (as profile.visual).
const SHOTS = [
  ['clear', 390],
  ['clear', 1440],
  ['journal', 390],
  ['journal', 1440],
  ['linen', 390],
  ['linen', 1440],
  ['stage', 390],
  ['stage', 1440],
  ['horizon', 390],
  ['horizon', 1440],
  ['signboard', 390],
  ['signboard', 1440],
  ['sprint', 390],
  ['sprint', 1440],
  ['tiles', 390],
  ['tiles', 1440],
] as const;

for (const [style, width] of SHOTS)
  test(`${style[0]!.toUpperCase()}${style.slice(1)} at ${width} light`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/dev/studio-lab?style=${style}&mode=light`);
    await page.locator('.studio[data-style]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    // The tip form has started and its observer has placed the phone's bar (data-bar).
    await page
      .locator('form[data-skin][data-bar]')
      .waitFor({ state: 'attached' });
    // Photos are generated SVGs; wait for every one in view so the capture is stable.
    await page.waitForFunction(() =>
      [...document.images].every((i) => i.loading === 'lazy' || i.complete),
    );
    await expect(page).toHaveScreenshot(`studio-${style}-${width}-light.png`, {
      animations: 'disabled',
      caret: 'hide',
      fullPage: true,
    });
  });

// Classic's choices (PR 2b, §9.1): today's page in dark, with an accent and blocks.
test('Classic at 390 dark with an accent and blocks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/dev/studio-lab?style=classic&mode=dark&accent=green');
  await page.locator('[data-style="classic"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    [...document.images].every((i) => i.loading === 'lazy' || i.complete),
  );
  await expect(page).toHaveScreenshot('studio-classic-390-dark-green.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});

// Stage is dark-first (§9.4, §14.4): its phone in dark too, the glow behind the cover.
test('Stage at 390 dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/dev/studio-lab?style=stage&mode=dark');
  await page.locator('.studio[data-style]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator('form[data-skin][data-bar]')
    .waitFor({ state: 'attached' });
  await page.waitForFunction(() =>
    [...document.images].every((i) => i.loading === 'lazy' || i.complete),
  );
  await expect(page).toHaveScreenshot('studio-stage-390-dark.png', {
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
});

// Creator is dark-first (addendum §7.1, §9.4): its phone and desktop in dark, its phone in light.
for (const [width, mode] of [
  [390, 'dark'],
  [1440, 'dark'],
  [390, 'light'],
] as const)
  test(`Creator at ${width} ${mode}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const settleLogos = await drawSmallLogoFirst(page);
    await page.goto(`/dev/studio-lab?style=creator&mode=${mode}`);
    await page.locator('.studio[data-style]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator('form[data-skin][data-bar]')
      .waitFor({ state: 'attached' });
    await page.waitForFunction(() =>
      [...document.images].every((i) => i.loading === 'lazy' || i.complete),
    );
    await settleLogos();
    await expect(page).toHaveScreenshot(`studio-creator-${width}-${mode}.png`, {
      animations: 'disabled',
      caret: 'hide',
      fullPage: true,
    });
  });

// Professional is light-first (addendum §7.2): its phone and desktop in light, its phone in dark.
// The lab example has link rows and blocks, so the images show the rows inside the card above the
// chips and the pill, "Powered by tipme" at the card's foot, and the blocks after the card.
for (const [width, mode] of [
  [390, 'light'],
  [1440, 'light'],
  [390, 'dark'],
] as const)
  test(`Professional at ${width} ${mode}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const settleLogos = await drawSmallLogoFirst(page);
    await page.goto(`/dev/studio-lab?style=professional&mode=${mode}`);
    await page.locator('.studio[data-style]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page
      .locator('form[data-skin][data-bar]')
      .waitFor({ state: 'attached' });
    await page.waitForFunction(() =>
      [...document.images].every((i) => i.loading === 'lazy' || i.complete),
    );
    await settleLogos();
    await expect(page).toHaveScreenshot(
      `studio-professional-${width}-${mode}.png`,
      { animations: 'disabled', caret: 'hide', fullPage: true },
    );
  });

// Page templates (spec 2026-11-28-page-templates §14.2; plan Task 6): each template's lab page, its
// style with its accent, starter blocks, labelled rows and Tip wording, at a phone and a wide
// desktop in the template's own mode. The Linux baselines come only from a CI run's artifacts.
for (const id of STUDIO_TEMPLATE_IDS)
  for (const width of [390, 1440] as const) {
    const mode = STUDIO_TEMPLATES[id].mode;
    test(`template ${id} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const settleLogos = await drawSmallLogoFirst(page);
      await page.goto(`/dev/studio-lab?template=${id}`);
      await expect(page.locator('.studio[data-style]')).toHaveAttribute(
        'data-mode',
        mode,
      );
      await page.evaluate(() => document.fonts.ready);
      await page
        .locator('form[data-skin][data-bar]')
        .waitFor({ state: 'attached' });
      await page.waitForFunction(() =>
        [...document.images].every((i) => i.loading === 'lazy' || i.complete),
      );
      await settleLogos();
      await expect(page).toHaveScreenshot(
        `studio-tpl-${id}-${width}-${mode}.png`,
        { animations: 'disabled', caret: 'hide', fullPage: true },
      );
    });
  }
