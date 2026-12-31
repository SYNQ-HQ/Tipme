import { expect, test, type Page } from '@playwright/test';
import { contrastRatio } from '../../apps/web/src/lib/qr-render';
import { expectAccessible, fitsViewport } from './helpers';
import {
  at,
  box,
  cornerOf,
  EMAIL,
  emailField,
  ID,
  payment,
  refused,
  tip,
  visit,
  type World,
} from './pay-page-fixtures';
import { LONG_NAME } from './profile-fixtures';
import { lookIn } from './pub-looks';
import { redesignOn } from './redesign-preview';

// A tip from abroad on TipMe's payment page (board batch 19, approved 28 Dec 2026): the pretend
// partner's real script and its one card box, with every answer given here. Nothing is paid.

test.describe.configure({ timeout: 120_000 });

const charge = (tipMinor: number, fee: number) => ({
  currency: 'USD',
  tipMinor: String(tipMinor),
  cardFeeMinor: String(fee),
  totalMinor: String(tipMinor + fee),
});
const abroad = (extra: Record<string, unknown> = {}) =>
  tip({
    amountMinor: '1485000',
    totalMinor: '1485000',
    methods: ['card'],
    charge: charge(1000, 116),
    ...extra,
  });
const see = (page: Page, world: World = {}) =>
  visit(page, {
    view: abroad(),
    read: payment({
      amount: '11.160000000000000000',
      currency: 'USD',
      paymentMethods: ['card'],
    }),
    ...world,
  });

const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const pay = (page: Page) => page.getByRole('button', { name: 'Pay $11.16' });
const card = (page: Page) => box(page, 'Card');
const pub = (page: Page) => page.locator('.pub');
async function fill(page: Page, number = '4242 4242 4242 4242') {
  await card(page).getByLabel('Card number').fill(number);
  await card(page).getByLabel('Expiry date').fill('12 / 30');
  await card(page).getByLabel('Security code').fill('123');
}
async function send(page: Page, number?: string) {
  await at(page, 'form');
  await emailField(page).fill(EMAIL);
  await fill(page, number);
  await pay(page).click();
}
/** Dollars only, nothing sideways at any width, 44px to press, no partner named, and axe. */
async function sound(page: Page, name: string) {
  const pictures = process.env.ABROAD_PAY_SCREENS;
  for (const width of pictures ? [390, 1280] : []) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({
      path: `${pictures}/${name}-${width}.png`,
      animations: 'disabled',
    });
  }
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const no of ['₦', 'naira', 'bank transfer', 'partner', 'bachs'])
    expect(words, name).not.toContain(no);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => fitsViewport(page), { message: `${name} ${width}` })
      .toBe(true);
  }
  const small = await page
    .locator('.pub :is(a, button, input):visible')
    .evaluateAll((all) =>
      all
        .filter((one) => one.getBoundingClientRect().height < 43.5)
        .map((one) => one.textContent),
    );
  expect(small, name).toEqual([]);
  await expectAccessible(page);
}

test.beforeEach(async ({ context }) => redesignOn(context));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a card from abroad: the dollars, the fee said once, one box, and declined @mobile', async ({
  page,
}) => {
  const confirmed: unknown[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/browser/confirm') && r.method() === 'POST')
      confirmed.push(r.postDataJSON());
  });
  await see(page, {
    confirm: (call) =>
      call === 0 ? { result: 'declined' } : { result: 'succeeded' },
  });
  await at(page, 'form');
  await expect(page.locator('.pub-amount')).toHaveText('$11.16');
  await expect(page.locator('.pub-pay__plus')).toHaveText(
    'Your $10 tip, plus a $1.16 card fee',
  );
  await expect(page.getByText(/card fee/)).toHaveCount(1);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.locator('iframe[title="Card"]')).toHaveCount(1);
  await expect(page.locator('iframe[title="Card number"]')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Card' })).toBeVisible();
  // The partner's box has its own heading, so ours is only read out.
  await expect(card(page).getByText('Card information')).toBeVisible();
  const ours = page
    .locator('.pub-pay__card')
    .getByText('Card', { exact: true });
  await expect(ours).toHaveClass('sr-only');
  await expect(pay(page)).toBeEnabled();
  await sound(page, 'form');

  await pay(page).click();
  await expect(
    page.getByText('Enter your email, like name@example.com.'),
  ).toBeVisible();
  await expect(emailField(page)).toBeFocused();
  await sound(page, 'email');
  await emailField(page).fill(EMAIL);
  await pay(page).click();
  await expect(
    page.getByText('Fill in your card number, expiry date and security code.'),
  ).toBeVisible();
  await sound(page, 'card');

  await fill(page, '4000 0000 0000 0002');
  await pay(page).click();
  await expect(page.locator('.pub').getByRole('alert')).toHaveText(
    'This payment was declinedYour tip wasn’t sent.',
  );
  // What to do next is said once, by the partner's box, until another card is typed.
  const why = card(page).getByText('Try again, contact them');
  await expect(why).toBeVisible();
  // The payment keeps the email it was given: still in its box, and it can't be changed.
  await expect(emailField(page)).toHaveValue(EMAIL);
  await expect(emailField(page)).toHaveAttribute('readonly', '');
  await expect(pay(page)).toBeFocused();
  await sound(page, 'declined');

  await fill(page);
  await expect(why).toHaveCount(0);
  await pay(page).click();
  await expect(h1(page, 'Confirming your tip')).toBeFocused();
  await expect(page.getByText('$10 to Ada', { exact: true })).toBeAttached();
  await sound(page, 'confirming');
  // Only what the card does left its frame.
  expect(JSON.stringify(confirmed)).not.toContain('4242');
});

