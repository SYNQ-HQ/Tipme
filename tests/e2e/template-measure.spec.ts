import { expect, test, type Page } from '@playwright/test';
import type { TipLabelId } from '../../packages/contracts/src/template-copy';
import { look } from './helpers';
import { studioModules } from './studio-probes';

// The pixel caps and the pill's constants (templates spec §7.3, §8.1, §14.2), measured in Chromium
// in Studio Inter as the page loads it (apps/web/public/fonts/studio/inter-400-800.woff2). Ruling
// P-9: every string is measured in a span inside the real element (a row's title, Creator's line
// 1, Professional's pill), so it takes that element's computed font, letter-spacing (-0.01em on
// both Tip buttons) and figures. A bare canvas measureText ignores letter-spacing (up to ~3 px off).

const LINK_CAP = 152;
const LINE_CAP = 168;
const TOLERANCE = 0.5;

// Measure the font's own advances, not hinted ones. Linux headless Chromium defaults to FULL font
// hinting, which snaps every glyph advance to a whole pixel and widens these labels by 2-6% (CI saw
// "Listen on Audiomack" at 156.16 px, not 149.3). Desktop Chrome on Linux follows the system setting
// instead (Ubuntu and Fedora ship slight hinting, which measures within 0.3 px of a Mac), and a
// screen at 2x turns hinting off. Only a 1x Linux screen set to full hinting sees the wider text;
// there a label over the cap wraps to two lines and the row grows, nothing is cut off (templates
// spec §7.3). The flag is ignored off Linux.
// A Chromium switch: WebKit (the nightly run, E2E_BROWSER=webkit) refuses to start with it.
test.use({
  launchOptions:
    process.env.E2E_BROWSER === 'webkit'
      ? {}
      : { args: ['--font-render-hinting=none'] },
});

/** The lab page in a style, with Studio Inter loaded from its own file. */
async function open(page: Page, style: 'creator' | 'professional') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/dev/studio-lab?style=${style}&links=8`);
  await page.locator('.studio[data-style]').waitFor();
  await page.evaluate(async () => {
    for (const font of [
      '600 15px "Studio Inter"',
      '600 17px "Studio Inter"',
      '650 17px "Studio Inter"',
    ])
      await document.fonts.load(font);
    await document.fonts.ready;
  });
  const font = await page.evaluate(() => ({
    loaded: [...document.fonts].some(
      (f) =>
        f.family.replace(/["']/g, '') === 'Studio Inter' &&
        f.status === 'loaded',
    ),
    file: performance
      .getEntriesByType('resource')
      .some((e) => e.name.endsWith('/fonts/studio/inter-400-800.woff2')),
  }));
  expect(font).toEqual({ loaded: true, file: true });
}

/**
 * Each string's width in a span set inside `selector`'s first element (absolutely placed, at its
 * max-content width), with that element's computed font.
 */
async function widthsIn(page: Page, selector: string, strings: string[]) {
  return page
    .locator(selector)
    .first()
    .evaluate((host, strings) => {
      const cs = getComputedStyle(host);
      const widths = strings.map((text) => {
        const span = document.createElement('span');
        span.style.cssText =
          'position:absolute;left:0;top:0;width:max-content;white-space:pre';
        span.textContent = text;
        host.append(span);
        const w = span.getBoundingClientRect().width;
        span.remove();
        return w;
      });
      return {
        // Quoted as Chromium writes it; WebKit leaves the family name unquoted.
        font: `${cs.fontWeight} ${cs.fontSize} "${cs.fontFamily.split(',')[0]!.trim().replace(/"/g, '')}"`,
        letterSpacing: cs.letterSpacing,
        figures: cs.fontVariantNumeric,
        widths,
      };
    }, strings);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

test('every link label and short row word is at most 152 px', async ({
  page,
}) => {
  const { contracts } = await studioModules();
  await open(page, 'professional');
  const words = [
    ...new Set([
      ...Object.values(contracts.TEMPLATE_COPY.link),
      ...contracts.SOCIAL_PLATFORM_KEYS.map(contracts.linkRowWords),
    ]),
  ];
  const read = await widthsIn(page, '.studio-rows .studio-link__title', words);
  // Professional's row title is the cap's font: Studio Inter 15 px 600, -0.01em.
  await look(() => {
    expect(read.font).toBe('600 15px "Studio Inter"');
    expect(read.letterSpacing).toBe('-0.15px');
  });
  const over = words
    .map((w, i) => ({ w, px: r2(read.widths[i]!) }))
    .filter((m) => m.px > LINK_CAP);
  // The owner's option A (3 Dec 2026) shortened the seven words that were over: none is now.
  expect(over, `over ${LINK_CAP} px`).toEqual([]);
});

test("every tip line is at most 168 px in Creator line 1's computed font", async ({
  page,
}) => {
  const { contracts } = await studioModules();
  await open(page, 'creator');
  const lines = Object.values(contracts.TEMPLATE_COPY.tip).map((t) => t.line);
  const read = await widthsIn(
    page,
    '.studio-tip .tip-skin__line:not(.tip-skin__line--second)',
    lines,
  );
  await look(() => {
    expect(read.font).toBe('650 17px "Studio Inter"');
    expect(read.letterSpacing).toBe('-0.17px');
  });
  const over = lines
    .map((line, i) => ({ line, px: r2(read.widths[i]!) }))
    .filter((m) => m.px > LINE_CAP);
  expect(over).toEqual([]);
});

test('every TIP_LABEL_WIDTH is within 0.5 px of measured at 17 px 600', async ({
  page,
  browserName,
}) => {
  const { contracts } = await studioModules();
  await open(page, 'professional');
  const ids = Object.keys(contracts.TIP_LABEL_WIDTH) as TipLabelId[];
  const read = await widthsIn(
    page,
    '.studio-tip .composer-submit',
    ids.map((id) => contracts.TEMPLATE_COPY.tip[id].line),
  );
  expect(read.font).toBe('600 17px "Studio Inter"');
  expect(read.letterSpacing).toBe('-0.17px');
  const off = ids
    .map((id, i) => ({
      id,
      measured: r2(read.widths[i]!),
      constant: contracts.TIP_LABEL_WIDTH[id],
    }))
    .filter((m) =>
      browserName === 'webkit'
        ? // The constants are Chromium's. WebKit sets these labels 0.6-0.9 px (under 1%) narrower
          // on GitHub's runner, which only leaves the pill a little room to spare (tipPillFits
          // stays safe); wider than the constant would not.
          m.measured - m.constant > TOLERANCE || m.constant - m.measured > 1
        : Math.abs(m.measured - m.constant) > TOLERANCE,
    );
  expect(off).toEqual([]);
});

test('amountWidth matches measured tabular figures within 0.5 px', async ({
  page,
}) => {
  const { contracts } = await studioModules();
  await open(page, 'professional');
  const amounts = [
    '₦100',
    '₦2,000',
    '₦100,000',
    '₦1,000,000',
    '₦12,345.67',
    '₦9,999,999,999.99',
  ];
  const read = await widthsIn(page, '.studio-tip .composer-submit', amounts);
  expect(read.figures).toBe('lining-nums tabular-nums');
  const off = amounts
    .map((a, i) => ({
      a,
      measured: r2(read.widths[i]!),
      computed: r2(contracts.amountWidth(a)),
    }))
    .filter((m) => Math.abs(m.measured - m.computed) > TOLERANCE);
  expect(off).toEqual([]);
});
