import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport, look } from './helpers';
import { geometryProblems, settled, studioModules } from './studio-probes';
import { STUDIO_STYLE_IDS } from '../../packages/contracts/src/studio-styles';
import {
  LINK_CASES,
  LINKS_OF,
  startStack,
  type Stack,
} from './profile-fixtures';

// Page Studio styles, PR 2a (spec 2026-11-17-page-studio-styles §8, §9, §13, §14.3). Each style's
// lab example (LAB_STYLE_EXAMPLES: default accent, natural mode, a generated cover photo, a text,
// a quote, three photos, links on) renders through the real StudioStylePage around the real tip
// form. Every style the registry lists is tested, so a new one is covered with no list to edit.
// Classic (PR 2b, §9.1) is today's page with its choices: its root is `main.profile-page`, its form today's.
const STYLES = STUDIO_STYLE_IDS;

const ready = async (page: Page) => {
  await page.locator('[data-style]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
};

for (const style of STYLES) {
  test(`${style} keeps the tip form's behaviour`, async ({
    page,
    browserName,
  }) => {
    // Creator's and Professional's in-page Tips are named by the words they show, "Support my work
    // Give, tip or appreciate ₦…" and "Send a ₦… tip" (addendum §6.5, ruling S-R5).
    const tipName =
      style === 'creator'
        ? /^Support my work/
        : style === 'professional'
          ? /^Send a\b/
          : /^Tip/;
    // The standard page's form, read on a seeded Free page (the lab sends the same standard
    // amounts, since it passes none).
    const read = async () => {
      const form = page
        .locator('form')
        .filter({ has: page.locator('fieldset') });
      const amounts = await form
        .locator('.tm-amount-choice input')
        .evaluateAll((inputs) =>
          inputs
            .filter((i) => (i as HTMLInputElement).value !== 'other')
            .map((i) => i.getAttribute('aria-label')),
        );
      return { form, amounts };
    };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/@tobi');
    const standard = await read();
    const standardOther = await page
      .getByLabel(/^Other amount/)
      .evaluate((i) => (i as HTMLInputElement).labels?.[0]?.textContent);
    await page.getByLabel(/^Other amount/).fill('1,000');
    await standard.form.getByRole('button', { name: /^Tip/ }).click();
    const standardError = await standard.form
      .locator('.tm-field-error')
      .first()
      .textContent();
    const standardFee = await standard.form
      .locator('.composer-trust, .composer-action__partner')
      .allTextContents();

    await page.goto(`/dev/studio-lab?style=${style}`);
    await ready(page);
    // Each style's one no-sideways-scroll check, at a 390 phone: it was part of the per-style
    // "renders cleanly" test, removed with the other look-only tests (owner, 15 Dec).
    await page.setViewportSize({ width: 390, height: 900 });
    await settled(page);
    expect(await fitsViewport(page), `${style} at 390px`).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await settled(page);
    const styled = await read();
    expect(styled.amounts).toEqual(standard.amounts);
    expect(styled.amounts.length).toBeGreaterThan(0);
    if (style === 'classic') {
      // Classic keeps today's form: "Other amount", shown as on the standard page, no "Custom".
      await expect(
        styled.form.getByRole('radio', { name: 'Custom' }),
      ).toHaveCount(0);
      const other = page.getByLabel(/^Other amount/);
      await expect(other).toBeVisible();
      expect(
        await other.evaluate(
          (i) => (i as HTMLInputElement).labels?.[0]?.textContent,
        ),
      ).toBe(standardOther);
      await other.fill('1,000');
      await styled.form.getByRole('button', { name: /^Tip/ }).click();
      await expect(styled.form.locator('.tm-field-error').first()).toHaveText(
        standardError!,
      );
      expect(
        await styled.form
          .locator('.composer-trust, .composer-action__partner')
          .allTextContents(),
      ).toEqual(standardFee);
      await styled.form.locator('.tm-amount-choice').first().click();
      await expect(
        styled.form.getByRole('button', { name: /^Tip/ }),
      ).toContainText(styled.amounts[0]!.replace(' NGN', ''));
      return;
    }
    // The fourth choice reads "Custom" and reveals today's Other-amount field.
    const custom = styled.form.getByRole('radio', { name: 'Custom' });
    await expect(custom).toHaveCount(1);
    const other = page.getByLabel(/^Other amount/);
    await expect(other).toBeHidden();
    // From the keyboard, arrowing onto Custom reveals the field but leaves focus in the group
    // (WCAG 3.2.2: choosing is not a change of context).
    const first = styled.form.getByRole('radio').first();
    await first.focus();
    for (let i = 0; i < styled.amounts.length; i += 1)
      await page.keyboard.press('ArrowRight');
    await expect(custom).toBeChecked();
    await expect(custom).toBeFocused();
    await expect(other).toBeVisible();
    // A click on Custom takes the supporter straight to the field.
    await first.check({ force: true });
    await expect(other).toBeHidden();
    await other.evaluate((field) =>
      field.addEventListener(
        'focus',
        () => field.setAttribute('data-e2e-focused', ''),
        { once: true },
      ),
    );
    await styled.form.locator('label', { hasText: 'Custom' }).click();
    await expect(custom).toBeChecked();
    await expect(other).toBeVisible();
    // It got the focus. The WebKit build for Linux (the nightly run) then hands it to the radio;
    // the one for Mac and iPhone, which people use, leaves it in the field.
    await expect(other).toHaveAttribute('data-e2e-focused', '');
    if (browserName !== 'webkit' || process.platform === 'darwin')
      await expect(other).toBeFocused();
    expect(
      await other.evaluate(
        (i) => (i as HTMLInputElement).labels?.[0]?.textContent,
      ),
    ).toBe(standardOther);
    // A below-minimum amount shows today's error, word for word.
    await other.fill('1,000');
    await styled.form
      .locator('.composer-action')
      .getByRole('button', { name: tipName })
      .click();
    await expect(styled.form.locator('.tm-field-error').first()).toHaveText(
      standardError!,
    );
    // The lines beside the Tip button are the standard page's.
    expect(
      await styled.form
        .locator('.composer-trust, .composer-action__partner')
        .allTextContents(),
    ).toEqual(standardFee);
    // Choosing a preset again hides the field and carries the amount into the label.
    await styled.form.locator('.tm-amount-choice').first().click();
    await expect(other).toBeHidden();
    await expect(
      styled.form
        .locator('.composer-action')
        .getByRole('button', { name: tipName }),
    ).toContainText(styled.amounts[0]!.replace(' NGN', ''));
  });
}

// Ruling V: the probe excuses a one-line ellipsis only where the markup opts in (data-truncate),
// and never on a name, an amount or a Tip label, so clipping there can't hide.
test('the layout probe still catches a truncated name, amount or Tip label', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  for (const [selector, what] of [
    ['.studio-name', 'name'],
    ['.studio-tip .tm-amount-choice > span', 'amount'],
    ['.studio-tip .composer-submit', 'Tip'],
  ] as const) {
    await page.goto('/dev/studio-lab?style=journal');
    await ready(page);
    expect(await geometryProblems(page), `${what} before`).toEqual([]);
    await page
      .locator(selector)
      .first()
      .evaluate((el) => {
        el.setAttribute('data-truncate', '');
        Object.assign((el as HTMLElement).style, {
          width: '24px',
          minWidth: '0',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        });
      });
    expect(
      (await geometryProblems(page)).length,
      `a clipped ${what} is reported`,
    ).toBeGreaterThan(0);
  }
  // A marked link handle that truncates is a drawn ellipsis, not a fault.
  await page.goto('/dev/studio-lab?style=linen');
  await ready(page);
  await page.setViewportSize({ width: 320, height: 900 });
  await expect(
    page.locator('.studio-link__sub[data-truncate]').first(),
  ).toBeAttached();
  expect(await geometryProblems(page)).toEqual([]);
});

