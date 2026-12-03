import { expect, test } from '@playwright/test';
import { STUDIO_TEMPLATE_IDS } from '../../packages/contracts/src/studio-templates';
import {
  TEMPLATE_HANDLES,
  TEMPLATE_IDS,
  startStack,
  type Stack,
} from './profile-fixtures';
import { designTests, studioModules } from './studio-probes';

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
  // The page as it is: neither fault is found, so what follows is the probe seeing the faults.
  const clean = await designTests(page, url);
  expect(clean.fluidity).toEqual([]);
  expect(clean.smoothness.filter((p) => p.includes('width'))).toEqual([]);
  // Two faults on an otherwise clean template page, set on every load by a style sheet (added
  // DOM would be removed by hydration): the quote 2000 px wide, so it can't fit any width, and the
  // text blocks transitioning their width (not transform or opacity).
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const sheet = document.createElement('style');
      sheet.textContent =
        '.studio-block[data-kind="quote"]{width:2000px!important;max-width:none!important}' +
        '.studio-block[data-kind="text"]{transition:width 300ms ease!important}';
      document.head.append(sheet);
    });
  });
  const result = await designTests(page, url);
  expect(
    result.fluidity.length,
    JSON.stringify(result.fluidity),
  ).toBeGreaterThan(0);
  expect(result.smoothness.join('\n')).toContain('width');
});
