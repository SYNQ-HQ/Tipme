import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, look, lookOnly } from './helpers';

// The site header over the cover (owner, 18 Nov 2026: "this header should be transparent or blend
// into the theme on the hero"). Where a styled page starts with a full-bleed cover, the header sits
// over it, transparent, its words white on a soft scrim (over Signboard's band, the band's label
// colour); once the hero has scrolled past it is solid in the page's bg again. CSS only: a
// scroll-driven animation, which Chromium runs. Sprint's desktop keeps today's header (its photo is
// the left half, beside the name). On a tip page (the lab stands in for one) the header is the
// TipMe logo alone (owner, 19 Nov 2026; profile-header.spec.ts). A pale hero in light mode takes
// the header blended, with no scrim (owner, 5 Dec 2026; below).

type Case = { style: string; label: string; query: string; band?: boolean };
const CASES: Case[] = [
  { style: 'stage', label: 'stage', query: 'style=stage&mode=light' },
  {
    style: 'stage',
    label: 'stage (gradient)',
    query: 'style=stage&mode=light&cover=gradient',
  },
  { style: 'horizon', label: 'horizon', query: 'style=horizon&mode=light' },
  { style: 'sprint', label: 'sprint', query: 'style=sprint&mode=light' },
  {
    style: 'signboard',
    label: 'signboard (band)',
    query: 'style=signboard&mode=light',
    band: true,
  },
  {
    style: 'signboard',
    label: 'signboard (photo)',
    query: 'style=signboard&mode=light&cover=yours',
  },
  { style: 'clear', label: 'clear (photo)', query: 'style=clear&mode=light' },
  {
    style: 'clear',
    label: 'clear (cover art)',
    query: 'style=clear&mode=light&yours=design',
  },
];

/**
 * A computed colour as rgb() and alpha. Chromium serialises color-mix() in srgb as
 * `color(srgb r g b / a)` with 0..1 channels.
 */