test(`Horizon's "Send a tip" scrolls to and focuses the Tip area; "See links" scrolls to the links and is absent without links`, async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/dev/studio-lab?style=horizon');
    await ready(page);
    const inView = (selector: string) =>
      page.locator(selector).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < window.innerHeight;
      });
    expect(await inView('.studio-tip'), `${width}`).toBe(false);
    await page.getByRole('link', { name: 'Send a tip' }).click();
    await expect(page.locator('#studio-tip')).toBeFocused();
    await expect.poll(() => inView('.studio-tip'), `${width}`).toBe(true);
    // From there the keyboard moves on into the amounts.
    await page.keyboard.press('Tab');
    await expect(
      page.locator('.studio-tip .tm-amount-choice input').first(),
    ).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('link', { name: 'See links' }).click();
    await expect.poll(() => inView('#studio-links'), `${width}`).toBe(true);
    // The glass link's focus ring is white (§4.4).
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('link', { name: 'See links' }).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await look(async () =>
      expect(
        await page
          .getByRole('link', { name: 'See links' })
          .evaluate((el) => getComputedStyle(el).outlineColor),
      ).toBe('rgb(255, 255, 255)'),
    );
  }
  await page.goto('/dev/studio-lab?style=horizon&links=0');
  await ready(page);
  await expect(page.getByRole('link', { name: 'Send a tip' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'See links' })).toHaveCount(0);
  await expect(page.locator('#studio-links')).toHaveCount(0);
});

test(`Horizon's Tip area shows its focus when reached from "Send a tip" by keyboard`, async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/studio-lab?style=horizon');
  await ready(page);
  await page.getByRole('link', { name: 'Send a tip' }).focus();
  await page.keyboard.press('Enter');
  const tip = page.locator('#studio-tip');
  await expect(tip).toBeFocused();
  const ring = await tip.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      style: cs.outlineStyle,
      width: parseFloat(cs.outlineWidth),
      shadow: cs.boxShadow,
    };
  });
  expect(
    (ring.style !== 'none' && ring.width >= 2) || ring.shadow !== 'none',
    JSON.stringify(ring),
  ).toBe(true);
});

