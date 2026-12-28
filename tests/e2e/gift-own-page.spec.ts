import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { allowClipboard, expectAccessible, readClipboard } from './helpers';
import {
  giftsOf,
  giftTokenFor,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures';
import { sql } from './ops-helpers';
import {
  account,
  at,
  box,
  cornerOf,
  emailField,
  fillCard,
  give,
  opened,
  payment,
  refused,
  type Answers,
} from './pay-page-fixtures';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Paying a gift on TipMe's own page (owner, 28 Dec 2026; board batch 17), behind own_checkout_gifts.
// First every drawn state, on the pretend partner's real script and frames with the answers given here;
// then whole gifts with the switch on, which is everyone's, so those run alone.

const ID = '3b1f7c52-9d0a-4c7e-8d33-1a6f2b1c9d22';
const EMAIL = 'ngozi@example.com';
const PARTNER_PAGE = `${WEB_ORIGIN}/mock-checkout/partner-page`;
const LONG =
  'The Redeemed Assembly of Living Waters and Everlasting Mercy, Ikorodu';

type Data = Record<string, unknown>;
const gift = (extra: Data = {}): Data => ({
  status: 'pending',
  organisation: { name: 'Bright Steps', slug: 'bright-steps', logoPath: null },
  branch: 'Yaba',
  category: 'School fees',
  currency: 'NGN',
  amountMinor: '1000000',
  methods: ['bank_transfer', 'card'],
  now: new Date().toISOString(),
  payment: { open: false, ui: null, expiresAt: null },
  scriptUrl: '/v1/mock-provider/browser/script.js',
  ...extra,
});
const partnerSays = (extra: Data = {}) =>
  payment({ amount: '10000.000000000000000000', ...extra });
const details = (minutes: number) => ({
  ...account(minutes),
  amount: '10000.000000000000000000',
});

interface World {
  view?: Answers;
  open?: Answers;
  receipt?: Answers;
  read?: Answers;
  confirm?: Answers;
  verify?: Answers;
  cancel?: Answers;
  token?: boolean;
  flag?: 'transfer' | 'accepted';
  /** The email the giving page left; null when none was typed. */
  email?: string | null;
  /** The organisation's real look, instead of lilac. */
  realLook?: boolean;
}

/** Answers everything the page asks, then opens it as the giving page does: with its token kept. */
async function visit(page: Page, world: World = {}) {
  const on = async (path: string, answers: Answers, posts?: Answers) => {
    const calls = { GET: 0, POST: 0, OPTIONS: 0 };
    await page.route(`${API_ORIGIN}${path}`, (route) => {
      const method = route.request().method() as keyof typeof calls;
      return give(
        route,
        method === 'POST' && posts ? posts : answers,
        calls[method]++,
      );
    });
  };
  await on(
    `/v1/gifts/${ID}/payment`,
    world.view ?? gift(),
    world.open ?? opened,
  );
  await on(`/v1/gifts/${ID}/receipt`, world.receipt ?? { status: 'pending' });
  const partner = '/v1/mock-provider/browser';
  await on(`${partner}/read`, world.read ?? partnerSays());
  await on(`${partner}/email`, { saved: true });
  await on(`${partner}/confirm`, world.confirm ?? 'never');
  await on(`${partner}/verify`, world.verify ?? 'never');
  await on(`${partner}/cancel`, world.cancel ?? { cancelled: true });
  if (!world.realLook)
    await page.route('**/api/gift-look/**', (route) =>
      route.fulfill({ status: 200, json: { data: null } }),
    );
  await page.addInitScript(
    ([id, token, flag, email]) => {
      if (email) sessionStorage.setItem(`tipme.email.${id}`, email);
      if (token) sessionStorage.setItem(`tipme.gift-token.${id}`, 'token-1');
      if (flag) sessionStorage.setItem(`tipme.pay.${id}`, flag);
    },
    [
      ID,
      world.token !== false,
      world.flag ?? '',
      world.email === null ? '' : (world.email ?? EMAIL),
    ] as const,
  );
  return page.goto(`/give/pay/${ID}`);
}

const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const h2 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 2, name });
const link = (page: Page, name: string) => page.getByRole('link', { name });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name });
const heart = (page: Page) => button(page, 'Squeeze the heart');
const pay = (page: Page) => button(page, /^Pay ₦/);
const byTransfer = (page: Page) =>
  page.getByRole('radio', { name: 'Bank transfer' });

