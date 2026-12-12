import { expect, test, type Page } from '@playwright/test';
import { look } from './helpers';
import { startStack, type Stack } from './profile-fixtures';

// Moving on within the site keeps the page someone left mounted, hidden, for the way back (Next 16:
// React's Activity puts an inline `display: none !important` on its top elements). Rules that read
// the page from the outside (`body:has(.profile-page)`, `html:has(.studio[data-header])`) must
// read only the page on screen: leaving a tip page must give the next page its own header, and
// arriving on one must give the tip page's header (the logo alone, over a styled page's cover).

/** Moves within the site as a <Link> does, for the hops with no link on the page. */
const push = async (page: Page, href: string) => {
  await page.evaluate(
    (to) =>
      (
        window as unknown as { next: { router: { push(h: string): void } } }
      ).next.router.push(to),
    href,
  );
  await page.waitForURL((url) => url.pathname === href);
};

/** The way it was left: the old page is still in the document, hidden. */
const expectKeptHidden = async (page: Page, label: string) =>
  expect(
    // Most pages are a <main>; Home is a .lp wrapper that holds its own nav, <main> and footer.
    page.locator(
      'body > main[style*="display: none"], body > .lp[style*="display: none"]',
    ),
    `${label}: Next keeps the page left behind, hidden`,
  ).not.toHaveCount(0);

const header = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector('.site-header')!;
    const style = getComputedStyle(h);
    return {
      background: style.backgroundColor,
      color: style.color,
      position: style.position,
      scrim: getComputedStyle(h, '::before').content,
      glass: getComputedStyle(h, '::after').content,
      logo: getComputedStyle(h.querySelector('.brand__mark')!).height,
      html: getComputedStyle(document.documentElement).backgroundColor,
    };
  });

/** Today's site header on `/` and `/pro`: the full menu, solid, the full-size logo. */
async function expectSiteHeader(page: Page, label: string) {
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'How it works' }),
    label,
  ).toBeVisible();
  await look(async () => {
    const h = await header(page);
    // tokens.css --canvas; the wordmark at 2.5rem (globals.css .brand__mark).
    expect(h.background, `${label}: solid`).toBe('rgb(243, 242, 238)');
    expect(h.scrim, `${label}: no scrim over a cover`).toBe('none');
    expect(h.glass, `${label}: no glass`).toBe('none');
    expect(h.color, `${label}: today's words`).not.toBe('rgb(255, 255, 255)');
    expect(h.logo, `${label}: the full-size logo`).toBe('40px');
    expect(h.html, `${label}: the site's own page colour`).toBe(
      'rgb(243, 242, 238)',
    );
  });
}

/** Home: its own nav and footer, the shared header out of sight, the landing's root state set. */
async function expectLanding(page: Page, label: string) {
  // Visible, not style-free: coming back, React leaves an empty style="" on the shown tree.
  await expect(page.locator('.lp'), label).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Main', exact: true }),
    label,
  ).toBeVisible();
  await expect(page.locator('.site-header'), label).toBeHidden();
  await expect(page.locator('.site-footer'), label).toBeHidden();
  await expect(page.locator('html'), label).toHaveClass(/\btm-landing\b/);
}

const NOGL =
  'Your browser couldn’t start 3D graphics, so the floating objects aren’t shown here.';

/**
 * The hero and the final CTA's WebGL, read on the page on screen: the 3D canvas (the scene makes
 * its own), the poster's fade, the hint, and whether the shader fell back to the gradient.
 */
const webgl = (page: Page) =>
  page.evaluate(() => {
    const lp = document.querySelector(
      'body > .lp:not([style*="display: none"])',
    )!;
    return {
      scenes: lp.querySelectorAll('#stage canvas').length,
      posterGone: lp.querySelector('#poster')!.classList.contains('gone'),
      hint: lp.querySelector('#stageHint')!.textContent,
      shaders: lp.querySelectorAll('#fx canvas').length,
      fxOff: lp.querySelector('#final')!.getAttribute('data-fx') === 'off',
    };
  });

/** Waits for the 3D hero's first frame (the poster fades) or the honest no-WebGL hint. */
const heroSettled = (page: Page, label: string) =>
  expect
    .poll(
      async () => {
        const w = await webgl(page);
        return (w.posterGone && w.scenes === 1) || w.hint === NOGL;
      },
      { message: label, timeout: 45_000 },
    )
    .toBe(true);

/** Everything the landing puts on <html> is gone once another page is on screen. */
async function expectLandingRootCleared(page: Page, label: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const root = document.documentElement;
          return {
            attrs: ['data-theme', 'data-scene', 'data-period', 'data-special']
              .filter((a) => root.hasAttribute(a))
              .join(),
            classes: ['lite', 'js', 'tm-landing']
              .filter((c) => root.classList.contains(c))
              .join(),
          };
        }),
      label,
    )
    .toEqual({ attrs: '', classes: '' });
}