// Fix round 2 (controller ruling Y): Horizon's own "Send a tip" is a Tip action, so the phone's
// bar stays down while it is in view too, and shows once it and the in-page Tip have both gone.
test(`Horizon's phone bar waits until both "Send a tip" and the in-page Tip are out of view`, async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dev/studio-lab?style=horizon');
  await ready(page);
  const form = page.locator('form[data-skin]');
  const bar = page.locator('.tip-bar');
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  await expect(page.getByRole('link', { name: 'Send a tip' })).toBeInViewport();
  await expect(bar).toBeHidden();
  // Past the hero, with the in-page Tip on screen: still down.
  await page.locator('.studio-tip .composer-submit').scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  // Past both: up.
  await page.locator('.studio-foot').scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'shown');
  await expect(bar).toBeVisible();
  // Back to the top: down again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  // Other styles keep §8's rule: Stage's bar shows as soon as its in-page Tip leaves.
  await page.goto('/dev/studio-lab?style=stage');
  await ready(page);
  await page.locator('.studio-foot').scrollIntoViewIfNeeded();
  await expect(page.locator('form[data-skin]')).toHaveAttribute(
    'data-bar',
    'shown',
  );
});

test('Signboard and Tiles draw focus 3 px out; inside the Tip tile the ring is accLabel', async ({
  page,
}) => {
  const { contracts } = await studioModules();
  const rgb = (hex: string) =>
    `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  for (const style of ['signboard', 'tiles', 'sprint'] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/dev/studio-lab?style=${style}`);
    await ready(page);
    const tokens = contracts.studioTokens(style, null).light;
    // A link, from the keyboard.
    await page.locator('.studio-link').first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    // Polled: the site eases outlines in, so a single read can land mid-way.
    const ring = () =>
      page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement!);
        return [
          cs.outlineStyle,
          cs.outlineWidth,
          cs.outlineOffset,
          cs.outlineColor,
        ];
      });
    // A visible ring is focus (enforced); its width, offset and colour are look.
    await expect
      .poll(async () => (await ring())[0], { message: style })
      .toBe('solid');
    await look(() =>
      expect
        .poll(ring, { message: style })
        .toEqual([
          'solid',
          '2px',
          style === 'sprint' ? '2px' : '3px',
          rgb(tokens.accText as string),
        ]),
    );
    // The in-page Tip, from the keyboard.
    await page.locator('.studio-tip .composer-submit').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const tip = () =>
      page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement!);
        return [cs.outlineStyle, cs.outlineColor];
      });
    await expect
      .poll(async () => (await tip())[0], { message: style })
      .toBe('solid');
    await look(() =>
      expect
        .poll(tip, { message: style })
        .toEqual([
          'solid',
          rgb(
            (style === 'tiles' ? tokens.tileFocus : tokens.accText) as string,
          ),
        ]),
    );
  }
});

// Fix round 1 (PR 2e review).

test('the phone bar stays down while the name is in view (ruling AA): Sprint with a long name', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = 'Olúwadámilọ́lá Ọ̀ṣúnfúnmiláyọ̀-Adébáyọ̀';
  await page.goto(
    `/dev/studio-lab?style=sprint&name=${encodeURIComponent(name)}`,
  );
  await ready(page);
  const form = page.locator('form[data-skin]');
  // On load the in-page Tip is below the fold, but the name is in view: no bar over it.
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  await expect(page.locator('.tip-bar')).toBeHidden();
  // Past the name, with the in-page Tip on screen: still down.
  await page.locator('.studio-tip .composer-submit').scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  // Past both: up.
  await page.locator('.studio-foot').scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'shown');
  await expect(page.locator('.tip-bar')).toBeVisible();
  // Every new style waits on its own name the same way.
  for (const style of ['signboard', 'tiles', 'clear']) {
    await page.goto(`/dev/studio-lab?style=${style}`);
    await ready(page);
    await page.locator('.studio-name').scrollIntoViewIfNeeded();
    await expect(page.locator('form[data-skin]'), style).toHaveAttribute(
      'data-bar',
      'hidden',
    );
  }
});

// ---------------------------------------------------------------------------------------------
// Creator (addendum 2026-11-27-studio-creator-professional §6, §7.1; Creator plan Task 3) and the
// owner's rule of 28 Nov: contrast, visibility (targets, nothing clipped, forced colours, 200%
// zoom), smoothness (CLS, transform/opacity only, reduced motion) and fluidity (320 to 1440).

const CREATOR = '/dev/studio-lab?style=creator';
const boxOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        top: r.top + scrollY,
        bottom: r.bottom + scrollY,
        left: r.left,
        right: r.right,
        width: r.width,
        height: r.height,
      };
    });
