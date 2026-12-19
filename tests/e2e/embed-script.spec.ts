import { expect, test, type FrameLocator } from '@playwright/test';
import { EMBED_V1_SRI } from '../../apps/web/src/lib/embed/embed-version';
import {
  HOST,
  developerApiOn,
  hostPage,
  scriptTag,
  spyOnStorage,
  writes,
} from './embed-host';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { WEB_ORIGIN } from './stack';

// /embed/v1.js on someone else's website (public API step 7, board B2, plan Task 3): the snippet
// as the builder hands it out. Button and badge are drawn by the script; the card is a frame.

const SNIPPET = `
<p>If this recipe made your weekend, you can say thanks.</p>
<a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-style="button" data-label="Tip Ada" data-amount="5000" data-src="blog">Tip Ada on TipMe</a>
<footer><a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-style="badge" data-colour="black">Tip on TipMe</a></footer>
<aside><a href="${WEB_ORIGIN}/@ada" data-tipme="ada" data-style="card" data-amounts="2000,5000,10000">Tip Ada on TipMe</a></aside>
<a href="${WEB_ORIGIN}/@ada" data-tipme="Not A Handle!">Not upgraded</a>`;

test.describe('the tip button script', () => {
  test.beforeEach(async () => {
    await developerApiOn();
  });

  test('draws the button and badge, frames the card, and stores nothing', async ({
    context,
    page,
  }) => {
    await spyOnStorage(context);
    const toTipMe: string[] = [];
    context.on('request', (r) => {
      if (r.url().startsWith(WEB_ORIGIN))
        toTipMe.push(new URL(r.url()).pathname);
    });
    await hostPage(context, SNIPPET + scriptTag(EMBED_V1_SRI));
    await page.goto(HOST);
    const button = page.getByRole('link', { name: 'Tip Ada', exact: true });
    await expect(button).toHaveAttribute(
      'href',
      `${WEB_ORIGIN}/@ada?amount=5000&src=blog`,
    );
    await expect(button).toHaveAttribute('target', '_blank');
    await expect(button).toHaveAttribute('rel', 'opener');
    await expect(
      page.getByRole('link', { name: 'Tip ada on TipMe' }),
    ).toHaveAttribute('href', `${WEB_ORIGIN}/@ada`);
    const card = page.locator('iframe[title="Tip Ada on TipMe"]');
    await expect(card).toHaveAttribute(
      'src',
      `${WEB_ORIGIN}/embed/ada?style=card&amounts=2000,5000,10000`,
    );
    await expect(card).toHaveAttribute(
      'sandbox',
      'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin',
    );
    await expect(
      page
        .frameLocator('iframe[title="Tip Ada on TipMe"]')
        .getByText('Ada Okafor'),
    ).toBeVisible();
    // A link with a handle that isn't one stays a plain link.
    await expect(
      page.getByRole('link', { name: 'Not upgraded' }),
    ).toHaveAttribute('href', `${WEB_ORIGIN}/@ada`);
    await page.waitForLoadState('networkidle');
    // Nothing is asked of TipMe for the button and badge: only the script and the card's frame.
    expect(
      toTipMe
        .filter((p) => p !== '/embed/v1.js' && !p.startsWith('/embed/ada'))
        .filter(
          (p) => !p.startsWith('/_next/') && !p.startsWith('/portraits/'),
        ),
    ).toEqual([]);
    expect(
      await page.evaluate(() =>
        Object.keys(window).filter((k) => k.startsWith('__tipme')),
      ),
    ).toEqual(['__tipmeEmbed']);
    expect(await writes(page)).toEqual([]);
  });

  test('on a computer a tap opens the tip page in a popup that keeps its opener', async ({
    context,
    page,
  }) => {
    await hostPage(context, SNIPPET + scriptTag(EMBED_V1_SRI));
    await page.goto(HOST);
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Tip Ada', exact: true }).click(),
    ]);
    await popup.waitForURL(/\/@ada\?amount=5000&src=blog$/);
    expect(await popup.evaluate(() => window.opener !== null)).toBe(true);
    expect(await popup.evaluate(() => window.name)).toBe('tipme-tip');
    // The host page itself never moved.
    expect(page.url()).toBe(`${HOST}/`);
  });

  test('the keyboard opens it too', async ({ context, page }) => {
    await hostPage(context, SNIPPET + scriptTag(EMBED_V1_SRI));
    await page.goto(HOST);
    const button = page.getByRole('link', { name: 'Tip Ada', exact: true });
    await button.focus();
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.keyboard.press('Enter'),
    ]);
    await popup.waitForURL(/\/@ada\?amount=5000&src=blog$/);
  });

  test.describe('on a phone', () => {
    // A touch screen: a coarse pointer, so the script leaves the tap to the link's new tab.
    test.use({ hasTouch: true });
    test('on a phone a tap opens a new tab that keeps its opener @mobile', async ({
      context,
      page,
    }) => {
      await hostPage(context, SNIPPET + scriptTag(EMBED_V1_SRI));
      await page.goto(HOST);
      const [tab] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('link', { name: 'Tip Ada', exact: true }).tap(),
      ]);
      await tab.waitForURL(/\/@ada\?amount=5000&src=blog$/);
      expect(await tab.evaluate(() => window.opener !== null)).toBe(true);
      expect(await tab.evaluate(() => window.name)).not.toBe('tipme-tip');
    });
  });

  test('a Pro page’s 4 amounts sit two by two, 3 sit in a row, and each fits at 360 px @mobile', async ({
    context,
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    // The most a page can have: 4 presets, the longest a 10-character amount.
    await sql(
      `UPDATE profiles SET plan = 'pro', min_tip_minor = 200000,
         tip_presets_minor = ARRAY[200000, 1000000, 10000000, 100000000]::bigint[]
       WHERE handle_lower = $1`,
      [handle],
    );
    await page.setViewportSize({ width: 360, height: 740 });
    // First no amounts named: the page's own 4 show, so the frame leaves room for two rows.
    // Then 3 named: one row.
    await hostPage(
      context,
      `<a href="${WEB_ORIGIN}/@${handle}" data-tipme="${handle}" data-style="card">Tip on TipMe</a>` +
        `<a href="${WEB_ORIGIN}/@${handle}" data-tipme="${handle}" data-style="card" data-amounts="2000,100000,1000000">Tip on TipMe</a>` +
        scriptTag(EMBED_V1_SRI),
    );
    await page.goto(HOST);
    const cards = page.locator(`iframe[src*="/embed/${handle}"]`);
    await expect(cards.first()).toHaveAttribute('style', /height: 390px/);
    await expect(cards.last()).toHaveAttribute('style', /height: 330px/);
    // Where each amount sits, and whether its words fit inside its pill.
    const layout = async (frame: FrameLocator, amounts: string[]) => {
      const chips = frame
        .getByRole('group', { name: 'Amount' })
        .getByRole('button');
      await expect(chips).toHaveText(amounts);
      return chips.evaluateAll((all) =>
        all.map((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          const box = el.getBoundingClientRect();
          const text = words.getBoundingClientRect();
          return {
            top: box.top,
            fits: text.left >= box.left && text.right <= box.right,
          };
        }),
      );
    };
    const four = await layout(cards.first().contentFrame(), [
      '₦2,000',
      '₦10,000',
      '₦100,000',
      '₦1,000,000',
    ]);
    // Two by two, and no amount spills out of its pill.
    expect(four[1]!.top).toBe(four[0]!.top);
    expect(four[2]!.top).toBeGreaterThan(four[0]!.top);
    expect(four[3]!.top).toBe(four[2]!.top);
    expect(four.map((b) => b.fits)).toEqual([true, true, true, true]);
    const three = await layout(cards.last().contentFrame(), [
      '₦2,000',
      '₦100,000',
      '₦1,000,000',
    ]);
    expect(three.map((b) => b.top)).toEqual([
      three[0]!.top,
      three[0]!.top,
      three[0]!.top,
    ]);
    expect(three.map((b) => b.fits)).toEqual([true, true, true]);
    // Each whole card shows: nothing scrolls inside either frame.
    for (const card of [cards.first(), cards.last()]) {
      const frame = card.contentFrame();
      await expect(frame.getByRole('link', { name: /^Tip ₦/ })).toBeInViewport({
        ratio: 1,
      });
      expect(
        await frame
          .locator('html')
          .evaluate((html) => html.scrollHeight <= window.innerHeight),
      ).toBe(true);
    }
  });

  test('without scripts, or with a changed file, the snippet stays a working link', async ({
    browser,
    context,
    page,
  }) => {
    // A changed file: the browser refuses it, nothing is drawn.
    await hostPage(
      context,
      SNIPPET +
        scriptTag(
          'sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        ),
    );
    await page.goto(HOST);
    await page.waitForLoadState('networkidle');
    await expect(
      page.getByRole('link', { name: 'Tip Ada on TipMe' }).first(),
    ).toHaveAttribute('href', `${WEB_ORIGIN}/@ada`);
    await expect(page.locator('iframe')).toHaveCount(0);

    const noJs = await browser.newContext({ javaScriptEnabled: false });
    const plain = await noJs.newPage();
    await hostPage(noJs, SNIPPET + scriptTag(EMBED_V1_SRI));
    await plain.goto(HOST);
    await expect(
      plain.getByRole('link', { name: 'Tip Ada on TipMe' }).first(),
    ).toHaveAttribute('href', `${WEB_ORIGIN}/@ada`);
    await noJs.close();
  });
});
