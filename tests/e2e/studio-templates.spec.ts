import { expect, test, type Page } from '@playwright/test';
import { STUDIO_TEMPLATE_IDS } from '../../packages/contracts/src/studio-templates';
import {
  CHANGED_URL,
  TEMPLATE_HANDLES,
  TEMPLATE_IDS,
  startStack,
  type Stack,
} from './profile-fixtures';
import { expectAccessible, look } from './helpers';
import {
  contrastProblems,
  designTests,
  expectDesignTestsClean,
  geometryProblems,
  glyphDiscProblems,
  interactionLatency,
  interactionSamples,
  median,
  studioModules,
} from './studio-probes';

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

test('designTests flags a deliberately broken page', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'Checks every part flags its fault; forced colours, 200% zoom and smoothness run in Chromium only, and the zoom fault (2dppx) would show at every width on WebKit’s 2x desktop',
  );
  test.setTimeout(240_000);
  const url = '/dev/studio-lab?template=musician';
  // The page as it is: no fault is found, so what follows is the probe seeing the faults. (INP is
  // not asserted here: it is timing, and this test is about the probe's wiring.)
  const clean = await designTests(page, url);
  // The page's own contrast is look; the probe finding the faults below is not.
  await look(() => expect(clean.contrast).toEqual([]));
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
    // Smoothness: pressing the Tip runs a 400 ms busy-wait, on every load, so each of the median's
    // three samples is slow (ruling T4-e).
    document.addEventListener(
      'click',
      (event) => {
        if (
          (event.target as Element | null)?.closest?.(
            '.studio-tip .composer-submit',
          )
        ) {
          const end = performance.now() + 400;
          while (performance.now() < end);
        }
      },
      true,
    );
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
  // The slow Tip is flagged by its median, at least the 400 ms it blocks.
  const slow = result.smoothness
    .map((p) =>
      /^the Tip took (\d+) ms \(median of [\d, ]+; INP budget 200\)$/.exec(p),
    )
    .find(Boolean);
  expect(slow, all).toBeTruthy();
  expect(Number(slow![1]), all).toBeGreaterThanOrEqual(400);
});

// Ruling T4-e: one throttled sample is noisy, so the probe holds the median of three to the
// budget. Shown on a bare page whose button blocks for a set time on each press.
test('interactionLatency reports the median of three samples', async ({
  page,
}) => {
  expect(median([5, 1, 3])).toBe(3);
  expect(median([400, 0, 410])).toBe(400);
  expect(median([4, 1, 3, 2])).toBe(2.5);
  expect(() => median([])).toThrow();
  const press = async (blocks: number[]) => {
    await page.setContent('<button id="b">Press</button>');
    await page.evaluate((blocks) => {
      let n = 0;
      document.getElementById('b')!.addEventListener('click', () => {
        const end = performance.now() + (blocks[n++] ?? 0);
        while (performance.now() < end);
      });
    }, blocks);
    let resets = 0;
    const samples = await interactionSamples(
      page,
      () => page.locator('#b').click(),
      {
        reset: async () => {
          resets += 1;
        },
      },
    );
    expect(samples).toHaveLength(3);
    expect(resets).toBe(2);
    return {
      samples,
      latency: await interactionLatency(page, () => page.locator('#b').click()),
    };
  };
  // One slow sample among three: the median is a fast one.
  const once = await press([400, 0, 0]);
  expect(once.samples[0]).toBeGreaterThanOrEqual(400);
  expect(median(once.samples)).toBeLessThan(200);
  // Two slow: the median is slow.
  const twice = await press([400, 0, 400]);
  expect(median(twice.samples)).toBeGreaterThanOrEqual(400);
  // interactionLatency is that median (its three presses here run past the schedule: fast).
  expect(once.latency).toBeLessThan(200);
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
  await look(async () => expect(tip(await contrastProblems(page))).toEqual([]));
  await page.addStyleTag({
    content:
      '.studio-tip .composer-submit, .studio-tip .composer-submit *{color:var(--studio-deep)!important}',
  });
  expect(tip(await contrastProblems(page)).length).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------------------------
// The Tip's template wording (spec §8.1, §14.2; plan Task 4; rulings P-10, P-12, P-13, P-16).
// A template's wording shows only on its own style: Creator's line 1, Professional's pill, which
// shows "label · amount" only while that fits the 320 px pill (arithmetic, so it never shifts or
// wraps) and is otherwise the label alone, named with the amount. The phone bar keeps "Tip ₦…".

const LAB = (template: string, more = '') =>
  `/dev/studio-lab?template=${template}${more}`;
const IN_PAGE_TIP = '.studio-tip .composer-action .composer-submit';

const openLab = async (page: Page, url: string) => {
  await page.goto(url);
  await page.locator('form[data-skin]').waitFor();
  await page.evaluate(() => document.fonts.ready);
};

/** Choose Custom and type `amount` into it, then leave the field. */
const typeCustom = async (page: Page, amount: string) => {
  await page
    .locator('form[data-skin]')
    .locator('label', { hasText: 'Custom' })
    .click();
  await page.getByLabel(/^Other amount/).fill(amount);
  await page.getByLabel(/^Other amount/).blur();
};

/** The pill's box and its words' box, and whether anything in it runs out of it. */
const pillParts = (page: Page) =>
  page.locator(IN_PAGE_TIP).evaluate((button) => {
    const words = button.querySelector('.tip-skin__words')!;
    const box = button.getBoundingClientRect();
    const w = words.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(words).lineHeight);
    const clipped = [button, ...button.querySelectorAll('*')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          (r.left < box.left - 0.5 ||
            r.right > box.right + 0.5 ||
            el.scrollWidth > el.clientWidth + 1)
        );
      })
      .map((el) => el.getAttribute('class') ?? el.tagName);
    return {
      // On the page, not the window: WebKit scrolls the field into view when typing starts.
      top: box.top + window.scrollY,
      height: box.height,
      wordsHeight: w.height,
      lineHeight,
      clipped,
    };
  });