/** A styled page with a photo cover: the logo alone, over the cover, white on its scrim. */
async function expectOverCover(page: Page, label: string) {
  await page.locator('main:not([style]) .studio[data-header="over"]').waitFor();
  await expect(page.locator('.site-header .site-nav'), label).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Open menu' }),
    label,
  ).toHaveCount(0);
  await look(async () => {
    const h = await header(page);
    expect(h.background, `${label}: transparent`).toBe('rgba(0, 0, 0, 0)');
    expect(h.color, `${label}: white over the cover`).toBe(
      'rgb(255, 255, 255)',
    );
    expect(h.scrim, `${label}: the scrim`).not.toBe('none');
  });
}

/** The standard page's header: the logo alone, at the profile's size, solid. */
async function expectStandardTipHeader(page: Page, label: string) {
  await page.locator('main.profile-page:not([style])').waitFor();
  await expect(page.locator('.site-header .site-nav'), label).toBeHidden();
  await look(async () => {
    const h = await header(page);
    expect(h.background, `${label}: solid`).toBe('rgb(243, 242, 238)');
    expect(h.scrim, `${label}: no scrim`).toBe('none');
    expect(h.logo, `${label}: the profile's logo`).toBe('30px');
  });
}

test.describe('on the full stack', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('from the standard tip page to Home, /pro and another tip page', async ({
    page,
  }) => {
    await page.goto('/@ada');
    await expectStandardTipHeader(page, '/@ada');
    await page
      .locator('.site-header')
      .getByRole('link', { name: 'TipMe home' })
      .click();
    await page.waitForURL((url) => url.pathname === '/');
    await expectKeptHidden(page, '/@ada → /');
    await expectLanding(page, '/@ada → /');

    await page.goto('/@ada');
    await page.getByRole('main').waitFor();
    await push(page, '/pro');
    await expectKeptHidden(page, '/@ada → /pro');
    await expectSiteHeader(page, '/@ada → /pro');

    await page.goto('/@ada');
    await page.getByRole('main').waitFor();
    await push(page, '/@tobi');
    await expectStandardTipHeader(page, '/@ada → /@tobi');
  });

  test('from a styled page to Home, /pro and the standard tip page', async ({
    page,
  }) => {
    // The lab stands in for a styled tip page (Stage, a photo cover: the header over it).
    const lab = '/dev/studio-lab?style=stage&mode=light';
    await page.goto(lab);
    await expectOverCover(page, 'the lab');
    await page
      .locator('.site-header')
      .getByRole('link', { name: 'TipMe home' })
      .click();
    await page.waitForURL((url) => url.pathname === '/');
    await expectKeptHidden(page, 'lab → /');
    await expectLanding(page, 'lab → /');

    await page.goto(lab);
    await expectOverCover(page, 'the lab');
    await push(page, '/pro');
    await expectKeptHidden(page, 'lab → /pro');
    await expectSiteHeader(page, 'lab → /pro');

    await page.goto(lab);
    await expectOverCover(page, 'the lab');
    // A styled tip page has no site footer (owner, 5 Dec 2026), so no "Try the demo" link.
    await push(page, '/@ada');
    await expectKeptHidden(page, 'lab → /@ada');
    await expectStandardTipHeader(page, 'lab → /@ada');
  });

  test('from Home to /pro: the shared header returns and the landing leaves nothing on <html>', async ({
    page,
  }) => {
    // The 3D scene starts after load and an idle moment: three.js and the first frame take ~8 s
    // on an idle machine and much longer on a busy one, and it happens twice here.
    test.setTimeout(150_000);
    // Automated browsers get lite Home (no 3D); ?lite=0 turns the 3D back on for this test.
    await page.goto('/?lite=0');
    await expectLanding(page, '/');
    await heroSettled(page, '/: the 3D hero starts');
    const first = await webgl(page);
    await push(page, '/pro');
    await expectKeptHidden(page, '/ → /pro');
    await expectSiteHeader(page, '/ → /pro');
    await expectLandingRootCleared(page, '/ → /pro');
    // And back: the landing sets its state again.
    await push(page, '/?lite=0');
    await expectLanding(page, '/ → /pro → /');
    // The WebGL starts again on the way back, on fresh canvases: the hidden page's effects gave
    // their contexts back, so reusing those canvases left an empty hero (the poster faded, the
    // no-WebGL hint) and the gradient in place of the shader.
    await heroSettled(page, '/ → /pro → /: the 3D hero starts again');
    const back = await webgl(page);
    if (first.hint !== NOGL) {
      expect(back.hint, 'the hint still invites a drag').not.toBe(NOGL);
      expect(back.scenes, 'one 3D canvas, drawn').toBe(1);
      expect(back.posterGone, 'the first frame faded the poster').toBe(true);
    } else {
      expect(back.posterGone, 'no WebGL: the poster stays').toBe(false);
    }
    if (!first.fxOff) {
      await expect
        .poll(async () => (await webgl(page)).shaders, {
          message: 'the shader draws again on a canvas of its own',
          timeout: 45_000,
        })
        .toBe(1);
      expect((await webgl(page)).fxOff, 'no fallback to the gradient').toBe(
        false,
      );
    }
  });

  test('from Home to the standard tip page and to a styled page', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLanding(page, '/');
    await push(page, '/@ada');
    await expectKeptHidden(page, '/ → /@ada');
    await expectStandardTipHeader(page, '/ → /@ada');
    await expectLandingRootCleared(page, '/ → /@ada');

    await page.goto('/');
    await expectLanding(page, '/');
    await page.evaluate(() =>
      (
        window as unknown as { next: { router: { push(h: string): void } } }
      ).next.router.push('/dev/studio-lab?style=stage&mode=light'),
    );
    await page.waitForURL(/\/dev\/studio-lab/);
    await expectOverCover(page, '/ → the lab');
    await expectLandingRootCleared(page, '/ → the lab');
  });
});

