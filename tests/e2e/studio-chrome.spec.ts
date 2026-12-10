import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, look, lookOnly, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';

// The site's header on a styled page (owner, 17 Nov 2026, ruling P): it takes the page's own
// neutrals, so nothing sits on the site's paper as a separate band. The header runs into the page
// on its `bg`, words are `fg`/`fg2`; on a tip page the header is the logo alone (owner, 19 Nov
// 2026). The site's footer steps aside on every tip page, styled ones too (owner, 5 Dec 2026): the
// page's own foot row (Report this page, Privacy, Terms) ends it. A page without a style keeps
// today's header and footer, and so does the Studio editor.

const colours = (page: Page) =>
  page.evaluate(() => {
    const studio = getComputedStyle(document.querySelector('.studio')!);
    const css = (sel: string, prop: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).getPropertyValue(prop) : null;
    };
    // A token as the browser resolves a colour, so it compares with computed backgrounds.
    const resolve = (name: string) => {
      const probe = document.createElement('i');
      probe.style.color = studio.getPropertyValue(name);
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    return {
      bg: resolve('--studio-bg'),
      card: resolve('--studio-card'),
      fg: resolve('--studio-fg'),
      header: css('.site-header', 'background-color'),
      html: css('html', 'background-color'),
      // The logo's ink (globals.css .wordmark::before).
      wordmark: getComputedStyle(
        document.querySelector('.site-header .brand__mark')!,
        '::before',
      ).backgroundColor,
    };
  });

for (const width of [390, 1440])
  for (const mode of ['light', 'dark'] as const)
    test(`the header blends into a styled page, with no site footer, at ${width}, ${mode}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      // Clear with no cover starts on the page's own bg (a photo cover puts the header over the
      // cover, a light gradient blends it: studio-header-over-cover.spec.ts).
      await page.goto(`/dev/studio-lab?style=clear&mode=${mode}&cover=plain`);
      await page.locator('.studio[data-style]').waitFor();
      await look(async () => {
        const c = await colours(page);
        expect(c.header).toBe(c.bg);
        expect(c.html).toBe(c.bg);
        // The wordmark's "tip" is the page's text colour, so it reads in dark too.
        expect(c.wordmark).toBe(c.fg);
      });
      // On a tip page (the lab stands in for one) the header is the logo alone (owner, 19 Nov
      // 2026): no menu, keys or phone menu button to colour.
      const header = page.locator('.site-header');
      await expect(header.getByRole('link')).toHaveCount(1);
      await expect(header.getByRole('button')).toHaveCount(0);
      await expectOwnFootOnly(page);
      await expectAccessible(page);
    });

/** A tip page's foot: its own row (Report this page, Privacy, Terms), and no site footer. */
async function expectOwnFootOnly(page: Page) {
  await expect(page.locator('body > .site-footer')).toBeHidden();
  const foot = page.locator('footer.profile-foot');
  await expect(foot).toBeVisible();
  await expect(
    foot.getByRole('button', { name: 'Report this page' }),
  ).toBeVisible();
  await expect(foot.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
    'href',
    '/legal/privacy',
  );
  await expect(foot.getByRole('link', { name: 'Terms' })).toHaveAttribute(
    'href',
    '/legal/terms',
  );
}

// The owner (5 Dec 2026): no site footer on any tip page. Every style, both modes and the
// covers that change the header (photo: over; gradient: blend; plain: none).
for (const style of [
  'clear',
  'journal',
  'stage',
  'signboard',
  'sprint',
  'tiles',
  'linen',
  'horizon',
  'creator',
  'professional',
] as const)
  test(`a ${style} tip page shows no site footer but keeps its own foot row`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const q of ['mode=light', 'mode=dark&cover=gradient', 'cover=plain']) {
      await page.goto(`/dev/studio-lab?style=${style}&${q}`);
      await page.locator('.studio[data-style]').waitFor();
      await expectOwnFootOnly(page);
    }
  });

test('the Studio editor keeps the site footer', async ({ page }, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  // The preview draws the person's styled page in its own document, which hides its own chrome.
  const preview = page.frameLocator('iframe[title="Preview of your page"]');
  await preview.locator('.studio[data-style], .profile-page').first().waitFor();
  await expect(page.locator('body > .site-footer')).toBeVisible();
});

test('a page without a style keeps the site header and footer exactly', async ({
  page,
}) => {
  lookOnly();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/legal/terms');
  // tokens.css: --canvas #f3f2ee, --surface-raised #fffefa, the wordmark's black.
  await expect(page.locator('.site-header')).toHaveCSS(
    'background-color',
    'rgb(243, 242, 238)',
  );
  await expect(page.locator('.site-footer')).toHaveCSS(
    'background-color',
    'rgb(243, 242, 238)',
  );
  // The light logo: black ink, purple accent.
  expect(
    await page
      .locator('.site-header .brand__mark')
      .first()
      .evaluate((el) =>
        ['::before', '::after'].map(
          (part) => getComputedStyle(el, part).backgroundColor,
        ),
      ),
  ).toEqual(['rgb(0, 0, 0)', 'rgb(122, 50, 249)']);
  expect(
    await page
      .locator('.footer-card')
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe('rgb(255, 254, 250)');
  await page.goto('/@tobi');
  await expect(page.locator('.site-header')).toHaveCSS(
    'background-color',
    'rgb(243, 242, 238)',
  );
});