/** Photos for the review only when GIFT_PAY_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string) {
  const dir = process.env.GIFT_PAY_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      animations: 'disabled',
      caret: 'hide',
      fullPage: true,
    });
  }
}

/** No partner's name, no exclamation, nothing sideways at any width, 44px to press, readable. */
async function sound(page: Page, name: string, exclude?: string) {
  const words = await page.locator('body').innerText();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words.toLowerCase(), name).not.toContain(partner);
  expect(words, name).not.toContain('!');
  // The giver pays the gift and nothing else: no fee, and nothing about refunds.
  expect(words, name).not.toMatch(/\bfees?\b(?<!School fees)|refund/i);
  await photo(page, name);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        `${name} ${width}`,
      )
      .toBe(true);
    const small = await page
      .locator(
        '.pub :is(a, button, input:not([type=radio]), label:has(input)):visible',
      )
      .evaluateAll((all) =>
        all
          .filter((one) => one.getBoundingClientRect().height < 43.5)
          .map((one) => one.textContent),
      );
    expect(small, `${name} ${width}`).toEqual([]);
  }
  await expectAccessible(page, exclude);
}

/** From the form, with the email already in it. */
async function payByCard(page: Page, number?: string) {
  await at(page, 'form');
  await fillCard(page, number);
  await pay(page).click();
}
async function showAccount(page: Page) {
  await at(page, 'form');
  await byTransfer(page).check();
  await button(page, 'Show account details').click();
}