// Ruling P-10 (plan T12): the pill rule's limit is the text width the built pill leaves at 320 px
// (its width less the padding, the 1 px border each side, the heart and the gap), less 4.
test("PILL_TEXT_MAX is the 320 px pill's text width less 4", async ({
  page,
}) => {
  const { contracts } = await studioModules();
  await page.setViewportSize({ width: 320, height: 800 });
  await openLab(page, LAB('consultant'));
  const parts = await page.locator(IN_PAGE_TIP).evaluate((button) => {
    const cs = getComputedStyle(button);
    const heart = button.querySelector('.tip-skin__heart')!;
    return {
      width: button.getBoundingClientRect().width,
      padding: parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight),
      border: parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth),
      heart: heart.getBoundingClientRect().width,
      gap: parseFloat(cs.columnGap),
    };
  });
  const text =
    parts.width - parts.padding - parts.border - parts.heart - parts.gap;
  expect(contracts.PILL_TEXT_MAX, JSON.stringify(parts)).toBeCloseTo(
    text - 4,
    1,
  );
});

test('Professional at 320 with the longest tip label and ₦9,999,999,999.99 in Custom shows the label only, unclipped, named with the amount', async ({
  page,
}) => {
  const { contracts } = await studioModules();
  // The longest wording a Professional template offers (consultant and creative).
  const professional = contracts.STUDIO_TEMPLATE_IDS.filter(
    (id) => contracts.STUDIO_TEMPLATES[id].style === 'professional',
  ).flatMap((id) => contracts.STUDIO_TEMPLATES[id].tipLabels);
  const longest = professional.reduce((a, b) =>
    contracts.TIP_LABEL_WIDTH[b] > contracts.TIP_LABEL_WIDTH[a] ? b : a,
  );
  expect(longest).toBe('appreciate-my-work');
  await page.setViewportSize({ width: 320, height: 800 });
  for (const mode of ['light', 'dark'] as const) {
    await openLab(page, LAB('creative', `&tip=${longest}&mode=${mode}`));
    await typeCustom(page, '9,999,999,999.99');
    const tip = page.locator(IN_PAGE_TIP);
    await expect(tip, mode).toHaveText('Appreciate my work');
    await expect(tip, mode).toHaveAccessibleName(
      'Appreciate my work, ₦9,999,999,999.99',
    );
    const parts = await pillParts(page);
    expect(parts.clipped, mode).toEqual([]);
    expect(parts.wordsHeight, mode).toBeLessThanOrEqual(parts.lineHeight + 1);
    expect(await geometryProblems(page), mode).toEqual([]);
  }
});

