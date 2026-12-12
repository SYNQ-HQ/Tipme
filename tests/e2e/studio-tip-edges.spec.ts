import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { look, lookOnly } from './helpers';
import { contrastProblems, settled, studioModules } from './studio-probes';
import {
  STUDIO_STYLE_IDS,
  type StudioStyleId,
} from '../../packages/contracts/src/studio-styles';
import { startStack, type Stack } from './profile-fixtures';

// Task 5b (rulings S-R2, S-R4; board audit v34/v35; owner, 28 Nov: contrast at the worst pixel):
// every Tip in every style but Classic keeps 3.25 at its 1 px edge, hovered too, and the closed
// card ("Tipping opens soon") reads in the style's own colours.

const STYLED = STUDIO_STYLE_IDS.filter(
  (style): style is Exclude<StudioStyleId, 'classic'> => style !== 'classic',
);

type Rgb = [number, number, number];
const hex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}` as `#${string}`;
const rgb = (h: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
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

  for (const style of STYLED)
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

// The canvas nine's Tips, Amber light (where the fill alone fades into the page) and the default
// in dark: the ring is the registry's token at rest and hovered, the hover changes the fill only.
test("every styled page's Tips draw the registry's edge at rest and hovered, with no filter", async ({
  page,
}) => {
  lookOnly();
  test.setTimeout(120_000);
  const { contracts } = await studioModules();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const style of STYLED.filter(
    (s) => !['signboard', 'creator', 'professional'].includes(s),
  ))
    for (const [mode, accent] of [
      ['light', 'amber'],
      ['dark', null],
    ] as const) {
      await page.goto(
        `/dev/studio-lab?style=${style}&mode=${mode}${accent ? `&accent=${accent}` : ''}`,
      );
      await ready(page);
      const t = contracts.studioTokens(style, accent)[mode];
      const label = `${style} ${mode} ${accent ?? 'default'}`;
      const read = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((el) => {
            const cs = getComputedStyle(el);
            return {
              ring: cs.boxShadow,
              fill: cs.backgroundColor,
              filter: cs.filter,
              opacity: cs.opacity,
            };
          });
      expect(ringOf((await read('.tip-bar__button')).ring), label).toBe(
        rgb(t.tipBarEdge!),
      );
      if (style === 'tiles') continue; // the in-tile Tip is accLabel on acc, no ring
      const tip = '.studio-tip .composer-action .composer-submit';
      expect(ringOf((await read(tip)).ring), label).toBe(rgb(t.tipEdge!));
      await page.locator(tip).hover();
      await expect
        .poll(async () => (await read(tip)).fill, { message: label })
        .toBe(rgb(t.tipHover!));
      const hovered = await read(tip);
      expect(ringOf(hovered.ring), label).toBe(rgb(t.tipEdge!));
      expect(hovered.filter, label).toBe('none');
      expect(hovered.opacity, label).toBe('1');
      await page.mouse.move(1, 1);
    }
});

// sharp is the API's dependency (resolved from there), as in photos-not-initials.spec.ts.
type Raw = {
  data: Buffer;
  info: { width: number; height: number; channels: number };
};
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): { toBuffer(o: { resolveWithObject: true }): Promise<Raw> };
  };
};

/**
 * The drawn pixels of a hovered Tip's top edge and of the page just above it, at the middle of
 * the edge (straight on a pill too), at device scale 1: the worst-pixel check the boards use.
 */
async function hoveredEdgePixels(page: Page, selector: string) {
  const tip = page.locator(selector).first();
  await tip.scrollIntoViewIfNeeded();
  await tip.hover();
  await settled(page);
  // The hover's colour transition finishes; endless and scroll-driven animations never do.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (a) =>
            a.timeline instanceof DocumentTimeline &&
            a.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((a) => a.finished.catch(() => null)),
    ),
  );
  const box = (await tip.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const top = Math.round(box.y);
  const shot = await page.screenshot({
    clip: { x: x - 2, y: top - 4, width: 5, height: 8 },
    animations: 'disabled',
    caret: 'hide',
    // One pixel per CSS pixel on any device scale (WebKit's desktop is 2x, its phone 3x).
    scale: 'css',
  });
  const { data, info } = await sharp(shot)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (row: number): Rgb => {
    const i = (row * info.width + 2) * 4;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
  // Row 4 is the edge's own pixel row; row 1 the surface three pixels above it.
  return { edge: at(4), surface: at(1) };
}

test('a hovered Tip keeps 3.25 at its drawn edge: Clear, Linen and Horizon in Amber light', async ({
  page,
}) => {
  lookOnly();
  const { contracts } = await studioModules();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [style, selector] of [
    ['clear', '.studio-tip .composer-action .composer-submit'],
    ['linen', '.studio-tip .composer-action .composer-submit'],
    ['horizon', '.studio-tip .composer-action .composer-submit'],
    // Over the photo, on the scrim.
    ['horizon', '.studio-scrim .studio-hero__tip'],
  ] as const) {
    await page.goto(`/dev/studio-lab?style=${style}&mode=light&accent=amber`);
    await ready(page);
    const { edge, surface } = await hoveredEdgePixels(page, selector);
    const ratio = contracts.contrastRatio(hex(edge), hex(surface));
    expect(
      ratio,
      `${style} ${selector}: ${hex(edge)} on ${hex(surface)}`,
    ).toBeGreaterThanOrEqual(3.25);
    await page.mouse.move(1, 1);
  }
});