const rgba = (value: string) => {
  const css = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (css)
    return {
      rgb: `rgb(${css[1]}, ${css[2]}, ${css[3]})`,
      a: Number(css[4] ?? 1),
    };
  const srgb =
    /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(value);
  if (!srgb) throw new Error(`not a colour: ${value}`);
  const [r, g, b] = [srgb[1], srgb[2], srgb[3]].map((c) =>
    Math.round(Number(c) * 255),
  );
  return { rgb: `rgb(${r}, ${g}, ${b})`, a: Number(srgb[4] ?? 1) };
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The page's tokens as the browser resolves colours, and the header and hero as drawn. */
const state = (page: Page) =>
  page.evaluate(() => {
    const studio = document.querySelector('.studio')!;
    const resolve = (name: string) => {
      const probe = document.createElement('i');
      probe.style.color = getComputedStyle(studio).getPropertyValue(name);
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const header = document.querySelector('.site-header')!;
    // The page's first full-bleed part (a page that starts on bg has none: 0).
    const hero = document.querySelector(
      '.studio-page > :is(.studio-hero, .studio-cover:not([data-cover="plain"]), .studio-band)',
    );
    const box = hero?.getBoundingClientRect() ?? { top: 0, bottom: 0 };
    // Whatever the header bar draws: the logo alone on a tip page (the menu's keys are not drawn).
    const keys = [
      ...header.querySelectorAll<HTMLElement>(
        '.nav-shell > .brand, .nav-shell > .menu-toggle, .site-nav > a, .who__button',
      ),
    ].filter((el) => el.getClientRects().length > 0);
    return {
      bg: resolve('--studio-bg'),
      fg: resolve('--studio-fg'),
      accLabel: resolve('--studio-accLabel'),
      background: getComputedStyle(header).backgroundColor,
      color: getComputedStyle(header).color,
      headerBottom: header.getBoundingClientRect().bottom,
      heroTop: box.top,
      heroBottom: box.bottom + scrollY,
      keys: keys.length,
      keysBottom: Math.max(
        ...keys.map((k) => k.getBoundingClientRect().bottom),
      ),
      // The logo's purple part as drawn (its accent: globals.css .wordmark::after).
      wordmark: getComputedStyle(
        header.querySelector('.nav-shell > .brand .wordmark')!,
        '::after',
      ).backgroundColor,
      // The frosted glass past the hero: the header's own layer (::after).
      glass: (() => {
        const g = getComputedStyle(header, '::after');
        return {
          display: g.display,
          opacity: g.opacity,
          background: g.backgroundColor,
          blur: g.backdropFilter,
          line: `${g.borderBottomWidth} ${g.borderBottomStyle} ${g.borderBottomColor}`,
        };
      })(),
      line: resolve('--studio-line'),
    };
  });

// A phone, a tablet (the wide header's links over the cover; Sprint's cover still edge to edge)
// and a desktop.
for (const width of [390, 820, 1440])
  for (const { style, label, query, band } of CASES) {
    const name = `${label} at ${width}`;
    test(`the header sits over the cover at the top of ${name}, solid once past`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`/dev/studio-lab?${query}`);
      await page.locator('.studio[data-style]').waitFor();
      const top = await state(page);
      if (style === 'sprint' && width >= 1024) {
        // Desktop Sprint: today's header, solid in bg above the half-width photo.
        expect(top.heroTop).toBe(top.headerBottom);
        await look(() => {
          expect(top.background).toBe(top.bg);
          expect(top.wordmark).toBe('rgb(122, 50, 249)');
          expect(top.glass.display).toBe('none');
        });
        await expectAccessible(page);
        return;
      }
      // The cover runs up under the header.
      expect(top.heroTop).toBeLessThanOrEqual(0);
      expect(top.heroTop).toBeLessThanOrEqual(top.headerBottom);
      await look(() => {
        expect(top.background).toBe('rgba(0, 0, 0, 0)');
        expect(top.glass.opacity).toBe('0');
        // White over the scrim, or the band's label colour; the wordmark in the same ink.
        const ink = band ? top.accLabel : 'rgb(255, 255, 255)';
        expect(top.color).toBe(ink);
        expect(top.wordmark).toBe(ink);
      });
      // The logo alone, ending where the unit test proves the scrim (72 px).
      expect(top.keys).toBe(1);
      expect(top.keysBottom).toBeLessThanOrEqual(72);
      await expectAccessible(page);

      // Past the hero: frosted glass (the owner: "keep it fixed but kind of make it glassy when
      // you scroll"), today's words, the purple "me", still at the top of the screen. Read
      // together, once the scroll has been drawn.
      await page.evaluate((y) => window.scrollTo(0, y), top.heroBottom + 40);
      await look(async () => {
        await expect
          .poll(async () => {
            const s = await state(page);
            return [s.background, s.color, s.wordmark, s.glass.opacity];
          })
          .toEqual(['rgba(0, 0, 0, 0)', top.fg, 'rgb(122, 50, 249)', '1']);
        const past = await state(page);
        // The page's bg, translucent, over a blur, with a hairline in the page's line colour.
        expect(past.glass.blur).toMatch(/blur\(\d+px\)/);
        const glass = rgba(past.glass.background);
        expect(glass.a, past.glass.background).toBeLessThan(1);
        expect(glass.rgb).toBe(past.bg);
        // A hairline: 0.5 px, which a 1x screen draws as 1 px.
        expect(past.glass.line).toMatch(
          new RegExp(`^(0\\.5|1)px solid ${esc(past.line)}$`),
        );
      });
      const past = await state(page);
      expect(past.headerBottom).toBe(76);
      expect(past.keys).toBe(1);
      await expectAccessible(page);
    });
  }

// The sticky header covers the top 76 px: a Tip button scrolled under it is out of sight, so the
// phone's Tip bar shows (the bar's observer leaves the header's strip out of the screen).
for (const query of ['style=stage&mode=light', 'style=horizon&mode=light'])
  test(`the Tip bar shows once the in-page Tip is under the header (${query})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/dev/studio-lab?${query}`);
    const form = page.locator('form[data-skin]');
    await form.waitFor();
    await expect(form).toHaveAttribute('data-bar', 'hidden');
    const tip = form.locator('.composer-action .composer-submit');
    // The button's foot 12 px above the header's: wholly under the header, still in the window.
    await tip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      window.scrollBy({ top: box.bottom - (76 - 12), behavior: 'instant' });
    });
    expect(
      await tip.evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
    ).toBe(64);
    await expect(form).toHaveAttribute('data-bar', 'shown');
    await expect(page.locator('.tip-bar')).toBeVisible();
  });

