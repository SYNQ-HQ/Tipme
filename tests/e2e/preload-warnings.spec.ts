import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { enrolOwner } from './ops-helpers';
import { STYLE_IDS, startStack } from './profile-fixtures';

// Chrome warned "The resource … was preloaded using link preload but not used within a few seconds
// from the window's load event" (owner, 17 Nov 2026). The resource was studio.css: Next.js
// prefetches a visible link to /@username, and the prefetch preloaded that route's stylesheet on
// the dashboard, /ops and /sign-in, where nothing used it. Every main route must load only what it
// uses. Chrome checks once, 3 s after load; the wait gives it 4. Its warning depends on when the
// prefetch lands, so each route is also checked directly: every preloaded stylesheet is applied.
// The routes are checked side by side, each in its own tab of the same browser context (signed in
// when the test is), a few at a time: the 4 s waits overlap instead of adding up.

const PRELOAD_WARNING = /preloaded using link preload but not used/;

async function expectNoUnusedPreloads(page: Page, url: string) {
  const warnings: string[] = [];
  const listen = (message: { text: () => string }) => {
    if (PRELOAD_WARNING.test(message.text())) warnings.push(message.text());
  };
  page.on('console', listen);
  try {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    const { fonts, unusedStyles } = await page.evaluate(() => {
      const path = (href: string) => new URL(href, location.href).pathname;
      const hrefs = (selector: string) =>
        [...document.querySelectorAll<HTMLLinkElement>(selector)].map((l) =>
          path(l.href),
        );
      const applied = new Set(hrefs('link[rel="stylesheet"]'));
      return {
        fonts: hrefs('link[rel="preload"][as="font"]'),
        unusedStyles: hrefs('link[rel="preload"][as="style"]').filter(
          (href) => !applied.has(href),
        ),
      };
    });
    test.info().annotations.push({
      type: 'preloads',
      description: `${url}: fonts ${JSON.stringify(fonts)}`,
    });
    expect
      .soft(warnings, `${url}: Chrome's unused-preload warnings`)
      .toEqual([]);
    expect
      .soft(unusedStyles, `${url}: stylesheets preloaded but not applied`)
      .toEqual([]);
    return fonts;
  } finally {
    page.off('console', listen);
  }
}

/** Tabs open at once: enough to overlap the waits, few enough not to load a CI runner. */
const SIDE_BY_SIDE = 4;

/**
 * Runs `check` on each URL in its own new tab of `page`'s context, at most SIDE_BY_SIDE at a time,
 * and returns the results in URL order. Each tab keeps the same per-route checks.
 */
async function sideBySide<T>(
  page: Page,
  urls: string[],
  check: (tab: Page, url: string) => Promise<T>,
): Promise<T[]> {
  const results: T[] = new Array(urls.length);
  let next = 0;
  const lane = async () => {
    while (next < urls.length) {
      const index = next++;
      const tab = await page.context().newPage();
      try {
        results[index] = await check(tab, urls[index]!);
      } finally {
        await tab.close();
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(SIDE_BY_SIDE, urls.length) }, lane),
  );
  return results;
}

test.describe('no unused preloads', () => {
  test.setTimeout(120_000);

  test('public pages', async ({ page }) => {
    await sideBySide(page, ['/', '/sign-in', '/@tobi'], expectNoUnusedPreloads);
  });

  test('dashboard, and public pages while signed in', async ({
    page,
  }, testInfo) => {
    // Not made live: the dashboard links to the page either way, which is what prefetched it.
    await signUpRecipient(page, testInfo, { live: false });
    await sideBySide(
      page,
      ['/dashboard', '/dashboard/settings', '/', '/@tobi'],
      expectNoUnusedPreloads,
    );
  });

  test('admin pages', async ({ page }, testInfo) => {
    await enrolOwner(page, testInfo);
    await sideBySide(page, ['/ops', '/ops/users'], expectNoUnusedPreloads);
  });

  test('Studio pages preload only their own heading font', async ({ page }) => {
    const stack = await startStack('test');
    try {
      // Classic keeps today's fonts and preloads; every other style preloads its name face.
      const styles = STYLE_IDS.filter((id) => id !== 'classic');
      await sideBySide(
        page,
        styles.map((style) => `${stack.origin}/@style${style}`),
        async (tab, url) => {
          const style = url.slice(url.lastIndexOf('/@style') + 7);
          // The preload is in the HTML, ahead of the `@font-face` that uses the file. Safari
          // starts an `@font-face` file the moment the parser meets text in it, without CORS;
          // a preload added later by React (with CORS, as fonts need) doesn't match it, so the
          // file downloaded twice and the preload was "not used" (the warning below).
          // Tabs share this connection, and the wait below is about as long as the server keeps an
          // idle one open: a request sent as it closes is reset, so it is sent again.
          const html = await (
            await tab.request.get(url, { maxRetries: 2 })
          ).text();
          const preloadAt = [...html.matchAll(/<link\b[^>]*>/g)].find(
            ([tag]) =>
              /\brel="preload"/.test(tag) &&
              /\bhref="\/fonts\/studio\/[\w-]+\.woff2"/.test(tag) &&
              /\bcrossorigin=/i.test(tag),
          )?.index;
          expect(preloadAt, `${style}: font preload in the HTML`).toBeDefined();
          expect(
            preloadAt!,
            `${style}: preload before the page's @font-face`,
          ).toBeLessThan(html.indexOf("@font-face{font-family:'Studio "));
          const fonts = await expectNoUnusedPreloads(tab, url);
          expect(
            fonts.filter((f) => f.startsWith('/fonts/studio/')),
            style,
          ).toEqual([
            expect.stringMatching(/^\/fonts\/studio\/[\w-]+\.woff2$/),
          ]);
          // The design still gets its stylesheet (frame.css paints the page in its own colours).
          const painted = await tab.evaluate(() => {
            const probe = document.createElement('i');
            probe.style.color = getComputedStyle(
              document.querySelector('.studio')!,
            ).getPropertyValue('--studio-bg');
            document.body.append(probe);
            const bg = getComputedStyle(probe).color;
            probe.remove();
            return (
              bg === getComputedStyle(document.documentElement).backgroundColor
            );
          });
          expect(painted, style).toBe(true);
        },
      );
    } finally {
      await stack.stop();
    }
  });
});
