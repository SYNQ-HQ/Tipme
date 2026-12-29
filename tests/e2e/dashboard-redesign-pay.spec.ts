import { expect, test, type Locator, type Page } from '@playwright/test';
import { contrastRatio } from '../../apps/web/src/lib/qr-render';
import { allowClipboard, expectAccessible, readClipboard } from './helpers';
import {
  account,
  at,
  box,
  cornerOf,
  EMAIL,
  emailField,
  fillCard,
  ID,
  opened,
  PARTNER_PAGE,
  pay,
  payByCard,
  payment,
  refused,
  showAccount,
  tip,
  visit,
  type World,
} from './pay-page-fixtures';
import { lookIn } from './pub-looks';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// The redesigned payment page (batch 5, approved 25 Dec 2026), on the pretend partner's real script
// and frames, with every answer given here: no tip is made and nothing is paid. The payment itself is
// today's (own-checkout-page.spec.ts and own-checkout-pay.spec.ts).

test.describe.configure({ timeout: 120_000 });

const LONG = 'Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi';
const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const h2 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 2, name });
const heart = (page: Page) =>
  page.getByRole('button', { name: 'Squeeze the heart' });
const link = (page: Page, name: string) => page.getByRole('link', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name });
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );
/** Nothing sideways at any width, 44px to press, and no partner named. */
async function sound(page: Page, name: string, exclude?: string) {
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words, name).not.toContain(partner);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => fits(page), `${name} ${width}`).toBe(true);
  }
  const small = await page
    .locator('.pub :is(a, button, input:not([type=radio])):visible')
    .evaluateAll((all) =>
      all
        .filter((one) => one.getBoundingClientRect().height < 43.5)
        .map((one) => one.textContent),
    );
  expect(small, name).toEqual([]);
  await expectAccessible(page, exclude);
}

test.beforeEach(async ({ context }) => redesignOn(context));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('by card: the email, the boxes, then the heart carries the tip @mobile', async ({
  page,
}) => {
  await visit(page, {
    confirm: (call) =>
      call === 0 ? { result: 'declined' } : { result: 'succeeded' },
  });
  await at(page, 'form');
  await expect(page.locator('.pub[data-pub="pay"]')).toBeVisible();
  await expect(page.locator('header.site-header')).toHaveCount(0);
  await expect(page.locator('.pub-amount')).toHaveText('₦5,000');
  await expect(link(page, 'Back to Ada’s page')).toHaveAttribute(
    'href',
    '/@ada',
  );
  await expect(pay(page)).toBeEnabled();
  // The boxes and the button say it all: no line about the email or the card (owner, 28 Dec 2026).
  await expect(emailField(page)).toHaveAccessibleDescription('');
  await expect(page.locator('.pub')).not.toContainText('payment partner');
  await sound(page, 'form');

  await pay(page).click();
  await expect(
    page.getByText('Enter your email, like name@example.com.'),
  ).toBeVisible();
  await expect(emailField(page)).toBeFocused();
  await emailField(page).fill(EMAIL);
  await expect(emailField(page)).not.toHaveAttribute('aria-invalid');
  await pay(page).click();
  await expect(
    page.getByText('Fill in your card number, expiry date and security code.'),
  ).toBeVisible();

  await fillCard(page, '4000 0000 0000 0002');
  await pay(page).click();
  // Declined: said, no face, and the same payment can be tried again.
  await expect(page.locator('.pub').getByRole('alert')).toContainText(
    'This payment was declined',
  );
  await expect(page.getByText(EMAIL)).toBeVisible();
  await expect(emailField(page)).toHaveCount(0);
  await expect(heart(page)).toHaveCount(0);
  await expect(pay(page)).toBeFocused();
  await sound(page, 'declined');

  await fillCard(page);
  await pay(page).click();
  await expect(h1(page, 'Confirming your tip')).toBeFocused();
  await expect(page.getByText('₦5,000 to Ada', { exact: true })).toBeAttached();
  await heart(page).click();
  await expect(heart(page)).toHaveAttribute('data-shut', 'true');
  await expect(pay(page)).toHaveCount(0);
  await sound(page, 'confirming');
});

test('the button keeps the focus while it pays; longer says so, and the heart stops', async ({
  page,
}) => {
  await page.clock.install();
  await visit(page);
  await payByCard(page);
  await at(page, 'working');
  const busy = button(page, 'Paying');
  await expect(busy).toBeFocused();
  await expect(busy).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('radio', { name: 'Card' })).toBeDisabled();
  await expect(link(page, 'Back to Ada’s page')).toHaveCount(0);
  await expect(page.getByText(/^This can take 10 seconds/)).toBeVisible();
  await page.clock.runFor(21_000);
  await expect(
    page.getByText(/^Your bank is taking longer than usual\./),
  ).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await visit(page, { confirm: { result: 'succeeded' } });
  await payByCard(page);
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  await expect(page.locator('.pub-carry')).not.toHaveAttribute('data-still');
  await page.clock.runFor(31_000);
  await expect(h1(page, 'Still confirming your tip')).toBeVisible();
  await expect(page.locator('.pub-carry')).toHaveAttribute('data-still');
  await expect(link(page, 'Go to your receipt')).toHaveAttribute(
    'href',
    `/tip/${ID}`,
  );
  await sound(page, 'longer');
});