test('the focus ring on the logo shows over the cover and on bg', async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto('/dev/studio-lab?style=stage&mode=light');
    await page.locator('.studio[data-style]').waitFor();
    // The logo is the header's one stop, straight after the skip link.
    await page.locator('body').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const logo = page
      .locator('.site-header')
      .getByRole('link', { name: 'TipMe home' });
    await expect(logo, `${width}`).toBeFocused();
    await expect(logo, `${width}`).toHaveCSS('outline-style', 'solid');
    await look(() =>
      expect(logo, `${width}`).toHaveCSS('outline-color', 'rgb(255, 255, 255)'),
    );
    const { heroBottom, fg } = await state(page);
    await page.evaluate((y) => window.scrollTo(0, y), heroBottom + 40);
    await expect(logo, `${width}`).toHaveCSS('outline-style', 'solid');
    await look(() => expect(logo, `${width}`).toHaveCSS('outline-color', fg));
  }
});

test('with reduced motion the header switches once the hero is gone, with no fade', async ({
  page,
}) => {
  // Read entirely through the header's colours and glass: the exact look.
  lookOnly();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/studio-lab?style=stage&mode=light');
  await page.locator('.studio[data-style]').waitFor();
  const { heroBottom, fg } = await state(page);
  // Inside the change's range (the hero's foot 30 px under the header): no glass yet.
  await page.evaluate((y) => window.scrollTo(0, y), heroBottom - 76 - 30);
  await expect
    .poll(async () => (await state(page)).heroBottom)
    .toBe(heroBottom);
  const mid = await state(page);
  expect([mid.glass.opacity, mid.color]).toEqual(['0', 'rgb(255, 255, 255)']);
  // Once the hero has gone: the glass and today's words, at once.
  await page.evaluate((y) => window.scrollTo(0, y), heroBottom);
  await expect
    .poll(async () => {
      const s = await state(page);
      return [s.glass.opacity, s.color];
    })
    .toEqual(['1', fg]);
});

// The header blended into a pale hero (owner, 5 Dec 2026): Creator's and Professional's light
// gradients, Clear's light tint and Horizon's name on card. Transparent at the top with the hero's
// colour behind it (no white band), the logo in the page's own ink with its purple "me", no scrim;
// past the hero, the same frosted glass. The hero's words stay where today's solid header leaves
// them (dark mode keeps today's header, so it is the reference), and nothing shifts.
const BLENDS = [
  { label: 'creator (gradient)', query: 'style=creator&cover=gradient' },
  { label: 'creator (no photo)', query: 'style=creator&yours=design' },
  {
    label: 'professional (gradient)',
    query: 'style=professional&cover=gradient',
  },
  { label: 'clear (gradient)', query: 'style=clear&cover=gradient' },
  { label: 'horizon (gradient)', query: 'style=horizon&cover=gradient' },
  { label: 'horizon (plain)', query: 'style=horizon&cover=plain' },
];

