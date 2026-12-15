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
  geometryProblems,
  glyphDiscProblems,
  interactionLatency,
  interactionSamples,
  median,
  studioModules,
} from './studio-probes';

// Page templates (spec 2026-11-28-page-templates §6.1, §13, §14.2; plan Task 3). Each phase-1
// template has a published fixture page, /@tpl<id>, and a lab page, /dev/studio-lab?template=<id>.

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

// One template keeps the matrix, as the templates' no-sideways-scroll check; the other five were
// removed with the look-only tests (owner, 15 Dec).
for (const id of ['personal'] as const)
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