for (const [result, title, label] of [
  ['pin', 'Enter your card PIN', 'Card PIN'],
  ['otp', 'Enter the code from your bank', 'One-time code'],
] as const)
  test(`the bank asks for a ${result}, in its own box`, async ({ page }) => {
    await visit(page, {
      confirm: { result },
      verify: { result: 'declined' },
      cancel: { cancelled: false },
    });
    await payByCard(page);
    await expect(h2(page, title)).toBeFocused();
    const bank = box(page, 'Your bank’s step');
    await expect(bank.getByLabel(label)).toBeVisible();
    await expect(page.locator('iframe[title="Card number"]')).toBeHidden();
    await sound(page, result);
    // Cancelling is refused: the money may still move, so no other way is offered.
    await button(page, 'Use another way to pay').click();
    await expect(
      page.getByText('We couldn’t cancel this payment'),
    ).toBeVisible();
    await expect(button(page, 'Use another way to pay')).toHaveCount(0);
    await bank.getByLabel(label).fill('1234');
    await bank.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('This payment was declined')).toBeVisible();
  });

test('by bank transfer: the details, asking first, and the link to come back to @mobile', async ({
  page,
}) => {
  await allowClipboard(page);
  const copied = () => readClipboard(page);
  await visit(page, {
    confirm: { result: 'transfer', instructions: account(29.6) },
    cancel: { cancelled: false },
  });
  await showAccount(page);
  await expect(
    h2(page, 'Send exactly ₦5,000 from your bank app'),
  ).toBeFocused();
  await expect(page.getByText('0000 000 000')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/^29:\d\d$/);
  await expect(page.getByText(/^The account details come from/)).toBeVisible();
  await button(page, 'Copy account number').click();
  await expect(button(page, 'Copied account number')).toBeVisible();
  expect(await copied()).toBe('0000000000');
  await sound(page, 'transfer');

  await button(page, 'I’ve sent it').click();
  await expect(h2(page, 'Waiting for your transfer')).toBeFocused();
  // Nothing is known yet: the heart stands still.
  await expect(page.locator('.pub-carry')).toHaveAttribute('data-still');
  await button(page, 'Copy your receipt link').click();
  await expect(button(page, 'Copied')).toBeVisible();
  expect(await copied()).toBe(`${WEB_ORIGIN}/tip/${ID}#t=token-1`);
  await sound(page, 'sent');
  await button(page, 'Show the account details').click();

  await button(page, 'Use another way to pay').click();
  await expect(h2(page, 'Have you sent the money?')).toBeFocused();
  await sound(page, 'ask');
  await button(page, 'I haven’t sent it. Change').click();
  await expect(
    page.getByText('We couldn’t cancel this transfer'),
  ).toBeVisible();
  await expect(page.getByText('0000 000 000')).toBeVisible();
  await expect(button(page, 'Use another way to pay')).toHaveCount(0);
});

test('a transfer runs out of time: never send money to it, and no face', async ({
  page,
}) => {
  await page.clock.install();
  await visit(page, {
    flag: 'transfer',
    read: payment({ email: EMAIL, instructions: account(1.7) }),
  });
  await at(page, 'transfer');
  await expect(page.getByText('Almost out of time')).toBeVisible();
  await expect(
    page.getByText(/^If you haven’t started the transfer, don’t send it/),
  ).toBeVisible();
  await sound(page, 'low');
  await page.clock.runFor(120_000);
  await expect(h1(page, 'These account details have expired')).toBeFocused();
  await expect(link(page, 'Start a new tip')).toHaveAttribute('href', '/@ada');
  await expect(heart(page)).toHaveCount(0);
  await sound(page, 'expired');
});

test('the connection drops mid-payment: never “pay again”', async ({
  page,
  context,
}) => {
  await visit(page, {
    status: (call) => (call === 0 ? { state: 'waiting' } : 'never'),
  });
  await payByCard(page);
  await at(page, 'working');
  await context.setOffline(true);
  await expect(page.getByText('We lost the connection')).toBeVisible();
  await expect(pay(page)).toHaveCount(0);
  await expect(heart(page)).toHaveCount(0);
  await expect(button(page, 'Check again')).toBeVisible();
  await context.setOffline(false);
  await at(page, 'form');
});