/** Where the page's name sits, and the layout shift since load. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
    let shift = 0;
    for (const e of performance.getEntriesByType('layout-shift') as unknown as {
      value: number;
      hadRecentInput: boolean;
    }[])
      if (!e.hadRecentInput) shift += e.value;
    const name = document.querySelector('.studio-name')!;
    return {
      nameTop: Math.round(name.getBoundingClientRect().top + scrollY),
      shift,
      scrim: getComputedStyle(
        document.querySelector('.site-header')!,
        '::before',
      ).content,
    };
  });

for (const width of [390, 820, 1440])
  for (const { label, query } of BLENDS)
    test(`the header blends into ${label} at ${width}, light, and turns to glass past it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      // Today's solid header (dark mode keeps it): where the name sits under it.
      await page.goto(`/dev/studio-lab?${query}&mode=dark`);
      await page.locator('.studio[data-style]').waitFor();
      expect(await page.locator('[data-header]').count(), 'dark').toBe(0);
      const solid = await settled(page);

      await page.goto(`/dev/studio-lab?${query}&mode=light`);
      await page.locator('.studio[data-header="blend"]').waitFor();
      const top = await state(page);
      const at = await settled(page);
      await look(() => {
        expect(top.background).toBe('rgba(0, 0, 0, 0)');
        expect(top.glass.opacity).toBe('0');
        // No scrim: the logo is in the page's own ink, with TipMe's purple "me".
        expect(at.scrim).toBe('none');
        expect(top.color).toBe(top.fg);
        expect(top.wordmark).toBe('rgb(122, 50, 249)');
      });
      // The hero runs up under the header: no band of bg above it.
      expect(top.heroTop).toBeLessThanOrEqual(0);
      // The name stays where today's header leaves it, and nothing moved while the page loaded.
      expect(at.nameTop).toBe(solid.nameTop);
      expect(at.shift).toBeLessThan(0.01);
      expect(top.keys).toBe(1);
      await expectAccessible(page);

      await page.evaluate((y) => window.scrollTo(0, y), top.heroBottom + 40);
      await look(async () => {
        await expect
          .poll(async () => {
            const s = await state(page);
            return [s.background, s.color, s.wordmark, s.glass.opacity];
          })
          .toEqual(['rgba(0, 0, 0, 0)', top.fg, 'rgb(122, 50, 249)', '1']);
        const past = await state(page);
        expect(rgba(past.glass.background).rgb).toBe(past.bg);
      });
      expect((await state(page)).headerBottom).toBe(76);
    });

// Auto (5 Dec 2026): the page can't know the visitor's scheme, CSS can. A light visitor gets the
// blended header; a dark one gets exactly today's dark header (the same page in Dark is the
// reference). No script.
test.describe('an Auto Creator gradient page', () => {
  const AUTO = '/dev/studio-lab?style=creator&cover=gradient&mode=auto';
  const DARK = '/dev/studio-lab?style=creator&cover=gradient&mode=dark';

  test.describe('to a light visitor', () => {
    test.use({ colorScheme: 'light' });
    test('blends the header into the gradient', async ({ page }) => {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(AUTO);
        await page.locator('.studio[data-header="blend"]').waitFor();
        const top = await state(page);
        expect(top.heroTop, `${width}`).toBeLessThanOrEqual(0);
        await look(async () => {
          expect(top.background, `${width}`).toBe('rgba(0, 0, 0, 0)');
          expect(top.glass.opacity, `${width}`).toBe('0');
          expect(top.color, `${width}`).toBe(top.fg);
          expect(top.wordmark, `${width}`).toBe('rgb(122, 50, 249)');
          expect((await settled(page)).scrim, `${width}`).toBe('none');
          await page.evaluate(
            (y) => window.scrollTo(0, y),
            top.heroBottom + 40,
          );
          await expect
            .poll(async () => (await state(page)).glass.opacity)
            .toBe('1');
        });
      }
    });
  });

  test.describe('to a dark visitor', () => {
    test.use({ colorScheme: 'dark' });
    test('shows today’s dark header, as the page in Dark does', async ({
      page,
    }) => {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(DARK);
        await page.locator('.studio[data-style]').waitFor();
        const today = await state(page);
        const todayAt = await settled(page);
        await page.goto(AUTO);
        await page.locator('.studio[data-header="blend"]').waitFor();
        const auto = await state(page);
        const autoAt = await settled(page);
        await expect(page.locator('.site-header'), `${width}`).toHaveCSS(
          'position',
          'relative',
        );
        expect(auto.background, `${width}`).toBe(auto.bg);
        expect(auto.glass.display, `${width}`).toBe('none');
        for (const key of [
          'bg',
          'background',
          'color',
          'wordmark',
          'heroTop',
          'headerBottom',
        ] as const)
          expect(auto[key], `${width} ${key}`).toBe(today[key]);
        expect(autoAt.nameTop, `${width}`).toBe(todayAt.nameTop);
        expect(autoAt.shift, `${width}`).toBeLessThan(0.01);
        await expectAccessible(page);
      }
    });
  });
});

// Auto to a dark visitor, every other pale hero (Creator above): today's dark header, and the hero
// not lifted under it, exactly as the same page in Dark.
test.describe('Auto pages to a dark visitor', () => {
  test.use({ colorScheme: 'dark' });
  for (const query of [
    'style=professional&cover=gradient',
    'style=clear&cover=gradient',
    'style=horizon&cover=gradient',
    'style=horizon&cover=plain',
  ])
    test(`${query}: today’s dark header, the hero where Dark has it`, async ({
      page,
    }) => {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/dev/studio-lab?${query}&mode=dark`);
        await page.locator('.studio[data-style]').waitFor();
        const today = await state(page);
        const todayAt = await settled(page);
        await page.goto(`/dev/studio-lab?${query}&mode=auto`);
        await page.locator('.studio[data-header="blend"]').waitFor();
        const auto = await state(page);
        const autoAt = await settled(page);
        await expect(page.locator('.site-header'), `${width}`).toHaveCSS(
          'position',
          'relative',
        );
        expect(auto.glass.display, `${width}`).toBe('none');
        // Not lifted: the hero starts below the header, where Dark has it.
        expect(auto.heroTop, `${width}`).toBe(auto.headerBottom);
        for (const key of [
          'bg',
          'background',
          'color',
          'wordmark',
          'heroTop',
          'headerBottom',
        ] as const)
          expect(auto[key], `${width} ${key}`).toBe(today[key]);
        expect(autoAt.nameTop, `${width}`).toBe(todayAt.nameTop);
      }
    });
});

test('pages that start on bg, Classic and pages without a style keep today’s header', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of [
    'style=journal&mode=light',
    'style=linen&mode=light',
    'style=tiles&mode=light',
    // Dark mode keeps today's header over a gradient (Auto: below).
    'style=clear&mode=dark&cover=gradient',
    'style=horizon&mode=dark&cover=gradient',
    'style=creator&mode=dark&cover=gradient',
    // Professional's cover art is today's art, in any colours: its header stays solid.
    'style=professional&mode=light&yours=design',
  ]) {
    await page.goto(`/dev/studio-lab?${query}`);
    await page.locator('.studio[data-style]').waitFor();
    expect(await page.locator('[data-header]').count(), query).toBe(0);
    const s = await state(page);
    expect(s.background, query).toBe(s.bg);
    await expect(page.locator('.site-header'), query).toHaveCSS(
      'position',
      'relative',
    );
  }
  // Classic with choices, and a profile with no style: the site's own header, as today.
  await page.goto('/dev/studio-lab?style=classic&mode=dark&accent=green');
  await page.locator('[data-style="classic"]').waitFor();
  await expect(page.locator('.site-header')).toHaveCSS('position', 'relative');
  expect(await page.locator('[data-header]').count()).toBe(0);
  await page.goto('/@tobi');
  await expect(page.locator('.site-header')).toHaveCSS('position', 'relative');
  await look(() =>
    expect(page.locator('.site-header')).toHaveCSS(
      'background-color',
      'rgb(243, 242, 238)',
    ),
  );
  expect(await page.locator('[data-header]').count()).toBe(0);
});

test('with reduced transparency asked for, the header past the hero is solid bg, not glass', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'Asks for reduced transparency through the Chromium DevTools protocol',
  );
  // Chromium has no Playwright switch for it yet: the media feature, set through the protocol.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/studio-lab?style=stage&mode=light');
  await page.locator('.studio[data-style]').waitFor();
  expect(
    await page.evaluate(
      () => matchMedia('(prefers-reduced-transparency: reduce)').matches,
    ),
  ).toBe(true);
  const { heroBottom, bg } = await state(page);
  await page.evaluate((y) => window.scrollTo(0, y), heroBottom + 40);
  await expect.poll(async () => (await state(page)).glass.opacity).toBe('1');
  const past = await state(page);
  expect(rgba(past.glass.background)).toEqual({ rgb: bg, a: 1 });
  expect(past.glass.blur).toBe('none');
});
