import { expect, test, type Page, type Request } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { give, refused, type Answers } from './pay-page-fixtures';
import {
  LONG_NAME,
  page as profile,
  startStack,
  type Stack,
} from './profile-fixtures';
import { API_ORIGIN } from './stack';

// Tips from abroad on the redesigned tip page (board batch 19, approved 28 Dec 2026). The page is the
// real one; what it offers in dollars, and every answer about the tip, is given here.

test.describe.configure({ mode: 'serial', timeout: 120_000 });

const TIP = '5b1f6d0e-6a55-4f6e-9a0c-2f6f1f0f7a11';
const dollars = { minMinor: '500', amountsMinor: ['500', '1000', '2500'] };
const charge = (tip: number, fee: number) => ({
  currency: 'USD',
  tipMinor: String(tip),
  cardFeeMinor: String(fee),
  totalMinor: String(tip + fee),
});
const quote = (extra: object = {}) => ({
  quoteId: '9c0a7f0e-1111-4c1c-8a3e-0a0a0a0a0a0a',
  currency: 'NGN',
  tipMinor: '1485000',
  payerTotalMinor: '1485000',
  charge: charge(1000, 116),
  ...extra,
});

let stack: Stack;
test.beforeAll(async () => {
  test.setTimeout(150_000);
  stack = await startStack('live', {
    redesign: true,
    pages: [
      profile('abroad', { dollars }),
      profile('abroadlong', {
        displayName: LONG_NAME,
        dollars: { minMinor: '123450', amountsMinor: ['123450', '246900'] },
      }),
    ],
  });
});
test.afterAll(async () => stack.stop());