for (const [name, world, title, words, face] of [
  [
    'hold',
    { open: refused(409, 'TIPPING_NOT_OPEN') },
    'Tips can’t be taken right now',
    'You haven’t been charged. Please try again later.',
    false,
  ],
  [
    'old',
    { open: refused(409, 'QUOTE_EXPIRED') },
    'This tip can’t be paid any more',
    'Too much time has passed since you started it. You haven’t been charged.',
    false,
  ],
  [
    'already paid',
    { view: tip({ state: 'paid' }) },
    'You’ve already paid this tip',
    'There’s nothing more to pay.',
    true,
  ],
  [
    'another tab',
    { token: false },
    'We can’t open this payment here',
    'Payment pages only open in the tab where the tip was started. Go back to that tab, or start a new tip.',
    true,
  ],
  [
    'not loaded',
    { view: 'offline' },
    'We couldn’t load this payment',
    'Check your connection, then try again. Nothing was started just now.',
    false,
  ],
  [
    'the partner’s page',
    { view: tip({ scriptUrl: null }), open: 'never' },
    'Taking you to our payment partner',
    'The payment form didn’t load here, so you’ll pay on their secure page instead. It’s the same tip and the same amount.',
    true,
  ],
] as [string, World, string, string, boolean][])
  test(`${name}: ${title}`, async ({ page }) => {
    await visit(page, world);
    await expect(h1(page, title)).toBeVisible();
    await expect(page.getByText(words)).toBeVisible();
    // A face only where nothing went wrong with the money.
    await expect(heart(page)).toHaveCount(face ? 1 : 0);
    await sound(page, name);
  });

// Approved 27 Dec 2026 (board batch 16): said before paying by card, when TipMe takes a fee.
test('a refund: what comes back is said above Pay, for a card only @mobile', async ({
  page,
}) => {
  await visit(page, { view: tip({ refundFeeMinor: '25000' }) });
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  const said = page.getByText(
    'If this tip is refunded, you get back ₦4,750. TipMe keeps its ₦250 fee.',
    { exact: true },
  );
  await expect(said).toBeVisible();
  await expect(said).toHaveCSS('padding', '11px 14px');
  const line = await said.boundingBox();
  const button = await pay(page).boundingBox();
  expect(line!.y + line!.height).toBeLessThanOrEqual(button!.y);
  await sound(page, 'refund');
  await page.getByRole('radio', { name: 'Bank transfer' }).check({
    force: true,
  });
  await expect(page.getByText(/refund/i)).toHaveCount(0);
});