// §8.1's "Tip the artist · ₦100,000" was measured on a fallback font; at Studio Inter it is
// 198.4 px, over the pill, and "Tip the artist" is no Professional template's wording (ruling
// R-T1a). The pill shows both where the real widths fit the measured pill (PILL_TEXT_MAX 192):
// "Say thank you · ₦2,000" (188.8 px) and "Send a ₦1,000,000 tip" (182.2 px).
test('with "Say thank you" and ₦2,000, or "Send a tip" and ₦1,000,000, it shows both', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const tip = page.locator(IN_PAGE_TIP);
  for (const [template, label, both, amount, more, alone, bigger] of [
    [
      'seller',
      'say-thank-you',
      'Say thank you · ₦2,000',
      '2,000',
      '20,000',
      'Say thank you',
      '₦20,000',
    ],
    [
      'consultant',
      'send-a-tip',
      'Send a ₦1,000,000 tip',
      '1,000,000',
      '10,000,000',
      'Send a tip',
      '₦10,000,000',
    ],
  ] as const) {
    await openLab(page, LAB(template, `&tip=${label}`));
    await typeCustom(page, amount);
    await expect(tip, label).toHaveText(both);
    await expect(tip, label).toHaveAccessibleName(both);
    // The amount keeps C/P's own element (ruling P-13).
    await expect(tip.locator('.tip-skin__amount'), label).toHaveText(
      `₦${amount}`,
    );
    const parts = await pillParts(page);
    expect(parts.clipped, label).toEqual([]);
    expect(parts.wordsHeight, label).toBeLessThanOrEqual(parts.lineHeight + 1);
    // One more figure and it is the label alone, still named with the amount.
    await typeCustom(page, more);
    await expect(tip, label).toHaveText(alone);
    await expect(tip, label).toHaveAccessibleName(`${alone}, ${bigger}`);
    await expect(tip.locator('.tip-skin__amount'), label).toHaveCount(0);
  }
});

// Review Focus 3: the pill changes form at the arithmetic boundary and never its height.
test("typing 1 to 12 digits into Custom never changes the pill's height or wraps it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const w = window as unknown as { tipShift: number; tipFrom: number };
    w.tipShift = 0;
    // Load shifts, a font swap included, are the load-CLS tests' job (the spec allows a swap up
    // to 0.05). This counts only shifts after the page and its fonts are ready, while typing.
    w.tipFrom = Infinity;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      })[])
        if (
          !e.hadRecentInput &&
          e.startTime >= w.tipFrom &&
          e.sources?.some((s) =>
            (s.node instanceof Element
              ? s.node
              : s.node?.parentElement
            )?.closest('.studio-tip .composer-submit'),
          )
        )
          w.tipShift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const digits = '123456789012';
  for (const [template, tip] of [
    ['consultant', 'send-a-tip'],
    ['creative', 'appreciate-my-work'],
  ] as const)
    for (const width of [320, 390, 1440]) {
      const at = `${template} ${width}`;
      await page.setViewportSize({ width, height: 900 });
      await openLab(page, LAB(template, `&tip=${tip}`));
      // A cut-off time, not a reset: the observer can deliver a load entry after a reset.
      await page.evaluate(async () => {
        await document.fonts.ready;
        (window as unknown as { tipFrom: number }).tipFrom = performance.now();
      });
      await page
        .locator('form[data-skin]')
        .locator('label', { hasText: 'Custom' })
        .click();
      const field = page.getByLabel(/^Other amount/);
      const first = await pillParts(page);
      const forms = new Set<string>();
      for (let n = 1; n <= digits.length; n += 1) {
        await field.press(digits[n - 1]!);
        const parts = await pillParts(page);
        const step = `${at}, ${digits.slice(0, n)}`;
        expect(parts.height, step).toBe(first.height);
        expect(parts.top, step).toBe(first.top);
        expect(parts.wordsHeight, step).toBeLessThanOrEqual(
          parts.lineHeight + 1,
        );
        expect(parts.clipped, step).toEqual([]);
        forms.add(
          (await page.locator(IN_PAGE_TIP).textContent())!
            .trim()
            .replace(/[\d,.]+/g, '#'),
        );
      }
      // "Send a tip" flips at the boundary; the longest label never shows an amount.
      expect([...forms].sort(), at).toEqual(
        template === 'consultant'
          ? ['Send a tip', 'Send a ₦# tip']
          : ['Appreciate my work'],
      );
      expect(
        await page.evaluate(
          () => (window as unknown as { tipShift: number }).tipShift,
        ),
        at,
      ).toBe(0);
    }
});

