import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { lookIn } from './pub-looks';
import { redesignOn } from './redesign-preview';

// The checkout another app or site opens, redesigned (batch 7, approved 25 Dec 2026). The reads, the
// words and Pay are today's (use-hosted-checkout.ts): hosted-checkout-page.spec.ts pays one for real.
// Here every state is reached by answering the API, so no tip is made.
test.slow();

const ID = 'chk_e2eHostedCheckout0000001';
const BACK = 'https://shop.example.com/done';
type View = Record<string, unknown>;
const view = (extra: View = {}): View => ({
  status: 'pending',
  amountMinor: '500000',
  currency: 'NGN',
  recipientDisplayName: 'Ada Okafor',
  recipientHandle: 'ada',
  recipientAvatarPath: null,
  recipientVerifiedBusiness: false,
  supporterName: null,
  message: null,
  appName: null,
  returnUrl: null,
  returnHost: 'shop.example.com',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  tipId: null,
  ownPage: true,
  ...extra,
});
const FEE = (feeMinor: string, totalMinor: string) => ({
  appFee: { appName: 'Example Books', feeMinor, totalMinor },
});

const cors = (route: Route) => ({
  'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
});
/** Opens the checkout, each read taking the next answer (the last repeats): a view or a status. */
async function open(page: Page, ...answers: (View | number)[]) {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ json: { data: null } }),
  );
  let call = 0;
  await page.route('**/v1/hosted-checkouts/*', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    const next = answers[Math.min(call++, answers.length - 1)]!;
    return typeof next === 'number'
      ? route.fulfill({
          status: next,
          headers: cors(route),
          json: { error: { code: 'X', message: 'x' } },
        })
      : route.fulfill({ headers: cors(route), json: { data: next } });
  });
  await page.goto(`/checkout/${ID}`);
}
/** Refuses Pay with a code (`NETWORK`: no answer), once let go; returns what Pay sent. */
async function refusePay(page: Page, code: string, held?: Promise<void>) {
  const sent: unknown[] = [];
  await page.route('**/v1/hosted-checkouts/*/pay', async (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    sent.push(route.request().postDataJSON());
    await held;
    if (code === 'NETWORK') return route.abort('internetdisconnected');
    return route.fulfill({
      status: code === 'RATE_LIMITED' ? 429 : 409,
      headers: cors(route),
      json: { error: { code, message: code } },
    });
  });
  return sent;
}

const main = (page: Page) => page.locator('.pub main');
const card = (page: Page) => page.getByRole('region', { name: 'Your tip' });
const heart = (page: Page) => main(page).locator('.dr-heart');
const name = (page: Page) => page.getByLabel(/your name \(optional\)/);
const message = (page: Page) => page.getByLabel('Personal message (optional)');
const press = (page: Page, words: string) =>
  card(page).getByRole('button', { name: words });
const title = (page: Page, words: string) =>
  expect(page.getByRole('heading', { level: 1, name: words })).toBeVisible();
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}

test('who it is for, the words first, who may see them, and Pay @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, view({ supporterName: 'Tobi', message: 'Loved it' }));
  await title(page, 'You’re tipping Ada Okafor');
  await expect(main(page)).toContainText('Started on shop.example.com');
  await expect(main(page)).toContainText('@ada');
  await expect(page.locator('.site-header')).toBeHidden();
  // The site's words are filled in, and the supporter's to change.
  await expect(name(page)).toHaveValue('Tobi');
  await expect(message(page)).toHaveValue('Loved it');
  await expect(card(page)).toContainText('8 of 280');
  const share = card(page).getByRole('link', {
    name: 'Your name and message may be shared with shop.example.com. (opens in a new tab)',
  });
  await expect(share).toHaveAttribute('href', '/legal/privacy');
  await expect(share).toHaveAttribute('target', '_blank');
  // It looks like the link it is.
  await expect(share.locator('> span')).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await expect(card(page)).toContainText('Next, pay by card or bank transfer.');
  await expect(press(page, 'Pay ₦5,000')).toBeEnabled();
  await sound(page);

  const sent = await refusePay(page, 'TIPPING_NOT_OPEN');
  await name(page).fill('  Bola ');
  await message(page).fill('');
  await press(page, 'Pay ₦5,000').click();
  await expect(card(page).getByRole('status')).toContainText(
    'Tips can’t be taken here right now',
  );
  expect(sent).toEqual([{ supporterName: 'Bola', message: '' }]);
  // The words are as sent from now on, and Try again sends the same.
  await expect(name(page)).toHaveCount(0);
  await expect(message(page)).toHaveCount(0);
  await expect(share).toHaveCount(0);
  await expect(card(page)).toContainText('Tip fromBola');
  await sound(page);
  await press(page, 'Try again').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  await expect(heart(page)).toHaveCount(0);
});

