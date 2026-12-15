import { expect, test, type Page } from '@playwright/test';
import { look } from './helpers';
import { contrastProblems, settled, studioModules } from './studio-probes';
import { startStack, type Stack } from './profile-fixtures';

// Task 5b (rulings S-R2, S-R4; board audit v34/v35; owner, 28 Nov: contrast at the worst pixel):
// the closed card ("Tipping opens soon") reads in the style's own colours.

type Rgb = [number, number, number];
const hex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` as `#${string}`;
const parse = (c: string): Rgb => {
  const m = /rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)/.exec(c);
  if (!m) throw new Error(`not a colour: ${c}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

const ready = async (page: Page) => {
  await page.locator('[data-style]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
};

/** The colour of a 1 px inset ring (`inset 0 0 0 1px <colour>`), or null without one. */
const ringOf = (shadow: string) =>
  /^(rgba?\([^)]*\)) 0px 0px 0px 1px inset$/.exec(shadow)?.[1] ?? null;

/**
 * The first opaque background behind an element's parent: the surface the control sits on.
 */
const surfaceBehind = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      for (let at = el.parentElement; at; at = at.parentElement) {
        const c = getComputedStyle(at).backgroundColor;
        const m =
          /rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:,? \/? ?([\d.]+))?\)/.exec(
            c,
          );
        if (m && (m[4] === undefined || Number(m[4]) >= 0.999)) return c;
      }
      return 'rgb(255, 255, 255)';
    });

test.describe('the closed card, on every styled page', () => {
  let stack: Stack | undefined;
  test.beforeAll(async () => {
    stack = await startStack('closed');
  });
  test.afterAll(async () => {
    await stack?.stop();
  });

  // One style keeps the closed-card check (owner, 15 Dec: the other styles' runs were look-only).
  for (const style of ['clear'] as const)
    test(`${style}: "Tipping opens soon" passes contrast in light and dark at 390, and at 320 and 1440`, async ({
      page,
    }) => {
      const { contracts } = await studioModules();
      for (const [path, width] of [
        [`style${style}light`, 390],
        [`style${style}dark`, 390],
        [`style${style}`, 320],
        [`style${style}`, 1440],
      ] as const) {
        const at = `/@${path} at ${width}`;
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${stack!.origin}/@${path}`);
        await ready(page);
        const card = page.locator('.studio .tips-not-ready');
        await expect(card, at).toBeVisible();
        await look(async () => {
          expect(await contrastProblems(page), at).toEqual([]);
          // The heading is in the style's face, never the signature card's editorial one.
          const face = await card
            .locator('h2')
            .evaluate((el) => getComputedStyle(el).fontFamily);
          expect(face, at).not.toMatch(/DM Serif|editorial/i);
          // "Claim your username": an acc fill whose edge holds 3.25 on the surface beside it.
          const claim = await card
            .locator('.tips-not-ready__claim')
            .evaluate((el) => getComputedStyle(el).boxShadow);
          const edge = ringOf(claim);
          expect(edge, `${at}: ${claim}`).not.toBeNull();
          const surface = await surfaceBehind(
            page,
            '.studio .tips-not-ready .tips-not-ready__claim',
          );
          expect(
            contracts.contrastRatio(hex(parse(edge!)), hex(parse(surface))),
            `${at}: ${edge} on ${surface}`,
          ).toBeGreaterThanOrEqual(3.25);
        });
      }
    });
});