// Each template's own wording, as its published page renders it on the server, and the phone's
// bar keeping "Tip ₦…" under every one.
test('the sticky bar keeps "Tip ₦…" on every template', async ({ page }) => {
  test.setTimeout(120_000);
  const names: Record<string, string> = {
    personal: 'Appreciate me Give, tip or appreciate ₦2,000',
    musician: 'Tip the artist Give, tip or appreciate ₦2,000',
    creator: 'Support my work Give, tip or appreciate ₦2,000',
    consultant: 'Send a ₦2,000 tip',
    seller: 'Support our brand, ₦2,000',
    creative: 'Support my art, ₦2,000',
  };
  expect(Object.keys(names)).toEqual([...TEMPLATE_IDS]);
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const id of TEMPLATE_IDS) {
      await page.goto(`${stack.origin}/@tpl${id}`);
      await page.locator('form[data-skin]').waitFor();
      await expect(page.locator(IN_PAGE_TIP), id).toHaveAccessibleName(
        names[id]!,
      );
      await page.evaluate(() =>
        scrollTo({
          top: document.documentElement.scrollHeight,
          behavior: 'instant',
        }),
      );
      const bar = page.locator('form[data-skin] .tip-bar');
      await expect(bar, id).toBeVisible();
      await expect(bar.locator('.tip-bar__button'), id).toHaveText(
        'Tip ₦2,000',
      );
    }
  } finally {
    await stack?.stop();
  }
});

test('"Starting your tip…" replaces the template words while a tip starts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/v1/tip-quotes', () => undefined);
  await page.route('**/v1/tip-intents', () => undefined);
  for (const [template, name] of [
    ['musician', 'Tip the artist Give, tip or appreciate ₦2,000'],
    ['seller', 'Support our brand, ₦2,000'],
  ] as const) {
    await openLab(page, LAB(template));
    const tip = page.locator(IN_PAGE_TIP);
    await page.locator('.studio-tip .tm-amount-choice').first().click();
    await expect(tip, template).toHaveAccessibleName(name);
    await tip.click();
    await expect(tip, template).toHaveText('Starting your tip…');
    await expect(tip, template).toHaveAccessibleName('Starting your tip…');
    await expect(tip, template).toHaveAttribute('aria-busy', 'true');
    expect(await geometryProblems(page), template).toEqual([]);
  }
});

test("labels show only on the template's style", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tip = page.locator(IN_PAGE_TIP);
  await openLab(page, LAB('musician'));
  await expect(tip).toHaveAccessibleName(
    'Tip the artist Give, tip or appreciate ₦2,000',
  );
  // Another style: that style's own words, the template's kept but not shown.
  await openLab(page, LAB('musician', '&style=clear'));
  await expect(tip).toHaveAccessibleName('Tip ₦2,000');
  await openLab(page, LAB('musician', '&style=professional'));
  await expect(tip).toHaveAccessibleName('Send a ₦2,000 tip');
  await openLab(page, LAB('seller', '&style=creator'));
  await expect(tip).toHaveAccessibleName(
    'Support my work Give, tip or appreciate ₦2,000',
  );
  // A wording outside the template's list is dropped: the template's first shows.
  await openLab(page, LAB('seller', '&tip=tip-the-artist'));
  await expect(tip).toHaveAccessibleName('Support our brand, ₦2,000');
});