test('a refund: nothing is said when no fee is taken; an app’s fee stays with it, and kobo show', async ({
  page,
}) => {
  await visit(page);
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  await expect(page.getByText(/refund/i)).toHaveCount(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await visit(page, {
    view: tip({
      amountMinor: '123456700',
      totalMinor: '123481700',
      refundFeeMinor: '6172835',
      appFee: { appName: 'Lagos Creators', feeMinor: '25000' },
    }),
    read: payment({ amount: '1234817.000000000000000000' }),
  });
  await at(page, 'form');
  await expect(
    page.getByText(
      'If this tip is refunded, you get back ₦1,172,838.65. TipMe keeps its ₦61,728.35 fee, and Lagos Creators keep theirs.',
      { exact: true },
    ),
  ).toBeVisible();
  await sound(page, 'refund, with an app’s fee');
});

test('a refund: before the partner’s own page, it is said and the person goes when they press @mobile', async ({
  page,
}) => {
  await visit(page, {
    view: tip({ scriptUrl: null, refundFeeMinor: '25000' }),
    open: { ui: 'hosted', checkoutUrl: PARTNER_PAGE },
  });
  await expect(h1(page, 'Pay on our payment partner’s page')).toBeVisible();
  await expect(
    page.getByText(
      'If this tip is refunded, you get back ₦4,750. TipMe keeps its ₦250 fee.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText('₦5,000 to Ada')).toBeVisible();
  const go = button(page, 'Go there and pay');
  await expect(go).toBeEnabled();
  await sound(page, 'refund, before leaving');
  expect(page.url()).toContain(`/pay/${ID}`);
  await go.click();
  await page.waitForURL(PARTNER_PAGE);
});

test('a long name, a big amount and an app’s fee fit, dark too', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await visit(page, {
    view: tip({
      recipient: { handle: 'ada', displayName: LONG },
      amountMinor: '123456700',
      totalMinor: '123481700',
      returnHost: 'shop.example.com',
      returnUrl: 'https://shop.example.com/done?checkout_id=chk_1',
      appFee: { appName: 'Lagos Creators', feeMinor: '25000' },
    }),
    read: payment({ amount: '1234817.000000000000000000' }),
    confirm: { result: 'succeeded' },
  });
  await at(page, 'form');
  await expect(page.locator('.pub-amount')).toHaveText('₦1,234,817');
  await expect(page.getByText('Added by the app, not TipMe')).toBeVisible();
  await expect(link(page, 'Back to shop.example.com')).toHaveAttribute(
    'href',
    'https://shop.example.com/done?checkout_id=chk_1',
  );
  const paying = button(page, 'Pay ₦1,234,817');
  await expect(paying).toBeEnabled();
  // The partner's boxes are as dark as the card, with no white round them.
  const frame: Locator = page.locator('iframe[title="Card number"]');
  await expect(frame).toHaveCSS('color-scheme', 'light');
  expect(await cornerOf(page, frame)).toBe('#1b1a20');
  await sound(page, 'long');
  await emailField(page).fill(EMAIL);
  await fillCard(page);
  await paying.click();
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  await sound(page, 'long, confirming');
});

// Owner, 25 Dec 2026: the creator's page style, and lilac for a creator on Classic.
test('in the creator’s style: the page, the boxes, the heart’s road, light and dark @mobile', async ({
  page,
}) => {
  await visit(page, {
    look: lookIn('linen'),
    confirm: { result: 'succeeded' },
  });
  await at(page, 'form');
  await expect(page.locator('[data-pay]')).toHaveAttribute(
    'data-look',
    'linen',
  );
  const ground = page.locator('html');
  await expect(ground).toHaveCSS('background-color', 'rgb(246, 241, 232)');
  await expect(page.locator('.pub')).toHaveCSS('font-family', /Studio Inter/);
  // The partner's boxes take the style's card.
  expect(
    await cornerOf(page, page.locator('iframe[title="Card number"]')),
  ).toBe('#fffdf8');
  await sound(page, 'linen');
  await emailField(page).fill(EMAIL);
  await fillCard(page);
  await pay(page).click();
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  await expect(h1(page, 'Confirming your tip')).toHaveCSS(
    'font-family',
    /Studio (?!Inter)/,
  );
  await sound(page, 'linen, confirming');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(ground).not.toHaveCSS('background-color', 'rgb(246, 241, 232)');
  await sound(page, 'linen, confirming, dark');
});

test('a style the creator fixed to dark holds on a light phone; a transfer in it reads', async ({
  page,
}) => {
  await visit(page, {
    look: lookIn('stage', 'dark'),
    confirm: { result: 'transfer', instructions: account(29.6) },
  });
  await at(page, 'form');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  // The boxes are clear, so axe takes the partner's white words to sit on white: read them on what is
  // really behind them.
  const frame = page.locator('iframe[title="Card number"]');
  expect(contrastRatio('#ffffff', await cornerOf(page, frame))).toBeGreaterThan(
    7,
  );
  await expect(box(page, 'Card number').locator('label').first()).toHaveCSS(
    'color',
    /^rgb\((2[2-5]\d)(, 2[2-5]\d){2}\)$/,
  );
  await sound(page, 'stage', 'iframe');
  await showAccount(page);
  await at(page, 'transfer');
  await sound(page, 'stage, transfer');
});

test('a tip made at a business stays lilac, and its page’s style isn’t asked for', async ({
  page,
}) => {
  await page.addInitScript((id) => {
    sessionStorage.setItem(
      `tipme.pending.${id}`,
      JSON.stringify({ optIn: false, handle: 'ada', business: 'mama-put' }),
    );
  }, ID);
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/receipt-look/')) asked += 1;
  });
  await visit(page, { look: lookIn('linen') });
  await at(page, 'form');
  await expect(page.locator('[data-pay]')).toHaveAttribute(
    'data-look',
    'lilac',
  );
  await expect(page.locator('html')).toHaveCSS(
    'background-color',
    'rgb(231, 219, 255)',
  );
  expect(asked).toBe(0);
});

test('nothing the page does is refused by its own policy, and it is left with a full load', async ({
  page,
}) => {
  const refusals: string[] = [];
  page.on('console', (message) => {
    if (/content security policy|refused to/i.test(message.text()))
      refusals.push(message.text());
  });
  await visit(page, { open: opened, look: lookIn('journal') });
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  await link(page, 'Privacy').hover();
  expect(refusals).toEqual([]);
  // A new document each time: the payment page's policy never follows the visitor.
  await page.evaluate(() => {
    (window as { here?: boolean }).here = true;
  });
  await link(page, 'Privacy').click();
  await page.waitForURL('**/legal/privacy');
  expect(
    await page.evaluate(() => (window as { here?: boolean }).here),
  ).toBeUndefined();
});

test('with the switch off, the page is today’s', async ({ page, context }) => {
  await context.clearCookies();
  await visit(page);
  await at(page, 'form');
  await expect(page.locator('.tpr-pay')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