/** Creator's parts in the order §9.6 fixes: identity, icon row, chips, Tip, rows, blocks, Powered by, footer. */
const CREATOR_ORDER = [
  '.studio-identity',
  '.studio-icons',
  '.studio-tip .amount-options',
  '.studio-tip .composer-action .composer-submit',
  '.studio-rows',
  '.studio-section',
  '.studio-powered',
  '.profile-foot',
];

test("Creator's DOM order holds at 390 and 1440, and the sticky bar watches the in-page Tip", async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(CREATOR);
    await ready(page);
    // Document order, and on a phone reading order down the page too.
    const order = await page.evaluate((selectors) => {
      const els = selectors.map((s) => document.querySelector(s));
      return els.every(
        (el, i) =>
          el &&
          (i === 0 ||
            els[i - 1]!.compareDocumentPosition(el) &
              Node.DOCUMENT_POSITION_FOLLOWING),
      );
    }, CREATOR_ORDER);
    expect(order, `document order at ${width}`).toBe(true);
    const tops = [];
    for (const selector of CREATOR_ORDER)
      tops.push((await boxOf(page, selector)).top);
    if (width === 390)
      expect(
        [...tops].sort((a, b) => a - b),
        'down the page',
      ).toEqual(tops);
    else {
      // A desktop: identity, icons and Tip in the 420 column on the left; rows and blocks beside
      // it in the main column (gap 80), Powered by and the footer under both.
      const side = await boxOf(page, '.studio-side');
      const main = await boxOf(page, '.studio-grid');
      expect(Math.round(side.width)).toBe(420);
      expect(Math.round(main.left - side.right)).toBe(80);
      expect(Math.round(main.width)).toBe(540);
      for (const s of CREATOR_ORDER.slice(0, 4))
        expect((await boxOf(page, s)).right, s).toBeLessThanOrEqual(
          side.right + 0.5,
        );
      for (const s of CREATOR_ORDER.slice(4, 6))
        expect((await boxOf(page, s)).left, s).toBeGreaterThanOrEqual(
          main.left - 0.5,
        );
      expect(tops[6]!).toBeGreaterThan(Math.max(side.bottom, main.bottom));
    }
  }
  // The phone's bar: down while the in-page Tip is on screen, up once it has scrolled away.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(CREATOR);
  await ready(page);
  const form = page.locator('form[data-skin="creator"]');
  const tip = page.locator('.studio-tip .composer-action .composer-submit');
  await tip.scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  await page.evaluate(() =>
    scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: 'instant',
    }),
  );
  await expect(form).toHaveAttribute('data-bar', 'shown');
  const pill = page.locator('.tip-bar__button');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveText(/^Tip ₦/);
  expect((await pill.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await tip.scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
});

test('Creator renders each visible link exactly once in every link case', async ({
  page,
}) => {
  test.setTimeout(120_000);
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const links of LINK_CASES) {
        await page.goto(`${stack.origin}/@creatorlinks${links}`);
        await page.locator('.studio[data-style="creator"]').waitFor();
        const shown = await page
          .locator('.studio a[href^="http"]')
          .evaluateAll((as) =>
            as
              .filter((a) => (a as HTMLElement).offsetParent !== null)
              .map((a) => a.getAttribute('href')),
          );
        const want = LINKS_OF[links].map((l) => l.url);
        expect([...shown].sort(), `${links} at ${width}`).toEqual(
          [...want].sort(),
        );
        // None drawn twice, none hidden in a copy.
        for (const url of want)
          await expect(
            page.locator(`.studio a[href="${url}"]`),
            `${links} ${url}`,
          ).toHaveCount(1);
        await expect(page.locator('.studio-icons')).toHaveCount(
          links === 'none' || links === 'onerow' || links === 'allrow' ? 0 : 1,
        );
        await expect(page.locator('.studio-rows')).toHaveCount(
          links === 'none' || links === 'oneicon' || links === 'allicon'
            ? 0
            : 1,
        );
        expect(await geometryProblems(page), `${links} at ${width}`).toEqual(
          [],
        );
      }
      // The featured Instagram is the first row, not an icon (Review Focus 1).
      await page.goto(`${stack.origin}/@creatorlinksmixed`);
      await page.locator('.studio-rows').waitFor();
      await expect(
        page.locator('.studio-rows .studio-link').first(),
      ).toHaveAttribute('href', 'https://www.instagram.com/kemisings');
      await expect(
        page.locator('.studio-icons a[href*="instagram.com"]'),
      ).toHaveCount(0);
      // Eight links make two rows of icons at most, never sideways scroll.
      expect(await fitsViewport(page)).toBe(true);
    }
  } finally {
    await stack?.stop();
  }
});