// Ruling T4-a: "Appreciate" (89 px) can't fit the 68 px Creator's Tip leaves for words on a 195
// px page, so below 215 px a Tip carrying a template's words drops its decorative chevron. A
// Creator page without a template looks as it did at every width.
test('below 215 px only a templated Creator Tip drops its chevron', async ({
  page,
}) => {
  const chevron = async (url: string, width: number) => {
    await page.setViewportSize({ width, height: 600 });
    await openLab(page, url);
    const tip = page.locator(IN_PAGE_TIP);
    return {
      marked: await tip.getAttribute('data-tip-label'),
      shown: await tip.locator('.tip-skin__chevron').isVisible(),
      problems: await geometryProblems(page),
    };
  };
  for (const width of [195, 214, 215, 320, 390]) {
    const plain = await chevron('/dev/studio-lab?style=creator', width);
    expect(plain.marked, `${width}`).toBeNull();
    expect(plain.shown, `untemplated at ${width}`).toBe(true);
    const templated = await chevron(LAB('personal'), width);
    expect(templated.marked, `${width}`).toBe('');
    expect(templated.shown, `templated at ${width}`).toBe(width >= 215);
    expect(templated.problems, `templated at ${width}`).toEqual([]);
  }
  // The word that needs the room, whole on one line at 195.
  await page.setViewportSize({ width: 195, height: 600 });
  await openLab(page, LAB('personal'));
  const fit = await page.locator(IN_PAGE_TIP).evaluate((button) => {
    const box = button.getBoundingClientRect();
    return {
      inside: box.right <= document.documentElement.clientWidth + 0.5,
      overflow: button.scrollWidth - button.clientWidth,
    };
  });
  expect(fit).toEqual({ inside: true, overflow: 0 });
});

// ---------------------------------------------------------------------------------------------
// Labelled rows and row glyphs (spec §8.2, §8.3, §14.2; plan Task 5, ruling T8). A labelled link
// is a row whatever its site, shows its label's words and glyph, and is named by the words it
// shows, then ", {Site}, opens in a new tab" (ruling T6-a, WCAG 2.5.3). A changed or hidden link
// keeps no label.

const INSTAGRAM = 'https://www.instagram.com/kemisings';
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A labelled row's name (ruling T6-a): its words, then ", {Site}, opens in a new tab". */
const named = (words: string, site: string) =>
  new RegExp(`^${escape(words)} ?, ${escape(site)}, opens in a new tab$`);
type Contracts = Awaited<ReturnType<typeof studioModules>>['contracts'];

test('a labelled Instagram renders once, as a row', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const once = async (where: string, name: RegExp) => {
    await expect(page.locator(`a[href="${INSTAGRAM}"]`), where).toHaveCount(1);
    await expect(
      page.locator(`.studio-icons a[href="${INSTAGRAM}"]`),
      where,
    ).toHaveCount(0);
    const row = page.locator(`.studio-rows a[href="${INSTAGRAM}"]`);
    await expect(row, where).toHaveCount(1);
    await expect(row, where).toHaveAccessibleName(name);
    return row;
  };
  // Musician's "Follow on Instagram", not featured (Spotify is): a row, after the featured one.
  const lifted = LAB('musician', '&rows=follow-instagram,listen-spotify');
  await openLab(page, lifted);
  await once('musician', named('Follow on Instagram @kemisings', 'Instagram'));
  await expect(
    page.locator('.studio-rows .studio-link').first(),
  ).toHaveAttribute('href', 'https://open.spotify.com/artist/kemisings');
  // On another style the template's labels don't show, and Instagram is an icon again.
  await openLab(page, `${lifted}&style=professional`);
  await expect(
    page.locator(`.studio-icons a[href="${INSTAGRAM}"]`),
  ).toHaveCount(1);
  await expect(page.locator('.studio-link[data-label]')).toHaveCount(0);
  // Personal's published page: "My photos" on Instagram, with the image glyph in its disc.
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    await page.goto(`${stack.origin}/@tplpersonal`);
    const row = await once(
      'personal',
      named('My photos @kemisings', 'Instagram'),
    );
    await expect(row.locator('.studio-link__title')).toHaveText('My photos');
    await expect(row.locator('[data-glyph="image"] svg')).toBeVisible();
  } finally {
    await stack?.stop();
  }
});