const open = async (page: Page, handle = 'abroad') => {
  await page.goto(`${stack.origin}/@${handle}`);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForLoadState('networkidle');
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
const send = (page: Page) => page.locator('.pub-bar .pub-b');
const posted = (path: string) => (r: Request) =>
  r.url().endsWith(`/v1/${path}`) && r.method() === 'POST';

test('one quiet link changes the currency, and every word typed stays @mobile', async ({
  page,
}) => {
  await answer(page, 'tip-quotes', quote());
  await answer(page, 'tip-intents', {
    tipId: TIP,
    statusToken: 'token-1',
    checkoutUrl: `${stack.origin}/pay/${TIP}`,
  });
  await open(page);
  await expect(send(page)).toHaveText('Tip ₦2,000');
  await expect(page.locator('.pub')).not.toContainText('$');
  await page.getByLabel('Your message, if you like').fill('Best fade in Yaba.');
  await page.getByLabel('From', { exact: true }).fill('Ngozi');

  await link(page, IN).focus();
  // Its styles arrive on their own, only where the link shows (tip-abroad-styles.tsx).
  await expect(link(page, IN)).toHaveCSS('min-height', '44px');
  await expect(link(page, IN)).toHaveCSS('text-decoration-line', 'underline');
  await page.keyboard.press('Enter');
  await expect(link(page, OUT)).toBeFocused();
  await expect(send(page)).toHaveText('Tip $10');
  await expect(page.getByRole('radio', { name: '$10' })).toBeChecked();
  for (const name of ['$5', '$25'])
    await expect(page.getByRole('radio', { name })).toBeVisible();
  await expect(page.locator('.pub')).not.toContainText('₦');
  await expect(page.getByLabel('Your message, if you like')).toHaveValue(
    'Best fade in Yaba.',
  );
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('Ngozi');
  await expectAccessible(page);

  // And back: today's amounts, the words still there.
  await link(page, OUT).click();
  await expect(send(page)).toHaveText('Tip ₦2,000');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('Ngozi');
  await link(page, IN).click();

  const asked = page.waitForRequest(posted('tip-quotes'));
  const sent = page.waitForRequest(posted('tip-intents'));
  await send(page).click();
  expect((await asked).postDataJSON()).toEqual({
    handle: 'abroad',
    chargeCurrency: 'USD',
    amountMinor: '1000',
  });
  expect((await sent).postDataJSON()).toMatchObject({
    quoteId: quote().quoteId,
    message: 'Best fade in Yaba.',
    payerDisplayLabel: 'Ngozi',
  });
  await page.waitForURL(new RegExp(`/pay/${TIP}`));
});

test('an amount of their own is dollars and cents, from the server’s smallest @mobile', async ({
  page,
}) => {
  let asked = 0;
  page.on('request', (r) => {
    if (posted('tip-quotes')(r)) asked++;
  });
  await answer(page, 'tip-quotes', 'never');
  await open(page);
  await link(page, IN).click();
  await page.getByRole('radio', { name: 'Other' }).click();
  const own = page.getByLabel('Your amount, in dollars');
  await expect(own).toBeFocused();
  await expect(page.getByText('$5 or more.', { exact: true })).toBeVisible();
  await own.fill('4.99');
  await own.blur();
  await send(page).click();
  await expect(page.locator('.pub-own').getByRole('alert')).toHaveText(
    '$5 or more.',
  );
  await expect(own).toBeFocused();
  await expect(page.getByText('$5 or more.')).toHaveCount(1);
  await expectAccessible(page);
  expect(asked).toBe(0);

  await own.fill('15.05');
  await own.blur();
  await expect(send(page)).toHaveText('Tip $15.05');
  const request = page.waitForRequest(posted('tip-quotes'));
  await send(page).click();
  expect((await request).postDataJSON()).toEqual({
    handle: 'abroad',
    chargeCurrency: 'USD',
    amountMinor: '1505',
  });
  // Starting: nothing can change under it.
  await expect(send(page)).toHaveText('Starting your tip');
  await expect(link(page, OUT)).toBeDisabled();
  await expectAccessible(page);
});

test('dollars closed since the page loaded: naira is one press away, and isn’t sent by it @mobile', async ({
  page,
}) => {
  await answer(page, 'tip-quotes', refused(409, 'DOLLAR_TIPS_CLOSED'));
  let sent = 0;
  page.on('request', (r) => {
    if (posted('tip-intents')(r)) sent++;
  });
  await open(page);
  await link(page, IN).click();
  await send(page).click();
  const said = page.locator('.pub-bar .pub-note');
  await expect(said).toHaveText(
    'Dollar tips are closed right nowYou can still tip in naira.',
  );
  await expect(send(page)).toHaveText('Tip in naira');
  await expectAccessible(page);
  const quoted = page.waitForRequest(posted('tip-quotes'), { timeout: 1500 });
  await send(page).click();
  await expect(send(page)).toHaveText('Tip ₦2,000');
  await expect(send(page)).toBeFocused();
  await expect(said).toHaveCount(0);
  await expect(quoted).rejects.toThrow();
  expect(sent).toBe(0);
});

test('not sent: the connection dropped, and the same dollars can be tried again', async ({
  page,
}) => {
  await answer(page, 'tip-quotes', 'offline');
  await open(page);
  await link(page, IN).click();
  await send(page).click();
  await expect(page.locator('.pub').getByRole('alert')).toHaveText(
    'Not sent yetThe connection dropped before your tip reached us. You haven’t paid anything.',
  );
  await expect(send(page)).toHaveText('Try again · $10');
  await expectAccessible(page);
});

test('a quote for anything but the dollars on the button starts nothing', async ({
  page,
}) => {
  let sent = 0;
  page.on('request', (r) => {
    if (posted('tip-intents')(r)) sent++;
  });
  await answer(page, 'tip-quotes', quote({ charge: charge(1100, 116) }));
  await open(page);
  await link(page, IN).click();
  await send(page).click();
  await expect(page.locator('.pub').getByRole('alert')).toContainText(
    'We couldn’t confirm this amount, so nothing was charged.',
  );
  expect(sent).toBe(0);
});

test('a page that offers no dollars says nothing about them', async ({
  page,
}) => {
  await open(page, 'kemi');
  await expect(send(page)).toHaveText('Tip ₦2,000');
  await expect(page.locator('.pub-abroad')).toHaveCount(0);
  await expect(page.locator('.pub')).not.toContainText('dollar');
});

test('long names and big money fit every width, light and dark', async ({
  page,
}) => {
  await open(page, 'abroadlong');
  await link(page, IN).click();
  await expect(send(page)).toHaveText('Tip $2,469');
  await page.getByRole('radio', { name: '$1,234.50' }).check({ force: true });
  await expect(send(page)).toHaveText('Tip $1,234.50');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await fitsViewport(page), `${width}`).toBe(true);
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('.pub-amounts__row span')]
          .filter((s) => {
            const key = s.parentElement!.getBoundingClientRect();
            const word = s.getBoundingClientRect();
            return word.left < key.left || word.right > key.right;
          })
          .map((s) => s.textContent),
      );
      expect(cut, `${width}`).toEqual([]);
      const way = await link(page, OUT).boundingBox();
      expect(way!.height).toBeGreaterThanOrEqual(43.5);
    }
    await expectAccessible(page);
  }
});