test.describe('every drawn state', () => {
  test.describe.configure({ timeout: 150_000 });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('by card: who it is for, the email already there, a decline, then confirming @mobile', async ({
    page,
  }) => {
    await visit(page, {
      confirm: (call) =>
        call === 0 ? { result: 'declined' } : { result: 'succeeded' },
    });
    await at(page, 'form');
    await expect(page.locator('.pub[data-pub="gift-pay"]')).toBeVisible();
    await expect(page.locator('header.site-header')).toHaveCount(0);
    await expect(page.locator('.pub-amount')).toHaveText('₦10,000');
    await expect(page.getByText('You’re giving to')).toBeVisible();
    await expect(page.getByText('For School fees, Yaba')).toBeVisible();
    await expect(link(page, 'Back to Bright Steps’s page')).toHaveAttribute(
      'href',
      '/give/bright-steps',
    );
    await expect(emailField(page)).toHaveValue(EMAIL);
    await expect(
      page.getByText('It’s the one you gave for your receipt.'),
    ).toBeVisible();
    await expect(pay(page)).toHaveText('Pay ₦10,000');
    await expect(pay(page)).toBeEnabled();
    await sound(page, 'busy');

    await emailField(page).fill('ngozi@');
    await pay(page).click();
    await expect(
      page.getByText('Enter your email, like name@example.com.'),
    ).toBeVisible();
    await expect(emailField(page)).toBeFocused();
    await sound(page, 'email');
    await emailField(page).fill(EMAIL);
    await pay(page).click();
    await expect(
      page.getByText(
        'Fill in your card number, expiry date and security code.',
      ),
    ).toBeVisible();
    await sound(page, 'cardbad');

    await fillCard(page, '4000 0000 0000 0002');
    await pay(page).click();
    await expect(page.locator('.pub').getByRole('alert')).toContainText(
      'This payment was declinedYour gift wasn’t sent. Try again, use another card, or pay by bank transfer.',
    );
    await expect(heart(page)).toHaveCount(0);
    await expect(pay(page)).toBeFocused();
    await sound(page, 'declined');

    await fillCard(page);
    await pay(page).click();
    await expect(h1(page, 'Confirming your gift')).toBeFocused();
    await expect(
      page.getByText(
        'Your receipt opens by itself. You don’t need to give again.',
      ),
    ).toBeVisible();
    await expect(
      page.getByText('₦10,000 to Bright Steps', { exact: true }),
    ).toBeAttached();
    await heart(page).click();
    await expect(heart(page)).toHaveAttribute('data-shut', 'true');
    await sound(page, 'confirming');
  });

  test('no email given: the field is empty; a transfer is one key away', async ({
    page,
  }) => {
    await visit(page, { email: null });
    await at(page, 'form');
    await expect(emailField(page)).toHaveValue('');
    // The label says enough (owner, 28 Dec 2026).
    await expect(emailField(page)).toHaveAccessibleDescription('');
    await expect(page.getByText(/payment partner/)).toHaveCount(0);
    await sound(page, 'nomailyet');
    // By keyboard alone: from the email to the choice, then along it.
    await emailField(page).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', { name: 'Card' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(byTransfer(page)).toBeChecked();
    await expect(
      page.getByText(
        'You’ll get an account number to send exactly ₦10,000 to.',
      ),
    ).toBeVisible();
    await sound(page, 'bank');
    await byTransfer(page).focus();
    await page.keyboard.press('Tab');
    const show = button(page, 'Show account details');
    await expect(show).toBeFocused();
    await expect(show).toHaveCSS('outline-style', 'solid');
  });

  test('a small gift: only a transfer is offered, by the server’s word', async ({
    page,
  }) => {
    await visit(page, {
      view: gift({ amountMinor: '500000', methods: ['bank_transfer'] }),
      read: payment({ paymentMethods: ['bank_transfer'] }),
      confirm: {
        result: 'transfer',
        instructions: { ...account(29.6) },
      },
    });
    await at(page, 'form');
    await expect(h2(page, 'Pay by bank transfer')).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.locator('iframe[title="Card number"]')).toBeHidden();
    await sound(page, 'onlybank');
    await button(page, 'Show account details').click();
    await expect(
      h2(page, 'Send exactly ₦5,000 from your bank app'),
    ).toBeFocused();
    await expect(button(page, 'Use another way to pay')).toHaveCount(0);
  });

  test('loading; and getting the account details', async ({ page }) => {
    await visit(page, { view: 'never' });
    // While the page streams in, its placeholder is there twice for a moment, one of them hidden.
    await expect(page.locator('[data-pay="loading"]')).toHaveCount(1);
    await expect(page.locator('[data-pay="loading"]')).toBeVisible();
    await sound(page, 'loading');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await visit(page);
    await showAccount(page);
    await at(page, 'getting');
    await expect(button(page, 'Getting your account details')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await sound(page, 'getting');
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
    await expect(link(page, 'Back to Bright Steps’s page')).toHaveCount(0);
    await expect(page.getByText(/^This can take 10 seconds/)).toBeVisible();
    await sound(page, 'paying');
    await page.clock.runFor(21_000);
    await expect(
      page.getByText(/^Your bank is taking longer than usual\./),
    ).toBeVisible();
    await sound(page, 'slow');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await visit(page, { confirm: { result: 'succeeded' } });
    await payByCard(page);
    await expect(h1(page, 'Confirming your gift')).toBeVisible();
    await expect(page.locator('.pub-carry')).not.toHaveAttribute('data-still');
    await page.clock.runFor(31_000);
    await expect(h1(page, 'Still confirming your gift')).toBeVisible();
    await expect(page.locator('.pub-carry')).toHaveAttribute('data-still');
    await expect(link(page, 'Go to your receipt')).toHaveAttribute(
      'href',
      `/gift/${ID}`,
    );
    await sound(page, 'longer');
  });

  for (const [state, result, title, label] of [
    ['pin', 'pin', 'Enter your card PIN', 'Card PIN'],
    ['code', 'otp', 'Enter the code from your bank', 'One-time code'],
  ] as const)
    test(`the bank asks for a ${state}, in its own box`, async ({ page }) => {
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
      await sound(page, state);
      // Cancelling is refused: the money may still move, so no other way is offered.
      await button(page, 'Use another way to pay').click();
      await expect(
        page.getByText('We couldn’t cancel this payment'),
      ).toBeVisible();
      await expect(button(page, 'Use another way to pay')).toHaveCount(0);
      await sound(page, state === 'pin' ? 'cant-pin' : 'cant');
      await bank.getByLabel(label).fill('1234');
      await bank.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByText('This payment was declined')).toBeVisible();
    });

  test('by bank transfer: the details, asking first, and the link to come back to @mobile', async ({
    page,
  }) => {
    await allowClipboard(page);
    await visit(page, {
      confirm: { result: 'transfer', instructions: details(29.6) },
      cancel: { cancelled: false },
    });
    await showAccount(page);
    await expect(
      h2(page, 'Send exactly ₦10,000 from your bank app'),
    ).toBeFocused();
    await expect(page.getByText('0000 000 000')).toBeVisible();
    await expect(page.getByRole('timer')).toHaveText(/^29:\d\d$/);
    await button(page, 'Copy account number').click();
    await expect(button(page, 'Copied account number')).toBeVisible();
    expect(await readClipboard(page)).toBe('0000000000');
    await expect(button(page, 'Copy account number')).toBeVisible();
    await sound(page, 'transfer');

    await button(page, 'I’ve sent it').click();
    await expect(h2(page, 'Waiting for your transfer')).toBeFocused();
    await expect(page.locator('.pub-carry')).toHaveAttribute('data-still');
    await button(page, 'Copy your receipt link').click();
    await expect(button(page, 'Copied')).toBeVisible();
    expect(await readClipboard(page)).toBe(
      `${WEB_ORIGIN}/gift/${ID}#t=token-1`,
    );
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
    await sound(page, 'stuck');
  });

  test('a transfer runs out of time: never send money to it, and no face', async ({
    page,
  }) => {
    await page.clock.install();
    await visit(page, {
      flag: 'transfer',
      read: partnerSays({ email: EMAIL, instructions: details(1.7) }),
    });
    await at(page, 'transfer');
    await expect(page.getByText('Almost out of time')).toBeVisible();
    await expect(
      page.getByText(/^If you haven’t started the transfer, don’t send it/),
    ).toBeVisible();
    await sound(page, 'low');
    await page.clock.runFor(120_000);
    await expect(h1(page, 'These account details have expired')).toBeFocused();
    await expect(link(page, 'Start a new gift')).toHaveAttribute(
      'href',
      '/give/bright-steps',
    );
    await expect(link(page, 'See your receipt')).toHaveAttribute(
      'href',
      `/gift/${ID}`,
    );
    await expect(heart(page)).toHaveCount(0);
    await sound(page, 'expired');
  });

  test('the connection drops mid-payment: never “give again”', async ({
    page,
    context,
  }) => {
    await visit(page, {
      receipt: (call) => (call === 0 ? { status: 'pending' } : 'never'),
    });
    await payByCard(page);
    await at(page, 'working');
    await context.setOffline(true);
    await expect(page.getByText('We lost the connection')).toBeVisible();
    await expect(pay(page)).toHaveCount(0);
    await expect(button(page, 'Check again')).toBeVisible();
    await context.setOffline(false);
    await at(page, 'form');
  });

  for (const [state, world, title, words, face] of [
    [
      'hold',
      { open: refused(409, 'GIVING_NOT_OPEN') },
      'Gifts can’t be taken right now',
      'No money was taken. Please try again later.',
      false,
    ],
    [
      'closed',
      { open: refused(409, 'GIVING_NOT_TAKING_GIFTS') },
      'Bright Steps isn’t taking gifts now',
      'It changed after you started. No money was taken.',
      false,
    ],
    [
      'old',
      { open: refused(409, 'GIFT_NOT_PAYABLE') },
      'This gift can’t be paid any more',
      'Too much time has passed since you started it. No money was taken.',
      false,
    ],
    [
      'already',
      { view: gift({ status: 'successful' }) },
      'You’ve already paid this gift',
      'There’s nothing more to pay.',
      true,
    ],
    [
      'tab',
      { token: false },
      'We can’t open this payment here',
      'Payment pages only open in the tab where the gift was started. Go back to that tab, or start a new gift.',
      true,
    ],
    [
      'noload',
      { view: 'offline' },
      'We couldn’t load this payment',
      'Check your connection, then try again. Nothing was started just now.',
      false,
    ],
    [
      'away',
      { view: gift({ scriptUrl: null }), open: 'never' },
      'Taking you to our payment partner',
      'The payment form didn’t load here, so you’ll pay on their secure page instead. It’s the same gift and the same amount.',
      true,
    ],
  ] as [string, World, string, string, boolean][])
    test(`${state}: ${title}`, async ({ page }) => {
      await visit(page, world);
      await expect(h1(page, title)).toBeVisible();
      await expect(page.getByText(words)).toBeVisible();
      // A face only where nothing went wrong with the money.
      await expect(heart(page)).toHaveCount(face ? 1 : 0);
      await sound(page, state);
    });

  test('the script is blocked: the same gift is opened for the partner’s own page', async ({
    page,
  }) => {
    const asked: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/payment'))
        asked.push(request.postDataJSON());
    });
    await page.route('**/v1/mock-provider/browser/script.js', (route) =>
      route.abort('blockedbyclient'),
    );
    await visit(page, { open: { ui: 'hosted', checkoutUrl: PARTNER_PAGE } });
    await page.waitForURL(PARTNER_PAGE);
    expect(asked).toEqual([{ ui: 'hosted' }]);
  });

  test('no branch; a long name and a big amount fit, dark too', async ({
    page,
  }) => {
    await visit(page, { view: gift({ branch: null }) });
    await at(page, 'form');
    await expect(
      page.getByText('For School fees', { exact: true }),
    ).toBeVisible();
    await sound(page, 'nobranch');
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    await visit(page, {
      view: gift({
        organisation: { name: LONG, slug: 'living-waters', logoPath: null },
        branch: 'Ikorodu, beside the general hospital and the old post office',
        category: 'Building the new auditorium and the children’s wing',
        amountMinor: '123456700',
      }),
      read: partnerSays({ amount: '1234567.000000000000000000' }),
      confirm: { result: 'succeeded' },
    });
    await at(page, 'form');
    await expect(page.locator('.pub-amount')).toHaveText('₦1,234,567');
    await expect(link(page, 'Back to their page')).toBeVisible();
    await sound(page, 'big');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(pay(page)).toBeEnabled();
    await sound(page, 'big-dark');
    await payByCard(page);
    await expect(h1(page, 'Confirming your gift')).toBeVisible();
    await sound(page, 'big-dark-confirming');
  });

  test('on a dark phone, the partner’s boxes are as dark as the card; motion stands still when asked', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await visit(page, { confirm: { result: 'succeeded' } });
    await at(page, 'form');
    await expect(pay(page)).toBeEnabled();
    expect(
      await cornerOf(page, page.locator('iframe[title="Card number"]')),
    ).toBe('#1b1a20');
    await sound(page, 'dark');
    await payByCard(page);
    await expect(h1(page, 'Confirming your gift')).toBeVisible();
    // Nothing goes on moving.
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (one) =>
                one.playState === 'running' &&
                one.effect?.getComputedTiming().iterations === Infinity,
            ).length,
      ),
    ).toBe(0);
    await sound(page, 'dark-confirming');
  });

  for (const [style, ground] of [
    ['linen', 'rgb(246, 241, 232)'],
    ['stage', null],
  ] as const)
    test(`in the organisation’s ${style} style: the page, the boxes and the transfer`, async ({
      page,
    }) => {
      const org = await seedOrganisation({
        name: 'Bright Steps',
        plan: 'pro',
        studioStyle: style,
      });
      await visit(page, {
        realLook: true,
        view: gift({
          organisation: {
            name: 'Bright Steps',
            slug: org.slug,
            logoPath: null,
          },
        }),
        confirm: { result: 'transfer', instructions: details(29.6) },
      });
      await at(page, 'form');
      await expect(page.locator('[data-pay]')).toHaveAttribute(
        'data-look',
        style,
      );
      if (ground)
        await expect(page.locator('html')).toHaveCSS(
          'background-color',
          ground,
        );
      await expect(page.locator('.pub')).toHaveCSS('font-family', /Studio /);
      await expect(pay(page)).toBeEnabled();
      // The boxes are clear, so axe can't tell what a dark style's light words sit on.
      await sound(page, style, 'iframe');
      await showAccount(page);
      await at(page, 'transfer');
      await sound(page, `${style}-transfer`);
    });

  test('its headers: only here the partner’s script, not indexed, no referrer, no store', async ({
    page,
  }) => {
    const refusals: string[] = [];
    page.on('console', (message) => {
      if (/content security policy|refused to/i.test(message.text()))
        refusals.push(message.text());
    });
    const answer = await visit(page);
    const headers = answer!.headers();
    const policy = headers['content-security-policy']!;
    const connect = /connect-src ([^;]+)/.exec(policy)![1]!.split(' ');
    expect(connect).not.toContain('https:');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-robots-tag'] ?? '').toContain('noindex');
    await at(page, 'form');
    await expect(pay(page)).toBeEnabled();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      /noindex/,
    );
    // The page may not read the account of whoever is signed in: the partner's script runs here.
    expect(
      await page.evaluate(
        (url) =>
          fetch(url, { credentials: 'include' }).then(
            () => 'read',
            () => 'refused',
          ),
        `${API_ORIGIN}/v1/me/account`,
      ),
    ).toBe('refused');
    expect(refusals.filter((one) => !one.includes('/v1/me/account'))).toEqual(
      [],
    );
    // Left with a new document, so its policy never follows the visitor.
    await page.evaluate(() => {
      (window as { here?: boolean }).here = true;
    });
    await link(page, 'Privacy').click();
    await page.waitForURL('**/legal/privacy');
    expect(
      await page.evaluate(() => (window as { here?: boolean }).here),
    ).toBeUndefined();
  });
});