// Creator's name is its phone LCP. Fading it in from opacity 0 held the LCP until the fade ran
// (2.7 s in perf:lab against the 2000 ms budget, Task 5), so the name rises by transform alone.
test("Creator's name, its likely LCP, never starts invisible", async ({
  page,
}) => {
  for (const motion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(CREATOR);
    await ready(page);
    const faded = await page.locator('.studio-name').evaluate((el) =>
      el
        .getAnimations()
        .flatMap(
          (a) => (a.effect as KeyframeEffect | null)?.getKeyframes() ?? [],
        )
        .some((k) => 'opacity' in k),
    );
    expect(faded, motion).toBe(false);
  }
});

test('while a tip starts, Creator\'s Tip reads "Starting your tip…"', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Hold the quote and the start: the in-between state stays on screen.
  await page.route('**/v1/tip-quotes', () => undefined);
  await page.route('**/v1/tip-intents', () => undefined);
  await page.goto(CREATOR);
  await ready(page);
  const tip = page.locator('.studio-tip .composer-action .composer-submit');
  await page.locator('.studio-tip .tm-amount-choice').first().click();
  await expect(tip).toHaveAccessibleName(
    /^Support my work Give, tip or appreciate ₦/,
  );
  await tip.click();
  await expect(tip).toHaveText('Starting your tip…');
  await expect(tip).toHaveAccessibleName('Starting your tip…');
  await expect(tip).toHaveAttribute('aria-busy', 'true');
  expect(await geometryProblems(page)).toEqual([]);
});

// The owner's rule of 28 Nov, for Creator and Professional alike: targets, forced colours (every
// control keeps a drawn edge, the sticky pill included, and "Powered by tipme" stays in the
// system's ink), fluidity from 320 to 1440 and 200% zoom, and smoothness at 320, 390 and 1440.
const OWN = (style: 'creator' | 'professional') =>
  `/dev/studio-lab?style=${style}`;
for (const style of ['creator', 'professional'] as const) {
  const name = style === 'creator' ? 'Creator' : 'Professional';
  test(`${name}'s targets are at least 44 px, and its parts stay visible under forced colours`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${OWN(style)}&links=8`);
    await ready(page);
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.studio-icon, .studio-link, .studio-powered, .studio-tip .tm-amount-choice > span, .studio-tip .composer-submit',
        ),
      ]
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { what: el.className, w: r.width, h: r.height };
        })
        .filter((r) => r.w < 44 || r.h < 44),
    );
    expect(small).toEqual([]);
    const tip = await boxOf(page, '.studio-tip .composer-submit');
    expect(tip.height).toBeGreaterThanOrEqual(style === 'creator' ? 72 : 56);
    // The targets above are checked in WebKit too; the rest is forced colours only.
    test.skip(
      browserName === 'webkit',
      'WebKit, like Safari, has no forced-colours mode: it never swaps in system colours',
    );
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(`${OWN(style)}&links=8`);
    await ready(page);
    // Forced colours drop fills: every control keeps a drawn edge, in a colour that shows.
    const edges = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.studio-icon, .studio-link, .studio-tip .tm-amount-choice > span, .studio-tip .composer-submit, .tip-bar__button',
        ),
      ].map((el) => {
        const cs = getComputedStyle(el);
        return {
          what: el.className,
          border:
            cs.borderTopStyle !== 'none' &&
            parseFloat(cs.borderTopWidth) >= 1 &&
            !/^rgba\(.*, 0\)$|^transparent$/.test(cs.borderTopColor),
        };
      }),
    );
    expect(edges.length).toBeGreaterThan(10);
    for (const e of edges) expect(e.border, e.what).toBe(true);
    // "Powered by tipme": its words and the wordmark in the system's ink, on the system's canvas.
    const powered = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'CanvasText';
      probe.style.backgroundColor = 'Canvas';
      document.body.append(probe);
      const ink = getComputedStyle(probe).color;
      const canvas = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const link = document.querySelector('.studio-powered')!;
      const mark = document.querySelector('.studio-powered__mark')!;
      return {
        ink,
        canvas,
        words: getComputedStyle(link).color,
        mark: getComputedStyle(mark, '::before').backgroundColor,
      };
    });
    expect(powered.mark).toBe(powered.ink);
    expect(powered.words).not.toBe(powered.canvas);
    expect(await geometryProblems(page)).toEqual([]);
  });

  test(`${name} is fluid from 320 to 1440 and at 200% zoom, with nothing clipped`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const mode of ['dark', 'light'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${OWN(style)}&mode=${mode}&links=8`);
      await ready(page);
      // 640 is a 1280 screen at 200% zoom (WCAG 1.4.4, 1.4.10).
      for (const width of [
        320, 360, 390, 430, 600, 640, 768, 900, 1024, 1280, 1440,
      ]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await geometryProblems(page), `${mode} at ${width}`).toEqual([]);
        expect(await fitsViewport(page), `${mode} at ${width}`).toBe(true);
      }
    }
  });

  test(`${name} loads without layout shift at 320, 390 and 1440, moves only by transform and opacity, and honours reduced motion`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      (window as unknown as { cls: number }).cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[])
          if (!e.hadRecentInput)
            (window as unknown as { cls: number }).cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    for (const motion of ['no-preference', 'reduce'] as const)
      for (const width of [320, 390, 1440]) {
        await page.emulateMedia({ reducedMotion: motion });
        await page.setViewportSize({ width, height: 900 });
        await page.goto(OWN(style));
        await ready(page);
        await page.waitForFunction(() =>
          [...document.images].every((i) => i.loading === 'lazy' || i.complete),
        );
        await settled(page);
        expect(
          await page.evaluate(() => (window as unknown as { cls: number }).cls),
          `${motion} at ${width}`,
        ).toBeLessThan(0.1);
        // Every animation and transition the page runs moves transform or opacity only.
        const props = await page.evaluate(() => {
          const out = new Set<string>();
          for (const el of document.querySelectorAll('.studio *')) {
            const cs = getComputedStyle(el);
            const durations = cs.transitionDuration.split(',');
            cs.transitionProperty.split(',').forEach((p, i) => {
              const d = durations[i % durations.length]!;
              // Under reduced motion the site sets every transition to 0s (globals.css):
              // under 1 ms nothing moves.
              if (parseFloat(d) >= 0.001)
                out.add(`${p.trim()} (${el.className})`);
            });
          }
          for (const a of document.getAnimations()) {
            const effect = a.effect as KeyframeEffect | null;
            if (
              !(a instanceof CSSAnimation) ||
              !effect?.target?.closest('.studio')
            )
              continue;
            for (const k of effect.getKeyframes())
              for (const p of Object.keys(k))
                if (
                  !['offset', 'easing', 'composite', 'computedOffset'].includes(
                    p,
                  )
                )
                  out.add(`${p} (${a.animationName})`);
          }
          return [...out];
        });
        // The frame's sticky bar shows with visibility (a step, not a fade), as every style's
        // does; translate and scale are transforms.
        for (const p of props)
          expect(
            ['transform', 'translate', 'scale', 'opacity', 'visibility'],
            `${p} at ${width}`,
          ).toContain(p.replace(/ \(.*$/, ''));
        if (motion === 'no-preference') continue;
        // Reduced motion: Creator's avatar fades only and its name stays still (it never fades:
        // see the LCP test below); nothing scales when pressed.
        if (style === 'creator') {
          await look(async () =>
            expect(
              await page
                .locator('.studio-identity .studio-avatar')
                .evaluate((el) => getComputedStyle(el).animationName),
            ).toBe('studio-creator-fade'),
          );
          expect(
            await page
              .locator('.studio-name')
              .evaluate((el) => getComputedStyle(el).animationName),
          ).toBe('none');
        }
        const tip = page.locator('.studio-tip .composer-submit');
        await tip.scrollIntoViewIfNeeded();
        await tip.hover();
        await page.mouse.down();
        expect(
          await tip.evaluate((el) => getComputedStyle(el).transform),
          `at ${width}`,
        ).toBe('none');
        // Released off the button: no click, so no tip starts.
        await page.mouse.move(1, 1);
        await page.mouse.up();
      }
  });
}