test.describe('on a published styled page', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(180_000);
  let stack: Stack;
  test.beforeAll(async () => {
    stack = await startStack('test');
  });
  test.afterAll(async () => {
    await stack.stop();
  });

  test('from /@stylestage to Home, and to another styled tip page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${stack.origin}/@stylestage`);
    await expectOverCover(page, '/@stylestage');
    await page
      .locator('.site-header')
      .getByRole('link', { name: 'TipMe home' })
      .click();
    await page.waitForURL((url) => url.pathname === '/');
    await expectKeptHidden(page, '/@stylestage → /');
    await expectLanding(page, '/@stylestage → /');

    // Stage to Clear on a gradient: Clear starts on its own bg, so the header is solid there.
    await page.goto(`${stack.origin}/@stylestage`);
    await expectOverCover(page, '/@stylestage');
    await push(page, '/@styleclear');
    await page
      .locator('main:not([style]) .studio[data-style="clear"]')
      .waitFor();
    await expectKeptHidden(page, '/@stylestage → /@styleclear');
    const clear = await page.evaluate(() =>
      document
        .querySelector('main:not([style]) .studio')!
        .hasAttribute('data-header'),
    );
    if (clear) await expectOverCover(page, '/@stylestage → /@styleclear');
    else
      await look(async () => {
        const h = await header(page);
        expect(h.background, 'clear: on its bg, not transparent').not.toBe(
          'rgba(0, 0, 0, 0)',
        );
        expect(h.scrim, 'clear: no scrim').toBe('none');
      });
    await expect(page.locator('.site-header .site-nav')).toBeHidden();
  });
});

// Read at the moment the next page arrives, not a frame later. Safari (WebKit's slower frames on
// CI) read the page left behind's header here: reduced motion's global rule gave every element a
// 0.01 ms transition of every property, so the logo's size and the header's colours each started
// a transition from the old page's value, and that is what the browser reported and drew first.
test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the header has the next page’s look the moment it arrives', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const onArrival = (to: string) =>
      page.evaluate(
        (to) =>
          new Promise<{ logo: string; background: string; moving: string[] }>(
            (done) => {
              new MutationObserver((records, observer) => {
                const arrived = records.some((r) =>
                  [...r.addedNodes].some(
                    (n) =>
                      n instanceof HTMLElement &&
                      (n.tagName === 'MAIN' || n.classList.contains('lp')),
                  ),
                );
                if (!arrived) return;
                observer.disconnect();
                const h = document.querySelector('.site-header')!;
                done({
                  logo: getComputedStyle(h.querySelector('.brand__mark')!)
                    .height,
                  background: getComputedStyle(h).backgroundColor,
                  // Transitions only (an animation the header means to run is not a lag), named
                  // by property and element so a failure says what moved.
                  moving: document
                    .getAnimations()
                    .filter(
                      (a): a is CSSTransition =>
                        a instanceof CSSTransition &&
                        h.contains((a.effect as KeyframeEffect).target),
                    )
                    .map(
                      (a) =>
                        `${a.transitionProperty} on ${(a.effect as KeyframeEffect).target?.className}`,
                    ),
                });
              }).observe(document.body, { childList: true });
              (
                window as unknown as {
                  next: { router: { push(h: string): void } };
                }
              ).next.router.push(to);
            },
          ),
        to,
      );

    await page.goto('/@ada');
    await page.locator('main.profile-page:not([style])').waitFor();
    const pro = await onArrival('/pro');
    expect(
      pro.moving,
      '/@ada → /pro: no transition runs in the header',
    ).toEqual([]);
    await look(() =>
      expect(pro.logo, '/@ada → /pro: the full-size logo').toBe('40px'),
    );

    await page.goto('/');
    await page.locator('.lp:not([style])').waitFor();
    const ada = await onArrival('/@ada');
    expect(ada.moving, '/ → /@ada: no transition runs in the header').toEqual(
      [],
    );
    await look(() =>
      expect(ada.logo, "/ → /@ada: the profile's logo").toBe('30px'),
    );

    await page.goto('/dev/studio-lab?style=stage&mode=light');
    await page
      .locator('main:not([style]) .studio[data-header="over"]')
      .waitFor();
    const home = await onArrival('/');
    expect(home.moving, 'lab → /: no transition runs in the header').toEqual(
      [],
    );
    // Home has its own nav; the shared header is out of sight.
    await expectLanding(page, 'lab → /');
  });
});
