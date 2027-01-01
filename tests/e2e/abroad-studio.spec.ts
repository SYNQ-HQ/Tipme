import { expect, test, type Page, type Request } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { give, refused, type Answers } from './pay-page-fixtures';
import {
  STYLE_IDS,
  TEMPLATE_IDS,
  startStack,
  studioFixtures,
  type Stack,
  type StyleId,
} from './profile-fixtures';
import { STUDIO_TEMPLATES } from '../../packages/contracts/src/studio-templates';
import { API_ORIGIN } from './stack';

// Tips from abroad on a page with its own design (owner, 29 Dec 2026: "Add it"): every Page Studio
// style offers the same dollars as the standard page, drawn in that style. The page is the real one;
// what it offers in dollars, and every answer about the tip, is given here.

test.describe.configure({ mode: 'default', timeout: 60_000 });

const TIP = '5b1f6d0e-6a55-4f6e-9a0c-2f6f1f0f7a11';
const dollars = { minMinor: '500', amountsMinor: ['500', '1000', '2500'] };
const quote = {
  quoteId: '9c0a7f0e-1111-4c1c-8a3e-0a0a0a0a0a0a',
  currency: 'NGN',
  tipMinor: '1485000',
  payerTotalMinor: '1485000',
  charge: {
    currency: 'USD',
    tipMinor: '1000',
    cardFeeMinor: '116',
    totalMinor: '1116',
  },
};
/** The page as it stands, for a person to look at: only with ABROAD_STUDIO_SCREENS set. */
const picture = async (page: Page, name: string) => {
  const dir = process.env.ABROAD_STUDIO_SCREENS;
  if (!dir) return;
  await page.locator('fieldset:has(.amount-options)').evaluate((f) =>
    scrollBy({
      top: f.getBoundingClientRect().top - 170,
      behavior: 'instant',
    }),
  );
  // Without the keyboard's ring: most people tap.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/${name}.png` });
};

let stack: Stack;
test.beforeAll(async () => {
  test.setTimeout(150_000);
  const { pages } = await studioFixtures();
  const offering = pages
    .filter((p) => /^(style|tpl)/.test(p.handle))
    .map((p) => ({ ...p, handle: `usd${p.handle}`, dollars }));
  stack = await startStack('live', { redesign: true, pages: offering });
});
test.afterAll(async () => stack.stop());

const open = async (page: Page, handle: string) => {
  await page.goto(`${stack.origin}/@${handle}`);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
};
const answer = (page: Page, path: string, answers: Answers) => {
  let call = 0;
  return page.route(`${API_ORIGIN}/v1/${path}`, (route) =>
    give(
      route,
      answers,
      route.request().method() === 'OPTIONS' ? call : call++,
    ),
  );
};
const link = (page: Page, name: string) => page.getByRole('button', { name });
const IN = 'Card from another country? Pay in dollars';
const OUT = 'Pay in naira instead';
const CLOSED = 'Dollar tips are closed right now. You can still tip in naira.';
const form = (page: Page) => page.locator('form:has(.composer-submit)');
const send = (page: Page) => form(page).locator('.composer-submit');
const posted = (path: string) => (r: Request) =>
  r.url().endsWith(`/v1/${path}`) && r.method() === 'POST';
/** What the big Tip says in each style. */
const says = (style: StyleId, amount: string) =>
  style === 'creator'
    ? `Support my work Give, tip or appreciate ${amount}`
    : style === 'professional'
      ? `Send a ${amount} tip`
      : `Tip ${amount}`;

for (const style of STYLE_IDS)
  test(`${style}: one quiet link changes the currency, in the page’s own design @mobile`, async ({
    page,
  }) => {
    await answer(page, 'tip-quotes', quote);
    await answer(page, 'tip-intents', {
      tipId: TIP,
      statusToken: 'token-1',
      checkoutUrl: `${stack.origin}/pay/${TIP}`,
    });
    await open(page, `usdstyle${style}`);
    await expect(send(page)).toHaveAccessibleName(says(style, '₦2,000'));
    await expect(form(page)).not.toContainText('$');

    await link(page, IN).focus();
    await page.keyboard.press('Enter');
    await expect(link(page, OUT)).toBeFocused();
    await expect(send(page)).toHaveAccessibleName(says(style, '$10'));
    await expect(form(page)).not.toContainText('₦');
    await expect(form(page)).not.toContainText('NGN');
    // The card costs more than the tip, and is the one way to pay: the payment page says so.
    await expect(form(page)).not.toContainText('You pay exactly');
    await expect(page.getByRole('radio', { name: '$10' })).toBeChecked();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await fitsViewport(page), `${colorScheme} ${width}`).toBe(true);
        if (colorScheme === 'light' && width > 320)
          await picture(page, `${style}-dollars-${width}`);
        const way = await link(page, OUT).boundingBox();
        expect(way!.height).toBeGreaterThanOrEqual(43.5);
        const cut = await form(page)
          .locator('.tm-amount-choice span')
          .evaluateAll((keys) =>
            keys
              .filter((key) => key.scrollWidth > key.clientWidth + 1)
              .map((key) => key.textContent),
          );
        expect(cut, `${width}`).toEqual([]);
      }
      await expectAccessible(page);
    }

    // And back, then on: the tip that goes is the dollars on the button.
    await link(page, OUT).click();
    await expect(send(page)).toHaveAccessibleName(says(style, '₦2,000'));
    await link(page, IN).click();
    const asked = page.waitForRequest(posted('tip-quotes'));
    const sent = page.waitForRequest(posted('tip-intents'));
    await send(page).click();
    expect((await asked).postDataJSON()).toEqual({
      handle: `usdstyle${style}`,
      chargeCurrency: 'USD',
      amountMinor: '1000',
    });
    expect((await sent).postDataJSON()).toMatchObject({
      quoteId: quote.quoteId,
    });
    await page.waitForURL(new RegExp(`/pay/${TIP}`));
  });

