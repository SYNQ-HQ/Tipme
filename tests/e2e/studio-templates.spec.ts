import { expect, test } from '@playwright/test';
import { STUDIO_TEMPLATE_IDS } from '../../packages/contracts/src/studio-templates';
import {
  TEMPLATE_HANDLES,
  TEMPLATE_IDS,
  startStack,
  type Stack,
} from './profile-fixtures';
import { contrastProblems, designTests, studioModules } from './studio-probes';

// Page templates (spec 2026-11-28-page-templates §6.1, §13, §14.2; plan Task 3). Each phase-1
// template has a published fixture page, /@tpl<id>, and a lab page, /dev/studio-lab?template=<id>.
// `designTests` runs the owner's four design tests (contrast, visibility, smoothness, fluidity) on
// a page; the later template tasks run it on every fixture. Here it is shown that it can fail.

test("every template fixture renders its template's style, accent and mode", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { contracts } = await studioModules();
  expect(TEMPLATE_IDS).toEqual(STUDIO_TEMPLATE_IDS);
  expect(TEMPLATE_HANDLES).toEqual(STUDIO_TEMPLATE_IDS.map((id) => `tpl${id}`));
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    for (const id of TEMPLATE_IDS) {
      const t = contracts.STUDIO_TEMPLATES[id];
      // The accent token the page sets on its root, in the template's own mode.
      const acc = contracts.studioTokens(t.style, t.accent)[
        t.mode === 'dark' ? 'dark' : 'light'
      ].acc;
      for (const url of [
        `${stack.origin}/@tpl${id}`,
        `/dev/studio-lab?template=${id}`,
      ]) {
        await page.goto(url);
        const root = page.locator('.studio');
        await expect(root, url).toHaveAttribute('data-style', t.style);
        await expect(root, url).toHaveAttribute('data-mode', t.mode);
        expect(
          await root.evaluate((el) =>
            (el as HTMLElement).style.getPropertyValue('--studio-acc'),
          ),
          url,
        ).toBe(acc);
        // Its starter blocks, filled, in the template's order.
        expect(
          await page
            .locator('.studio-block')
            .evaluateAll((els) =>
              els.map((el) => el.getAttribute('data-kind')),
            ),
          url,
        ).toEqual(t.starter.map((s) => s.kind));
      }
    }
  } finally {
    await stack?.stop();
  }
});

test('designTests flags a deliberately broken page', async ({ page }) => {
  test.setTimeout(240_000);
  const url = '/dev/studio-lab?template=musician';
  // The page as it is: no fault is found, so what follows is the probe seeing the faults. (INP is
  // not asserted here: it is timing, and this test is about the probe's wiring.)
  const clean = await designTests(page, url);
  expect(clean.contrast).toEqual([]);
  expect(clean.visibility).toEqual([]);
  expect(clean.fluidity).toEqual([]);
  expect(clean.smoothness.filter((p) => /^animates /.test(p))).toEqual([]);
  // One fault per test, set on every load by a style sheet (added DOM would be removed by
  // hydration). Musician is Creator, dark.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const sheet = document.createElement('style');
      sheet.textContent = [
        // Contrast: the quote in the page's own background colour.
        '.studio-block[data-kind="quote"] p{color:var(--studio-bg)!important}',
        // Contrast: the shows on a black-to-white gradient in #777, 4.69:1 on black but 4.48:1
        // on white, so only the worst stop fails it.
        '.studio-block[data-kind="events"]{background:linear-gradient(#000,#fff)!important}',
        '.studio-block[data-kind="events"] *{background:none!important;color:#777!important;font-size:15px!important;font-weight:400!important}',
        // Visibility: icon targets shrunk to 30 px.
        '.studio-icon{width:30px!important;height:30px!important;min-width:0!important;min-height:0!important;padding:0!important}',
        // Visibility: the Tip loses its edge under forced colours.
        '@media (forced-colors:active){.studio-tip .composer-submit{border:0!important;outline:0!important}}',
        // Visibility: at 200% zoom (device scale 2) only, the Tip area is wider than the screen.
        '@media (min-resolution:2dppx){.studio-tip{width:900px!important;max-width:none!important}}',
        // Fluidity: the quote 2000 px wide, so it can't fit any width.
        '.studio-block[data-kind="quote"]{width:2000px!important;max-width:none!important}',
        // Smoothness: the text blocks transition their width (not transform or opacity).
        '.studio-block[data-kind="text"]{transition:width 300ms ease!important}',
      ].join('');
      document.head.append(sheet);
    });
  });
  const result = await designTests(page, url);
  const all = JSON.stringify(result, null, 1);
  expect(
    result.contrast.some((p) => p.includes('The best night')),
    all,
  ).toBe(true);
  expect(
    result.contrast.some((p) => /Lagos Island|Yaba/.test(p)),
    all,
  ).toBe(true);
  expect(
    result.visibility.some((p) => /studio-icon is 30×30, under 44×44/.test(p)),
    all,
  ).toBe(true);
  expect(
    result.visibility.some((p) =>
      /^forced colours: a Tip .* has no edge/.test(p),
    ),
    all,
  ).toBe(true);
  expect(
    result.visibility.some((p) =>
      /^200% zoom: section\.studio-tip runs past the screen/.test(p),
    ),
    all,
  ).toBe(true);
  // The zoom-only fault shows only at 200% zoom.
  expect(
    [...result.visibility, ...result.fluidity].filter(
      (p) => p.includes('section.studio-tip') && !p.startsWith('200% zoom'),
    ),
    all,
  ).toEqual([]);
  expect(result.fluidity.length, all).toBeGreaterThan(0);
  expect(
    result.smoothness.some((p) => /^animates width \(/.test(p)),
    all,
  ).toBe(true);
});

// Ruling T3-I1: text over a gradient is read against each colour stop, the worst deciding, so
// Creator's Tip (a gradient, creator.css) is measured, not skipped. Its words as they are pass;
// in the gradient's own colour they fail.
test("contrast reads Creator's Tip over its gradient", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/studio-lab?template=creator');
  await page.locator('.studio-tip .composer-submit').waitFor();
  const tip = (problems: string[]) =>
    problems.filter((p) => p.includes('Support my work'));
  expect(tip(await contrastProblems(page))).toEqual([]);
  await page.addStyleTag({
    content:
      '.studio-tip .composer-submit, .studio-tip .composer-submit *{color:var(--studio-deep)!important}',
  });
  expect(tip(await contrastProblems(page)).length).toBeGreaterThan(0);
});