test('an app’s fee is in the total, and a changed fee shows the new total to pay', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, view(FEE('25000', '525000')), view(FEE('35000', '535000')));
  const sent = await refusePay(page, 'APP_FEE_CHANGED');
  await expect(card(page).locator('.pub-amount')).toHaveText('₦5,250');
  await expect(card(page).locator('dl')).toContainText(
    'Example Books’ feeAdded by the app, not TipMe₦250',
  );
  await press(page, 'Pay ₦5,250').click();
  await expect(card(page).getByRole('status')).toContainText(
    'The app’s fee changed',
  );
  await expect(card(page).locator('.pub-amount')).toHaveText('₦5,350');
  await expect(press(page, 'Pay ₦5,350')).toBeEnabled();
  expect(sent).toEqual([
    { supporterName: '', message: '', appFeeMinor: '25000' },
  ]);
  await sound(page);
  await press(page, 'Pay ₦5,350').click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ appFeeMinor: '35000' });
});

test('pressing Pay, then a payment already under way', async ({ page }) => {
  await redesignOn(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const paying = { status: 'paying', supporterName: null, message: null };
  await open(page, view(), view(paying));
  await refusePay(page, 'PAYMENT_IN_PROGRESS', held);
  await name(page).fill('Bola');
  await press(page, 'Pay ₦5,000').click();
  await expect(press(page, 'Opening your payment')).toBeDisabled();
  await expect(name(page)).toHaveCount(0);
  await expect(card(page)).toContainText('Tip fromBola');
  release();
  await expect(card(page)).toContainText('This tip is already being paid');
  await expect(press(page, 'Continue to payment')).toBeEnabled();
  await sound(page);

  await page.reload();
  await expect(card(page)).toContainText('You started paying already');
  await expect(card(page)).toContainText(
    'Continue to finish. It’s still one tip and one payment.',
  );
  await expect(card(page)).not.toContainText('Tip from');
});

test('what stopped it, and what never promises “not charged”', async ({
  page,
}) => {
  await redesignOn(page);
  for (const [code, words, role] of [
    ['RATE_LIMITED', 'Please wait a minute', 'status'],
    ['NETWORK', 'We couldn’t reach TipMe', 'alert'],
    ['ANYTHING_ELSE', 'Payment not started', 'alert'],
  ] as const) {
    await open(page, view());
    await refusePay(page, code);
    await press(page, 'Pay ₦5,000').click();
    await expect(card(page).getByRole(role)).toContainText(words);
    await expect(press(page, 'Try again')).toBeVisible();
    await expect(card(page)).not.toContainText('charged');
    await sound(page);
  }
  await open(page, view({ returnUrl: BACK }));
  await refusePay(page, 'TIP_NOT_PAYABLE');
  await press(page, 'Pay ₦5,000').click();
  await expect(card(page)).toContainText('This tip can’t be paid any more');
  await expect(card(page).getByRole('button')).toHaveCount(0);
  await expect(
    card(page).getByRole('link', { name: 'Back to shop.example.com' }),
  ).toHaveAttribute('href', BACK);
  await expect(card(page)).not.toContainText('charged');
});

test('expired, failed and paid; the receipt only in the tab that paid @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  const back = () =>
    main(page).getByRole('link', { name: 'Back to shop.example.com' });
  await open(page, view({ status: 'expired', returnUrl: BACK }));
  await title(page, 'This tip link has expired');
  await expect(main(page)).toContainText('You weren’t charged.');
  await expect(main(page)).toContainText('₦5,000 to Ada Okafor');
  await expect(back()).toHaveAttribute('href', BACK);
  await expect(heart(page)).toHaveCount(0);
  await sound(page);

  await open(page, view({ status: 'failed', returnHost: null }));
  await title(page, 'This payment didn’t go through');
  await expect(main(page)).toContainText('go back to the site you came from');
  await expect(main(page).locator('.pub-acts')).toHaveCount(0);
  await expect(heart(page)).toHaveCount(0);

  const tipId = randomUUID();
  await open(page, view({ status: 'paid', tipId, returnUrl: BACK }));
  await title(page, 'This tip is already paid');
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
  await expect(main(page)).toContainText(
    'Your receipt is in the tab you paid from',
  );
  const receipt = main(page).getByRole('link', { name: 'See your receipt' });
  await expect(receipt).toHaveCount(0);
  await sound(page);
  await page.evaluate(
    (key) => sessionStorage.setItem(key, 'e2e-token'),
    `tipme.token.${tipId}`,
  );
  await page.reload();
  await expect(receipt).toHaveAttribute('href', `/tip/${tipId}`);
  await expect(back()).toBeVisible();
  await sound(page);
});