for (const style of ['classic', 'clear'] as const)
  test(`${style}: an amount of their own is dollars and cents, from the server’s smallest`, async ({
    page,
  }) => {
    let asked = 0;
    page.on('request', (r) => {
      if (posted('tip-quotes')(r)) asked++;
    });
    await answer(page, 'tip-quotes', 'never');
    await open(page, `usdstyle${style}`);
    await link(page, IN).click();
    if (style === 'clear')
      await form(page).locator('label', { hasText: 'Custom' }).click();
    const own = page.getByLabel('Other amount ($5 or more)');
    await own.fill('4.99');
    await send(page).click();
    await expect(form(page).getByRole('alert')).toHaveText('$5 or more.');
    await expect(own).toBeFocused();
    await expect(form(page)).toContainText('below $5');
    await expectAccessible(page);
    expect(asked).toBe(0);
    await own.fill('15.05');
    await own.blur();
    await expect(send(page)).toHaveAccessibleName('Tip $15.05');
    const request = page.waitForRequest(posted('tip-quotes'));
    await send(page).click();
    expect((await request).postDataJSON()).toEqual({
      handle: `usdstyle${style}`,
      chargeCurrency: 'USD',
      amountMinor: '1505',
    });
    await expect(send(page)).toHaveText('Starting your tip…');
    await expect(link(page, OUT)).toBeDisabled();
  });

for (const [style, asks] of [
  ['classic', 'tip-quotes'],
  ['clear', 'tip-quotes'],
  ['creator', 'tip-intents'],
] as const)
  test(`${style}: dollars closed since the page loaded, said by ${asks}: naira is one press away @mobile`, async ({
    page,
  }) => {
    await answer(
      page,
      'tip-quotes',
      asks === 'tip-quotes' ? refused(409, 'DOLLAR_TIPS_CLOSED') : quote,
    );
    await answer(page, 'tip-intents', refused(409, 'DOLLAR_TIPS_CLOSED'));
    await open(page, `usdstyle${style}`);
    await link(page, IN).click();
    await send(page).click();
    await expect(form(page).getByText(CLOSED).first()).toBeVisible();
    await expect(link(page, 'Try again')).toHaveCount(0);
    await expectAccessible(page);
    const quoted = page.waitForRequest(posted('tip-quotes'), { timeout: 1500 });
    await link(page, 'Tip in naira').first().click();
    await expect(send(page)).toHaveAccessibleName(says(style, '₦2,000'));
    await expect(send(page)).toBeFocused();
    await expect(form(page)).not.toContainText('Dollar tips');
    await expect(quoted).rejects.toThrow();
  });

test('the phone’s Tip bar is in dollars too, and offers naira when they close @mobile', async ({
  page,
}) => {
  await answer(page, 'tip-quotes', refused(409, 'DOLLAR_TIPS_CLOSED'));
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page, 'usdstyleclear');
  await link(page, IN).click();
  await page.evaluate(() =>
    scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
  );
  const bar = page.locator('.tip-bar');
  await expect(form(page)).toHaveAttribute('data-bar', 'shown');
  await expect(bar.getByRole('button')).toHaveText('Tip $10');
  await bar.getByRole('button').click();
  await expect(bar.getByRole('button')).toHaveText('Tip in naira');
  await expect(bar).toContainText(CLOSED);
  const quoted = page.waitForRequest(posted('tip-quotes'), { timeout: 1500 });
  await bar.getByRole('button').click();
  await expect(bar.getByRole('button')).toHaveText('Tip ₦2,000');
  await expect(quoted).rejects.toThrow();
});

test('a template’s own words carry the dollars, in every template', async ({
  page,
}) => {
  const named = () =>
    send(page).evaluate(
      (b) => b.getAttribute('aria-label') ?? b.textContent!.trim(),
    );
  await page.setViewportSize({ width: 320, height: 844 });
  for (const template of TEMPLATE_IDS) {
    await open(page, `usdtpl${template}`);
    const naira = await named();
    await link(page, IN).click();
    const name = await named();
    expect(name).toContain('$10');
    // Professional's pill keeps to one line, dollars and all.
    const lines = await send(page)
      .locator('.tip-skin__words')
      .evaluate((w) => w.getBoundingClientRect().height);
    if (STUDIO_TEMPLATES[template].style === 'professional')
      expect(lines, template).toBeLessThan(30);
    // The same words; "$10" is short enough to sit beside more of them (", " becomes " · ").
    const words = (label: string) => label.replace(/(?:, | · )(?=[₦$])/, ' ');
    expect(words(name)).toBe(words(naira).replace(/₦[\d,]+/, '$10'));
  }
});

test('a page that offers no dollars says nothing about them, in any style', async ({
  page,
}) => {
  for (const style of STYLE_IDS) {
    await open(page, `style${style}`);
    await expect(form(page).locator('.tip-abroad')).toHaveCount(0);
    await expect(form(page)).not.toContainText('dollar');
  }
});