test('everything can be done from the keyboard', async ({ page }) => {
  await see(page);
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  await emailField(page).focus();
  await page.keyboard.type(EMAIL);
  for (const typed of ['4242424242424242', '1230', '123']) {
    await page.keyboard.press('Tab');
    await page.keyboard.type(typed);
  }
  await page.keyboard.press('Tab');
  await expect(pay(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await at(page, 'working');
});

test('paying, and longer than usual; then still confirming', async ({
  page,
}) => {
  await page.clock.install();
  await see(page);
  await send(page);
  await at(page, 'working');
  await expect(page.getByRole('button', { name: 'Paying' })).toBeFocused();
  await expect(
    page.getByText('This can take 10 seconds or so. Keep this page open.', {
      exact: true,
    }),
  ).toBeVisible();
  await sound(page, 'paying');
  await page.clock.runFor(21_000);
  await expect(
    page.getByText(
      'Your bank is taking longer than usual. Keep this page open, and don’t pay again.',
      { exact: true },
    ),
  ).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await see(page, { confirm: { result: 'succeeded' } });
  await send(page);
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(h1(page, 'Still confirming your tip')).toBeVisible();
  await expect(
    page.getByText(
      'This is taking longer than usual. You don’t need to pay again.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Go to your receipt' }),
  ).toHaveAttribute('href', `/tip/${ID}`);
  await sound(page, 'longer');
});

test('the bank’s own step shows here, with no other way beside it', async ({
  page,
}) => {
  await see(page, {
    confirm: { result: 'otp' },
    verify: { result: 'declined' },
  });
  await send(page);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Approve it with your bank' }),
  ).toBeFocused();
  await expect(
    page.getByText(
      'Your bank wants to check it’s you. Follow what it asks here.',
      { exact: true },
    ),
  ).toBeVisible();
  const bank = box(page, 'Your bank’s step');
  await expect(bank.getByLabel('One-time code')).toBeVisible();
  await expect(page.locator('iframe[title="Card"]')).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Use another way to pay' }),
  ).toHaveCount(0);
  await sound(page, 'bank');
  await bank.getByLabel('One-time code').fill('1234');
  await bank.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('This payment was declined')).toBeVisible();
});

for (const [name, world, title, words, way] of [
  [
    'closed',
    { open: refused(409, 'DOLLAR_TIPS_CLOSED') },
    'Tips can’t be taken right now',
    'You haven’t been charged. Please try again later.',
    'Try again',
  ],
  [
    'no script',
    { view: abroad({ scriptUrl: null }) },
    'Tips can’t be taken right now',
    'You haven’t been charged. Please try again later.',
    'Try again',
  ],
  [
    'old',
    { open: refused(409, 'QUOTE_EXPIRED') },
    'This tip can’t be paid any more',
    'Too much time has passed since you started it. You haven’t been charged.',
    'Start a new tip',
  ],
  [
    'not loaded',
    { view: 'offline' },
    'We couldn’t load this payment',
    'Check your connection, then try again. Nothing was started just now.',
    'Try again',
  ],
] as [string, World, string, string, string][])
  test(`${name}: ${title}`, async ({ page }) => {
    await see(page, world);
    await expect(h1(page, title)).toBeVisible();
    await expect(page.getByText(words, { exact: true })).toBeVisible();
    await expect(
      page.locator('.pub').getByText(way, { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/pay/${ID}$`));
    await sound(page, name);
  });

test('the partner’s script blocked: said here, never their page', async ({
  page,
}) => {
  await page.route('**/browser/script.js', (route) => route.abort());
  await see(page);
  await expect(h1(page, 'We couldn’t load this payment')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/pay/${ID}$`));
});

test('a long name and $1,370.55 fit, dark, with the box as dark as the card', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await see(page, {
    view: abroad({
      recipient: { handle: 'ada', displayName: LONG_NAME },
      charge: charge(123_450, 13_605),
    }),
  });
  await at(page, 'form');
  await expect(page.locator('.pub-amount')).toHaveText('$1,370.55');
  await expect(page.locator('.pub-pay__plus')).toHaveText(
    'Your $1,234.50 tip, plus a $136.05 card fee',
  );
  await expect(
    page.getByRole('button', { name: 'Pay $1,370.55' }),
  ).toBeEnabled();
  await sound(page, 'long, dark');
  const corner = await cornerOf(page, page.locator('iframe[title="Card"]'));
  expect(contrastRatio('#000000', corner)).toBeLessThan(3);
});

test('in the creator’s style, and still for someone who asked for less motion @mobile', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await see(page, { look: lookIn('linen'), confirm: { result: 'succeeded' } });
  await at(page, 'form');
  await expect(page.locator('.pub-pay')).toHaveAttribute('data-look', 'linen');
  await sound(page, 'linen');
  await send(page);
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' &&
            a.effect?.getTiming().iterations === Infinity,
        ).length,
  );
  expect(moving).toBe(0);
});

test('while the redesign is off, the older look keeps to dollars and one box', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await see(page, { confirm: { result: 'succeeded' } });
  await at(page, 'form');
  await expect(pub(page)).toHaveCount(0);
  await expect(page.locator('.tpr-pay__big')).toHaveText('$11.16');
  await expect(page.locator('iframe[title="Card"]')).toHaveCount(1);
  await expect(page.locator('.tpr-pay')).not.toContainText('₦');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expectAccessible(page);
  await send(page);
  await expect(h1(page, 'Confirming your tip')).toBeVisible();
  await expect(page.locator('.tpr-sum')).toHaveText('A$10 tip to Ada');
});