test.describe('whole gifts, with the switch on', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });
  const GIVER = 'giver.private@example.com';

  const setSwitch = (on: boolean) =>
    sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('own_checkout_gifts', $1, 'staff', now(), 'Set by the e2e test')
       ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
      [on],
    );
  const collecting = async () => {
    const org = await seedOrganisation({ route: 'collect' });
    await seedOrganisationBank(org.organisationId);
    return org;
  };
  const ownPage = async (slug: string) => {
    const answer = await fetch(`${API_ORIGIN}/v1/give/${slug}`);
    const body = (await answer.json()) as {
      data?: { organisation: { ownPage?: true } };
    };
    return body.data?.organisation.ownPage ?? false;
  };
  test.beforeAll(async () => {
    await setSwitch(true);
    const org = await collecting();
    // The API keeps switches for up to 15 seconds.
    await expect
      .poll(() => ownPage(org.slug), { timeout: 40_000, intervals: [2000] })
      .toBe(true);
  });
  test.afterAll(() => setSwitch(false));

  /** From the giving page, with an email typed for the receipt, to the payment page. */
  async function toPayment(page: Page, slug: string, email = GIVER) {
    await redesignOn(page.context());
    await page.goto(`/give/${slug}/offering`);
    await page.getByRole('radio', { name: '₦10,000' }).check();
    await page.getByLabel('Receipt to').fill(email);
    await button(page, 'Give ₦10,000').click();
    await page.waitForURL(/\/give\/pay\/[0-9a-f-]{36}$/);
    await expect(page.locator('[data-pay="form"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(pay(page)).toBeEnabled({ timeout: 20_000 });
    return new URL(page.url()).pathname.split('/')[3]!;
  }
  const receipt = (page: Page) =>
    expect(h1(page, 'Thank you for giving to Grace Assembly')).toBeVisible({
      timeout: 30_000,
    });
  const step = (page: Page) =>
    box(page, 'Your bank’s step').getByLabel('One-time code');

  test('a card: the giving form, our page, the receipt; the secret is nowhere, the email in no address @alone', async ({
    page,
  }) => {
    const org = await collecting();
    const secrets = new Set<string>();
    const urls: string[] = [];
    const referrers: string[] = [];
    page.on('request', (request) => {
      urls.push(request.url());
      const from = request.headers()['referer'] ?? '';
      if (from.includes('/give/pay/')) referrers.push(from);
    });
    page.on('response', async (response) => {
      if (
        response.request().method() !== 'POST' ||
        !/\/v1\/gifts\/[^/]+\/payment$/.test(response.url())
      )
        return;
      const body = (await response.json().catch(() => null)) as {
        data?: { clientSecret?: string };
      } | null;
      if (body?.data?.clientSecret) secrets.add(body.data.clientSecret);
    });
    const giftId = await toPayment(page, org.slug);
    await expect(emailField(page)).toHaveValue(GIVER);
    await fillCard(page, '4000 0000 0000 0002');
    await pay(page).click();
    await expect(page.getByText('This payment was declined')).toBeVisible();
    await expect(pay(page)).toBeEnabled({ timeout: 20_000 });
    await fillCard(page);
    await pay(page).click();
    await page.waitForURL(`**/gift/${giftId}`);
    await receipt(page);
    expect(await giftsOf(org.organisationId)).toMatchObject([
      { giftId, status: 'successful', route: 'collect', method: 'card' },
    ]);
    expect(secrets.size).toBe(1);
    const [secret] = [...secrets] as [string];
    const kept = await page.evaluate(() =>
      JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
        location.href,
      ]),
    );
    for (const text of [...urls, kept])
      for (const hidden of [secret, GIVER, encodeURIComponent(GIVER)])
        expect(text).not.toContain(hidden);
    expect(referrers).toEqual([]);
    // Nor in what the server keeps of the gift.
    const [row] = await sql(`SELECT * FROM giving_gifts WHERE id = $1`, [
      giftId,
    ]);
    expect(JSON.stringify(row)).not.toContain(secret);
    // Back never offers to pay again.
    await page.goto(`/give/pay/${giftId}`);
    await at(page, 'paid');
    await link(page, 'See your receipt').click();
    await receipt(page);
  });

  test('a bank transfer opens the receipt by itself @alone', async ({
    page,
  }) => {
    const org = await collecting();
    const giftId = await toPayment(page, org.slug);
    await byTransfer(page).check();
    await button(page, 'Show account details').click();
    await expect(page.locator('[data-pay="transfer"]')).toBeVisible({
      timeout: 20_000,
    });
    await button(page, 'I’ve sent it').click();
    await page.waitForURL(`**/gift/${giftId}`, { timeout: 60_000 });
    await receipt(page);
    expect(await giftsOf(org.organisationId)).toMatchObject([
      { status: 'successful', method: 'bank_transfer' },
    ]);
  });

  test('two tabs, one payment: a reload keeps the account; paid in one, the other opens the receipt @alone', async ({
    page,
  }) => {
    const org = await collecting();
    const giftId = await toPayment(
      page,
      org.slug,
      'giver.example+never@example.com',
    );
    await byTransfer(page).check();
    await button(page, 'Show account details').click();
    const number = page.locator('.pub-acc__number');
    await expect(number).toBeVisible({ timeout: 20_000 });
    const before = await number.innerText();
    await page.reload();
    await expect(number).toHaveText(before, { timeout: 20_000 });

    const other = await page.context().newPage();
    await other.goto(`/give/pay/${giftId}#t=${giftTokenFor(giftId)}`);
    await expect(other.locator('.pub-acc__number')).toHaveText(before, {
      timeout: 20_000,
    });
    await expect.poll(() => new URL(other.url()).hash).toBe('');
    await button(other, 'Use another way to pay').click();
    await button(other, 'I haven’t sent it. Change').click();
    await expect(pay(other)).toBeEnabled({ timeout: 20_000 });
    await fillCard(other, '4000 0000 0000 3184');
    await pay(other).click();
    await step(other).fill('123456');
    await box(other, 'Your bank’s step')
      .getByRole('button', { name: 'Continue' })
      .click();
    await other.waitForURL(`**/gift/${giftId}`, { timeout: 30_000 });
    await receipt(other);
    await page.bringToFront();
    await page.waitForURL(`**/gift/${giftId}`, { timeout: 60_000 });
    await receipt(page);
  });

  test('the script is blocked: the partner’s own page, then the same receipt @alone', async ({
    page,
  }) => {
    const org = await collecting();
    await page.route('**/v1/mock-provider/browser/script.js', (route) =>
      route.abort('blockedbyclient'),
    );
    await redesignOn(page.context());
    await page.goto(`/give/${org.slug}/offering`);
    await page.getByRole('radio', { name: '₦10,000' }).check();
    await button(page, 'Give ₦10,000').click();
    await page.waitForURL(/\/mock-checkout\//, { timeout: 30_000 });
    await button(page, /^Pay by card/).click();
    await page.waitForURL(/\/gift\/[0-9a-f-]{36}$/);
    await receipt(page);
    expect(await giftsOf(org.organisationId)).toHaveLength(1);
  });

  test('today’s giving form comes here too; an organisation paid straight keeps the partner’s page @alone', async ({
    page,
  }) => {
    const org = await collecting();
    await page.goto(`/give/${org.slug}/offering`);
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: /other amount/i }).fill('6,000');
    await main.getByRole('button', { name: 'Continue' }).click();
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(
      main.getByText('We use it for your payment and your receipt.'),
    ).toBeVisible();
    await main.getByRole('button', { name: 'Give ₦6,000' }).click();
    await page.waitForURL(/\/give\/pay\/[0-9a-f-]{36}$/);
    await expect(page.locator('.pub-amount')).toHaveText('₦6,000');

    const direct = await seedOrganisation();
    expect(await ownPage(direct.slug)).toBe(false);
    await page.goto(`/give/${direct.slug}/offering`);
    await main.getByRole('textbox', { name: /other amount/i }).fill('6,000');
    await main.getByRole('button', { name: 'Continue' }).click();
    await main.getByRole('button', { name: 'Continue' }).click();
    await main.getByRole('button', { name: 'Give ₦6,000' }).click();
    await page.waitForURL(/\/mock-checkout\//);
  });
});