test("a changed URL shows the site's standard words, and a hidden link leaves no row", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { contracts } = await studioModules();
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${stack.origin}/@tplchanged`);
    await page.locator('.studio[data-style="professional"]').waitFor();
    // The OnlyFans link (featured, hidden by the adult switch) leaves no row and no gap: the rows
    // start with the changed link, in the saved order.
    await expect(page.locator('a[href*="onlyfans"]')).toHaveCount(0);
    const rows = page.locator('.studio-rows .studio-link');
    expect(
      await rows.evaluateAll((els) => els.map((el) => el.getAttribute('href'))),
    ).toEqual([
      CHANGED_URL,
      'https://kemisings.com/view-services',
      'https://www.linkedin.com/in/kemisings',
    ]);
    // The changed link: the site's standard words and badge, no label, no glyph.
    const changed = rows.first();
    await expect(changed).not.toHaveAttribute('data-label');
    await expect(changed.locator('.studio-link__title')).toHaveText(
      contracts.linkRowWords('website'),
    );
    await expect(changed.locator('[data-glyph]')).toHaveCount(0);
    await expect(changed).toHaveAccessibleName(
      /^Visit my website\s+kemisings\.com\s+\(opens in a new tab\)$/,
    );
    await expect(page.getByText('Book a call')).toHaveCount(0);
    // The links whose address didn't change keep their labels.
    await expect(rows.nth(1)).toHaveAttribute('data-label', 'view-services');
    await expect(rows.nth(2)).toHaveAttribute('data-label', 'connect-linkedin');
    expect(await geometryProblems(page)).toEqual([]);
  } finally {
    await stack?.stop();
  }
});

/**
 * A template's labels split into lab pages of at most 7 rows (Pro's 8 links, less the X the page
 * adds), each label on a site no other row of its page has (a website is one page per label), as
 * template-pages.ts assigns them: labels with the fewest sites first, each the first free site.
 */
function rowPages(contracts: Contracts, labels: readonly string[]): string[][] {
  const sites = (label: string) =>
    (contracts.LINK_LABELS as Record<string, { sites: readonly string[] }>)[
      label
    ]!.sites;
  const pages: { rows: string[]; taken: Set<string> }[] = [];
  for (const label of [...labels].sort(
    (a, b) => sites(a).length - sites(b).length,
  )) {
    const fits = (p: (typeof pages)[number]) =>
      p.rows.length < 7 &&
      (sites(label).some((s) => !p.taken.has(s)) ||
        sites(label)[0] === 'website');
    let home = pages.find(fits);
    if (!home) pages.push((home = { rows: [], taken: new Set() }));
    home.rows.push(label);
    home.taken.add(
      sites(label).find((s) => !home!.taken.has(s)) ?? sites(label)[0]!,
    );
  }
  return pages.map((p) => p.rows);
}

test('at 320 in both styles the longest label of each template is one line', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { contracts } = await studioModules();
  await page.setViewportSize({ width: 320, height: 800 });
  const styles = new Set<string>();
  for (const id of TEMPLATE_IDS) {
    const t = contracts.STUDIO_TEMPLATES[id];
    styles.add(t.style);
    // Every label of the template on its own style's rows (labels show only there, §7.4).
    const titles: {
      label: string;
      width: number;
      height: number;
      lineHeight: number;
    }[] = [];
    for (const rows of rowPages(contracts, t.linkLabels)) {
      await openLab(page, LAB(id, `&rows=${rows.join(',')}`));
      const shown = await page
        .locator('.studio-link[data-label]')
        .evaluateAll((links) =>
          links.map((link) => {
            const title = link.querySelector('.studio-link__title')!;
            const words = document.createRange();
            words.selectNodeContents(title);
            return {
              label: (link as HTMLElement).dataset.label!,
              width: words.getBoundingClientRect().width,
              height: title.getBoundingClientRect().height,
              lineHeight: parseFloat(getComputedStyle(title).lineHeight),
            };
          }),
        );
      expect(shown.map((r) => r.label).sort(), `${id}: ${rows}`).toEqual(
        [...rows].sort(),
      );
      titles.push(...shown);
    }
    expect(titles.map((r) => r.label).sort(), id).toEqual(
      [...t.linkLabels].sort(),
    );
    const longest = titles.reduce((a, b) => (b.width > a.width ? b : a));
    const words = (label: string) =>
      (contracts.TEMPLATE_COPY.link as Record<string, string>)[label];
    expect(
      longest.height,
      `${id} (${t.style}): its longest label, "${words(longest.label)}" (${longest.width.toFixed(1)} px), on one line`,
    ).toBe(longest.lineHeight);
    for (const r of titles)
      expect(r.height, `${id}: "${words(r.label)}" on one line`).toBe(
        r.lineHeight,
      );
  }
  expect([...styles].sort()).toEqual(['creator', 'professional']);
});

test('every template page labels its suggested rows; glyph discs keep a CanvasText border in forced colours', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { contracts } = await studioModules();
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const id of TEMPLATE_IDS) {
      const t = contracts.STUDIO_TEMPLATES[id];
      const glyphs = t.suggestedRows.flatMap((label) => {
        const glyph = contracts.LINK_LABELS[label].glyph;
        return glyph ? [glyph] : [];
      });
      for (const forcedColors of ['none', 'active'] as const) {
        const where = `${id}, forced colours ${forcedColors}`;
        await page.emulateMedia({ forcedColors });
        await page.goto(`${stack.origin}/@tpl${id}`);
        await page.locator('.studio[data-style]').waitFor();
        expect(
          (
            await page
              .locator('.studio-rows .studio-link[data-label]')
              .evaluateAll((els) =>
                els.map((el) => (el as HTMLElement).dataset.label!),
              )
          ).sort(),
          where,
        ).toEqual([...t.suggestedRows].sort());
        const discs = await page.locator('[data-glyph]').evaluateAll((els) => {
          const probe = document.createElement('span');
          probe.style.color = 'CanvasText';
          document.body.append(probe);
          const canvasText = getComputedStyle(probe).color;
          probe.remove();
          return els.map((el) => {
            const cs = getComputedStyle(el);
            const svg = el.querySelector('svg')!;
            const box = svg.getBoundingClientRect();
            return {
              glyph: el.getAttribute('data-glyph'),
              hidden: el.getAttribute('aria-hidden'),
              size: [Math.round(box.width), Math.round(box.height)],
              stroke: getComputedStyle(svg).stroke,
              colour: cs.color,
              edge: `${cs.borderTopStyle} ${cs.borderTopWidth} ${cs.borderTopColor}`,
              canvasText,
            };
          });
        });
        expect(discs.map((d) => d.glyph).sort(), where).toEqual(
          [...glyphs].sort(),
        );
        for (const d of discs) {
          expect(d.hidden, where).toBe('true');
          await look(() => {
            expect(d.size, where).toEqual([16, 16]);
            // The glyph is drawn in the disc's own colour.
            expect(d.stroke, where).toBe(d.colour);
          });
          if (forcedColors === 'active')
            expect(d.edge, where).toBe(`solid 1px ${d.canvasText}`);
        }
        expect(await glyphDiscProblems(page), where).toEqual([]);
      }
    }
  } finally {
    await stack?.stop();
  }
});

test("the lab's &rows= labels a label named twice once", async ({ page }) => {
  await openLab(
    page,
    LAB('consultant', '&rows=book-a-call,book-a-call,view-services'),
  );
  expect(
    await page
      .locator('.studio-rows .studio-link[data-label]')
      .evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).dataset.label!),
      ),
  ).toEqual(['view-services', 'book-a-call']);
});

test('glyphDiscProblems flags a labelled row that lost its glyph', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, LAB('consultant'));
  expect(await glyphDiscProblems(page)).toEqual([]);
  // One disc empty, then every disc gone.
  await page.evaluate(() =>
    document.querySelector('[data-glyph="calendar"] svg')!.remove(),
  );
  expect(await glyphDiscProblems(page)).toEqual([
    'the book-a-call row shows no calendar glyph',
  ]);
  await page.evaluate(() =>
    document.querySelectorAll('[data-glyph]').forEach((el) => el.remove()),
  );
  expect(await glyphDiscProblems(page)).toEqual([
    'no glyph disc on the page (2 labelled rows want one)',
    'the book-a-call row shows no calendar glyph',
    'the view-services row shows no grid glyph',
  ]);
});

for (const id of TEMPLATE_IDS)
  test(`designTests are empty on /@tpl${id}`, async ({ page }) => {
    test.setTimeout(300_000);
    let stack: Stack | undefined;
    try {
      stack = await startStack('test');
      await expectDesignTestsClean(
        await designTests(page, `${stack.origin}/@tpl${id}`),
      );
    } finally {
      await stack?.stop();
    }
  });

// Ruling T6-a (WCAG 2.5.3): a labelled row has no aria-label. Its name is the words it shows, the
// label then the handle (a website's address once), then ", {Site}, opens in a new tab"; the badge's
// letters and the glyph stay out of it. The browser puts a space before the first comma (" , ") at
// the hidden span's edge, which screen readers don't voice.
test('every labelled row is named by its words, then its site and the new tab', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { contracts } = await studioModules();
  await page.setViewportSize({ width: 390, height: 844 });
  const seen: string[] = [];
  for (const id of TEMPLATE_IDS) {
    await openLab(page, LAB(id));
    const rows = page.locator('.studio-rows .studio-link[data-label]');
    expect(await rows.count(), id).toBeGreaterThan(0);
    for (const row of await rows.all()) {
      await expect(row, id).not.toHaveAttribute('aria-label');
      const label = (await row.getAttribute('data-label'))!;
      const href = (await row.getAttribute('href'))!;
      const site =
        contracts.SOCIAL_PLATFORMS[contracts.detectPlatform(href)!].label;
      const sub = await row.locator('.studio-link__sub').allInnerTexts();
      const words = (contracts.TEMPLATE_COPY.link as Record<string, string>)[
        label
      ];
      await expect(row, id).toHaveAccessibleName(
        named([words, ...sub].join(' '), site),
      );
      seen.push(`${[words, ...sub].join(' ')}, ${site}, opens in a new tab`);
    }
  }
  // The forms the ruling names: a handle, a website's address once, no handle.
  expect(seen).toContain(
    'Watch on YouTube @kemisings, YouTube, opens in a new tab',
  );
  expect(seen).toContain(
    'Book a call kemisings.com, Website, opens in a new tab',
  );
  expect(seen).toContain(
    'Contact support, WhatsApp channel, opens in a new tab',
  );
});

// The render matrix (spec §13, §14.2; plan Task 6): each template's page, in light and in dark, at
// 320, 390, 768, 1024 and 1440 px: axe finds nothing, nothing runs past the screen (measured on
// clientWidth, AGENTS), and no text is clipped, overlapped or cut short (geometryProblems). The
// lab's template page is the published page's render with a chosen mode (&mode=).
const MATRIX_WIDTHS = [320, 390, 768, 1024, 1440] as const;

for (const id of TEMPLATE_IDS)
  test(`template ${id} renders cleanly at 320, 390, 768, 1024 and 1440, light and dark`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    for (const mode of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openLab(page, LAB(id, `&mode=${mode}`));
      await expect(page.locator('.studio')).toHaveAttribute('data-mode', mode);
      for (const width of MATRIX_WIDTHS) {
        const where = `${id}, ${mode} at ${width}px`;
        await page.setViewportSize({ width, height: 900 });
        expect(await geometryProblems(page, '.studio'), where).toEqual([]);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
          `${where}: no horizontal overflow`,
        ).toBe(true);
        await expectAccessible(page);
      }
    }
  });

// The chrome every template keeps (spec §13; owner 19 Nov and 27 Nov): on each published /@tpl<id>
// page the header is the TipMe logo alone (no menu button, no Sign in; the site footer below keeps
// its links), nothing is marked verified,
// and "Powered by tipme" is there, named "Powered by TipMe".
test('no menu button, no Sign in, no verified mark, "Powered by tipme" present on every template', async ({
  page,
}) => {
  test.setTimeout(180_000);
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const id of TEMPLATE_IDS) {
        const where = `/@tpl${id} at ${width}px`;
        await page.goto(`${stack.origin}/@tpl${id}`);
        await page.locator('.studio[data-style]').waitFor();
        const header = page.locator('header.site-header');
        await expect(header, where).toHaveCount(1);
        await expect(header.getByRole('button'), where).toHaveCount(0);
        await expect(
          header.locator('.menu-toggle').first(),
          where,
        ).toBeHidden();
        await expect(
          page.getByRole('button', { name: /menu/i }),
          where,
        ).toHaveCount(0);
        await expect(
          header.getByRole('link', { name: /^sign in$/i }),
          where,
        ).toHaveCount(0);
        await expect(
          header.getByRole('button', { name: /^sign in$/i }),
          where,
        ).toHaveCount(0);
        await expect(
          header.getByRole('link', { name: 'TipMe home' }),
          where,
        ).toBeVisible();
        // No verified mark: no such words, and no name, title or class that says so.
        await expect(page.locator('body'), where).not.toContainText(
          /verified/i,
        );
        expect(
          await page
            .locator(
              '[aria-label*="verified" i], [title*="verified" i], [class*="verified" i], [data-verified]',
            )
            .count(),
          where,
        ).toBe(0);
        const powered = page.locator('.studio-powered');
        await expect(powered, where).toHaveCount(1);
        await expect(powered, where).toHaveAccessibleName('Powered by TipMe');
        await expect(powered, where).toHaveAttribute('href', '/');
        await powered.scrollIntoViewIfNeeded();
        await expect(powered, where).toBeVisible();
      }
    }
  } finally {
    await stack?.stop();
  }
});