// Ruling S-R5 (design-board audit, WCAG 2.5.3): each name is what shows. The Tip is named by both
// its lines and the amount; an icon link by its site and handle, never the badge's letters; "Powered
// by tipme" as two words and the brand. And axe finds nothing on Creator, light or dark.
test("Creator's names are the words it shows, and axe finds nothing in light or dark", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const mode of ['light', 'dark'] as const)
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${CREATOR}&mode=${mode}&links=8`);
      await ready(page);
      const tip = page.locator('.studio-tip .composer-action .composer-submit');
      const shown = (await tip.evaluate((b) => (b as HTMLElement).innerText))
        .replace(/\s+/g, ' ')
        .trim();
      expect(shown).toBe('Support my work Give, tip or appreciate ₦2,000');
      await expect(tip).toHaveAccessibleName(shown);
      await expect(tip).not.toHaveAttribute('aria-label');
      // The icon row's links: the site and handle; the badge letters stay out of the tree.
      await expect(
        page.locator('.studio-icons a[href*="instagram.com"]'),
      ).toHaveAccessibleName('Instagram: @kemisings, opens in a new tab');
      await expect(
        page.locator('.studio-icons a[href*="tiktok.com"]'),
      ).toHaveAccessibleName('TikTok: @kemisings, opens in a new tab');
      expect(
        await page
          .locator('.studio-icons .link-badge')
          .evaluateAll((badges) =>
            badges.every((b) => b.getAttribute('aria-hidden') === 'true'),
          ),
      ).toBe(true);
      await expect(page.locator('.studio-powered')).toHaveAccessibleName(
        'Powered by TipMe',
      );
      // Axe: no violation at all (so none serious or critical), light and dark.
      await expectAccessible(page);
    }
});

// ---------------------------------------------------------------------------------------------
// Professional (addendum 2026-11-27-studio-creator-professional §6.5, §6.6, §7.2; Creator plan
// Task 4; the canvas board "Professional · phone"): the card rising over the cover holds the
// identity, the icon row, the link rows, the chips, the "Send a tip" pill and "Powered by tipme";
// the blocks follow the card.

const PROFESSIONAL = '/dev/studio-lab?style=professional';
const PROFESSIONAL_ORDER = [
  '.studio-card .studio-identity',
  '.studio-card .studio-icons',
  '.studio-card .studio-rows',
  '.studio-card .studio-tip .amount-options',
  '.studio-card .studio-tip .composer-action .composer-submit',
  '.studio-card .studio-powered',
  '.studio-grid .studio-section',
  '.profile-foot',
];

test("Professional's DOM order holds at 390 and 1440, and the sticky bar watches the in-page Tip", async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(PROFESSIONAL);
    await ready(page);
    const order = await page.evaluate((selectors) => {
      const els = selectors.map((s) => document.querySelector(s));
      return els.every(
        (el, i) =>
          el &&
          (i === 0 ||
            els[i - 1]!.compareDocumentPosition(el) &
              Node.DOCUMENT_POSITION_FOLLOWING),
      );
    }, PROFESSIONAL_ORDER);
    expect(order, `document order at ${width}`).toBe(true);
    const cover = await boxOf(page, '.studio-cover');
    const card = await boxOf(page, '.studio-card');
    // The card rises 112 over the photo's foot on a phone, 160 on a desktop (§7.2).
    expect(Math.round(cover.bottom - card.top), `rise at ${width}`).toBe(
      width === 390 ? 112 : 160,
    );
    // The avatar sits centred on the card's top edge.
    const avatar = await boxOf(page, '.studio-avatar');
    expect(
      Math.abs(avatar.top + avatar.height / 2 - card.top),
    ).toBeLessThanOrEqual(1);
    expect(Math.round(avatar.height)).toBe(width === 390 ? 96 : 120);
    const blocks = await boxOf(page, '.studio-grid');
    expect(blocks.top).toBeGreaterThanOrEqual(card.bottom);
    const tops = [];
    for (const selector of PROFESSIONAL_ORDER)
      tops.push((await boxOf(page, selector)).top);
    if (width === 390) {
      // Inset 12 from the screen's edges; down the page in reading order.
      expect(Math.round(card.left)).toBe(12);
      expect(Math.round(card.width)).toBe(366);
      expect(
        [...tops].sort((a, b) => a - b),
        'down the page',
      ).toEqual(tops);
    } else {
      // A 960 card: the identity and icon row on the left; the rows, chips, Tip and Powered by in
      // the right column (400), gap 56; the blocks in one centred column of 640 below it.
      expect(Math.round(card.width)).toBe(960);
      const side = await boxOf(page, '.studio-card__side');
      const main = await boxOf(page, '.studio-card__main');
      expect(Math.round(main.width)).toBe(400);
      expect(Math.round(main.left - side.right)).toBe(56);
      for (const s of PROFESSIONAL_ORDER.slice(0, 2))
        expect((await boxOf(page, s)).right, s).toBeLessThanOrEqual(
          side.right + 0.5,
        );
      for (const s of PROFESSIONAL_ORDER.slice(2, 6)) {
        const r = await boxOf(page, s);
        expect(r.left, s).toBeGreaterThanOrEqual(main.left - 0.5);
        expect(r.right, s).toBeLessThanOrEqual(main.right + 0.5);
      }
      expect(Math.round(blocks.width)).toBe(640);
      expect(
        Math.abs(blocks.left + blocks.width / 2 - (card.left + card.width / 2)),
      ).toBeLessThanOrEqual(1);
    }
  }
  // The phone's bar: down while the in-page Tip is on screen, up once it has scrolled away.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PROFESSIONAL);
  await ready(page);
  const form = page.locator('form[data-skin="professional"]');
  const tip = page.locator('.studio-tip .composer-action .composer-submit');
  await tip.scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
  await page.evaluate(() =>
    scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: 'instant',
    }),
  );
  await expect(form).toHaveAttribute('data-bar', 'shown');
  const pill = page.locator('.tip-bar__button');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveText(/^Tip ₦/);
  expect((await pill.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // The bar is solid bg (§6.5), no glass.
  await look(async () =>
    expect(
      await page
        .locator('.tip-bar')
        .evaluate((el) => getComputedStyle(el).backdropFilter),
    ).toBe('none'),
  );
  await tip.scrollIntoViewIfNeeded();
  await expect(form).toHaveAttribute('data-bar', 'hidden');
});

test('Professional renders each visible link exactly once in every link case', async ({
  page,
}) => {
  test.setTimeout(120_000);
  let stack: Stack | undefined;
  try {
    stack = await startStack('test');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const links of LINK_CASES) {
        await page.goto(`${stack.origin}/@professionallinks${links}`);
        await page.locator('.studio[data-style="professional"]').waitFor();
        const shown = await page
          .locator('.studio a[href^="http"]')
          .evaluateAll((as) =>
            as
              .filter((a) => (a as HTMLElement).offsetParent !== null)
              .map((a) => a.getAttribute('href')),
          );
        const want = LINKS_OF[links].map((l) => l.url);
        expect([...shown].sort(), `${links} at ${width}`).toEqual(
          [...want].sort(),
        );
        for (const url of want)
          await expect(
            page.locator(`.studio a[href="${url}"]`),
            `${links} ${url}`,
          ).toHaveCount(1);
        // Every link sits inside the card.
        await expect(
          page.locator('.studio a[href^="http"]:not(.studio-card *)'),
        ).toHaveCount(0);
        await expect(page.locator('.studio-icons')).toHaveCount(
          links === 'none' || links === 'onerow' || links === 'allrow' ? 0 : 1,
        );
        await expect(page.locator('.studio-rows')).toHaveCount(
          links === 'none' || links === 'oneicon' || links === 'allicon'
            ? 0
            : 1,
        );
        expect(await geometryProblems(page), `${links} at ${width}`).toEqual(
          [],
        );
      }
      await page.goto(`${stack.origin}/@professionallinksmixed`);
      await page.locator('.studio-rows').waitFor();
      await expect(
        page.locator('.studio-rows .studio-link').first(),
      ).toHaveAttribute('href', 'https://www.instagram.com/kemisings');
      await expect(
        page.locator('.studio-icons a[href*="instagram.com"]'),
      ).toHaveCount(0);
      expect(await fitsViewport(page)).toBe(true);
    }
  } finally {
    await stack?.stop();
  }
});

test('while a tip starts, Professional\'s pill reads "Starting your tip…"', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/v1/tip-quotes', () => undefined);
  await page.route('**/v1/tip-intents', () => undefined);
  await page.goto(PROFESSIONAL);
  await ready(page);
  const tip = page.locator('.studio-tip .composer-action .composer-submit');
  await page.locator('.studio-tip .tm-amount-choice').first().click();
  await expect(tip).toHaveAccessibleName(/^Send a ₦[\d,]+ tip$/);
  await tip.click();
  await expect(tip).toHaveText('Starting your tip…');
  await expect(tip).toHaveAccessibleName('Starting your tip…');
  await expect(tip).toHaveAttribute('aria-busy', 'true');
  expect(await geometryProblems(page)).toEqual([]);
});

// Ruling S-R5: the pill is named by the words it shows, the heart decoration; icon links by site and
// handle, never the badge's letters; "Powered by tipme" as "Powered by TipMe". Axe finds nothing.
test("Professional's names are the words it shows, and axe finds nothing in light or dark", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const mode of ['light', 'dark'] as const)
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${PROFESSIONAL}&mode=${mode}&links=8`);
      await ready(page);
      const tip = page.locator('.studio-tip .composer-action .composer-submit');
      const shown = (await tip.evaluate((b) => (b as HTMLElement).innerText))
        .replace(/\s+/g, ' ')
        .trim();
      expect(shown).toBe('Send a ₦2,000 tip');
      await expect(tip).toHaveAccessibleName(shown);
      await expect(tip).not.toHaveAttribute('aria-label');
      await expect(tip.locator('.tip-skin__heart')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
      await expect(
        page.locator('.studio-icons a[href*="instagram.com"]'),
      ).toHaveAccessibleName('Instagram: @kemisings, opens in a new tab');
      expect(
        await page
          .locator('.studio-icons .link-badge')
          .evaluateAll((badges) =>
            badges.every((b) => b.getAttribute('aria-hidden') === 'true'),
          ),
      ).toBe(true);
      await expect(page.locator('.studio-powered')).toHaveAccessibleName(
        'Powered by TipMe',
      );
      // No verified mark anywhere (owner).
      await expect(page.locator('.studio')).not.toContainText(/verified/i);
      await expectAccessible(page);
    }
});

// Forced colours drop the selected chip's accText border colour: Professional marks it with a
// Highlight outline as the board draws it.
test("under forced colours Professional's selected chip carries a Highlight outline", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PROFESSIONAL);
  await ready(page);
  const marks = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'Highlight';
    document.body.append(probe);
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    const spans = [
      ...document.querySelectorAll('.studio-tip .tm-amount-choice'),
    ].map((label) => {
      const span = label.querySelector(':scope > span')!;
      const cs = getComputedStyle(span);
      return {
        checked: label.querySelector('input')!.checked,
        style: cs.outlineStyle,
        width: parseFloat(cs.outlineWidth),
        colour: cs.outlineColor,
      };
    });
    return { highlight, spans };
  });
  const checked = marks.spans.filter((m) => m.checked);
  expect(checked.length).toBe(1);
  expect(checked[0]).toMatchObject({
    style: 'solid',
    width: 3,
    colour: marks.highlight,
  });
  for (const m of marks.spans.filter((x) => !x.checked))
    expect(m.style).toBe('none');
});