test('an unknown link, and a read that failed then worked', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, 404);
  await title(page, 'We couldn’t find this tip link');
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await sound(page);
  await open(page, 500, view());
  await title(page, 'This page is unavailable');
  await expect(heart(page)).toHaveCount(0);
  await expect(main(page)).not.toContainText('charged');
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(press(page, 'Pay ₦5,000')).toBeVisible();
});

test('it wears the creator’s style; a business is lilac and never asked', async ({
  page,
}) => {
  await redesignOn(page);
  const linen = lookIn('linen', 'light');
  await open(page, view());
  await page.unroute('**/api/receipt-look/**');
  await page.route('**/api/receipt-look/ada?for=redesign', (route) =>
    route.fulfill({ json: { data: { ...linen, preload: null } } }),
  );
  await page.reload();
  await expect(page.locator('[data-look="linen"]')).toBeVisible();
  const ground = await page.evaluate(
    () => getComputedStyle(document.documentElement).backgroundColor,
  );
  expect(ground).not.toBe('rgb(231, 219, 255)');
  await sound(page);

  let asked = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/receipt-look/')) asked += 1;
  });
  await open(page, view({ recipientVerifiedBusiness: true }));
  await expect(main(page)).toContainText('Verified business');
  await expect(main(page)).not.toContainText('@ada');
  await expect(page.locator('[data-look="lilac"]')).toBeVisible();
  expect(asked).toBe(0);
});

test('long names and a big amount fit; the partner’s own page keeps its words', async ({
  page,
}) => {
  await redesignOn(page);
  await open(
    page,
    view({
      ...FEE('6172835', '129629535'),
      amountMinor: '123456700',
      recipientDisplayName: 'Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi',
      recipientHandle: 'oluwadamilola_hair_and_bridal',
      returnHost: 'tickets-and-thanks.lagoscreatorsfestival.example.com',
      message: 'Thank you for everything. '.repeat(10).trim(),
      supporterName: 'Chukwuemeka and everyone at the Lekki branch',
    }),
  );
  await expect(press(page, 'Pay ₦1,296,295.35')).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await fitsViewport(page)).toBe(true);
  }
  await open(page, { ...view(), ownPage: undefined });
  await expect(card(page)).toContainText(
    'You pay on our payment partner’s secure page, by card or bank.',
  );
});

test('with the switch off, the page is today’s', async ({ page }) => {
  await open(page, view());
  await expect(page.locator('.tpr main#main')).toBeVisible();
  await expect(press(page, 'Continue to payment')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
