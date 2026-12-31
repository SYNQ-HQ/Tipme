import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Pro page and paying for Pro behind dashboard_redesign (approved on the review board,
// 24 Dec 2026). Behaviour only: how it looks is checked by eye on the pull request's pictures. The
// plan, the price and every payment are answered here in the server's shapes, so no payment is made;
// the server's own rules (the price, the PIN, the balance) are proved by its integration tests.

const DAY = 86_400_000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY).toISOString();
const PRICE = { amountMinor: '300000', currency: 'NGN', interval: 'month' };
const month = (endsAt: string) => ({
  startsAt: inDays(-20),
  endsAt,
  graceEndsAt: new Date(Date.parse(endsAt) + 3 * DAY).toISOString(),
  paidBy: 'card',
});
const purchase = (status: string, checkoutUrl: string | null = null) => ({
  purchaseId: '0190a0a0-0000-7000-8000-000000000001',
  status,
  amountMinor: PRICE.amountMinor,
  currency: 'NGN',
  checkoutUrl,
  expiresAt: null,
  paidAt: status === 'PAID' ? new Date().toISOString() : null,
});

/** The plan as GET /v1/me/pro answers it; the returned object can be changed mid-test. */
async function planSays(page: Page, start: Record<string, unknown> = {}) {
  const state: Record<string, unknown> = {
    plan: 'free',
    source: null,
    current: null,
    next: null,
    openPurchase: null,
    price: PRICE,
    methods: ['card'],
    billingOn: true,
    autoRenew: { available: false, on: false, refused: false },
    savings: null,
    ...start,
  };
  await page.route('**/v1/me/pro', (route) =>
    route.fulfill({ json: { data: state } }),
  );
  await page.route('**/v1/plan-fees', (route) =>
    route.fulfill({ json: { data: { freeBps: 500, proBps: 300 } } }),
  );
  return state;
}

/** Answers each purchase in turn and records what was sent. */
async function purchasesAnswer(page: Page, ...answers: object[]) {
  const sent: Record<string, unknown>[] = [];
  await page.route('**/v1/me/pro/purchases', (route) => {
    sent.push(route.request().postDataJSON());
    const answer = (answers[sent.length - 1] ?? answers.at(-1)) as {
      status?: number;
      json: object;
    };
    return route.fulfill(answer);
  });
  return sent;
}

async function pinSays(page: Page, required: boolean) {
  await page.route('**/v1/me/withdrawal-pin', (route) =>
    route.fulfill({
      json: {
        data: {
          required,
          set: true,
          locked: false,
          triesLeft: 5,
          withdrawalsFrom: null,
          resetFrom: null,
        },
      },
    }),
  );
}

async function openPro(page: Page, testInfo: TestInfo) {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/pro');
  await expect(
    page.getByRole('heading', { level: 1, name: 'TipMe Pro' }),
  ).toBeVisible();
}

const screen = (page: Page) => page.locator('main.dr');
const paySheet = (page: Page) => page.getByTestId('pro-pay');

test('Free: the price, what is kept on each plan, and paying by card @mobile', async ({
  page,
}, testInfo) => {
  await planSays(page, {
    autoRenew: { available: true, on: false, refused: false },
  });
  const sent = await purchasesAnswer(page, {
    json: { data: purchase('PENDING', '/dashboard/help?paid-here') },
  });
  await openPro(page, testInfo);
  const main = screen(page);
  await expect(main).toContainText('₦3,000 a month');
  await expect(main).toContainText('On a ₦10,000 tip, Free₦9,500');
  await expect(main).toContainText('On a ₦10,000 tip, Pro₦9,700');
  await expect(main).toContainText('₦150,000 in tips a month');

  await main.getByRole('button', { name: 'Get Pro' }).click();
  await expect(paySheet(page)).toContainText('One month of Pro₦3,000');
  await expect(paySheet(page)).toContainText('Fromtoday');
  // The balance isn't a way to pay here, so it isn't mentioned.
  await expect(paySheet(page)).not.toContainText('balance');
  await paySheet(page)
    .getByRole('switch', { name: /Renew on this card/ })
    .click();
  await paySheet(page)
    .getByRole('button', { name: 'Continue to payment' })
    .click();
  await page.waitForURL(/paid-here/);
  expect(sent).toEqual([
    { expectedAmountMinor: PRICE.amountMinor, autoRenew: true },
  ]);
});

test('From the balance: the PIN is asked for, a wrong one is said there, the right one pays @mobile', async ({
  page,
}, testInfo) => {
  const plan = await planSays(page, { methods: ['card', 'balance'] });
  await pinSays(page, true);
  const sent = await purchasesAnswer(
    page,
    {
      status: 422,
      json: {
        error: {
          code: 'WITHDRAWAL_PIN_WRONG',
          message: 'That PIN isn’t right.',
          triesLeft: 4,
        },
      },
    },
    { json: { data: purchase('PAID') } },
  );
  await openPro(page, testInfo);
  await screen(page).getByRole('button', { name: 'Get Pro' }).click();
  await paySheet(page)
    .getByRole('radio', { name: /My TipMe balance/ })
    .check();
  await expect(paySheet(page)).toContainText(
    'You’ll enter your withdrawal PIN next.',
  );
  await paySheet(page)
    .getByRole('button', { name: 'Pay ₦3,000 from my balance' })
    .click();
  // Nothing is sent before the PIN.
  expect(sent).toEqual([]);

  const ask = page.getByTestId('pro-pin');
  const digits = ask.getByLabel('Withdrawal PIN');
  await digits.fill('1111');
  await ask.getByRole('button', { name: 'Pay ₦3,000' }).click();
  await expect(ask).toContainText('4 tries left');
  await expect(digits).toHaveValue('');

  Object.assign(plan, {
    plan: 'pro',
    source: 'paid',
    current: month(inDays(30)),
  });
  await digits.fill('4826');
  await ask.getByRole('button', { name: 'Pay ₦3,000' }).click();
  await expect(ask).toBeHidden();
  await expect(
    screen(page).getByRole('heading', { name: 'You’re on Pro', exact: true }),
  ).toBeVisible();
  await expect(screen(page)).toContainText('you keep 97% of every tip');
  expect(sent).toEqual([
    {
      expectedAmountMinor: PRICE.amountMinor,
      method: 'balance',
      pin: '1111',
    },
    {
      expectedAmountMinor: PRICE.amountMinor,
      method: 'balance',
      pin: '4826',
    },
  ]);
});

test('From the balance with the PIN not in use: paid at once; a refusal is said on the sheet', async ({
  page,
}, testInfo) => {
  await planSays(page, { methods: ['card', 'balance'] });
  await pinSays(page, false);
  const sent = await purchasesAnswer(
    page,
    {
      status: 422,
      json: { error: { code: 'INSUFFICIENT_BALANCE', message: 'No' } },
    },
    { json: { data: purchase('FAILED') } },
  );
  await openPro(page, testInfo);
  await screen(page).getByRole('button', { name: 'Get Pro' }).click();
  await paySheet(page)
    .getByRole('radio', { name: /My TipMe balance/ })
    .check();
  const pay = paySheet(page).getByRole('button', {
    name: 'Pay ₦3,000 from my balance',
  });
  await pay.click();
  await expect(paySheet(page).getByRole('alert')).toContainText(
    'Your balance is less than ₦3,000.',
  );
  await pay.click();
  await expect(paySheet(page)).toBeHidden();
  const notice = screen(page).locator('.dr-notice');
  await expect(notice).toContainText('The payment didn’t go through');
  // No heart, glad or sad, on a payment that failed (owner, 24 Dec 2026).
  await expect(screen(page).locator('.dr-heart')).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[0]).not.toHaveProperty('pin');
});

test('From the balance, a lost answer: it may have gone through, and paying again is the same payment @mobile', async ({
  page,
}, testInfo) => {
  const plan = await planSays(page, { methods: ['card', 'balance'] });
  await pinSays(page, false);
  const keys: (string | undefined)[] = [];
  await page.route('**/v1/me/pro/purchases', (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    // The second one was paid: only its answer was lost.
    if (keys.length === 2)
      Object.assign(plan, {
        plan: 'pro',
        source: 'paid',
        current: month(inDays(30)),
      });
    return route.abort();
  });
  await openPro(page, testInfo);
  await screen(page).getByRole('button', { name: 'Get Pro' }).click();
  await paySheet(page)
    .getByRole('radio', { name: /My TipMe balance/ })
    .check();
  const pay = paySheet(page).getByRole('button', {
    name: 'Pay ₦3,000 from my balance',
  });
  await pay.click();
  await expect(paySheet(page).getByRole('alert')).toHaveText(
    'We couldn’t confirm this payment. It may have gone through, so check your plan and your balance before you pay again.',
  );
  await pay.click();
  await expect(paySheet(page)).toBeHidden();
  await expect(
    screen(page).getByRole('heading', { name: 'You’re on Pro', exact: true }),
  ).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test('On Pro: renewing, a refused card, and the days after the month each say what to do', async ({
  page,
}, testInfo) => {
  const plan = await planSays(page, {
    plan: 'pro',
    source: 'paid',
    current: month(inDays(10)),
    autoRenew: { available: true, on: true, refused: false },
  });
  await openPro(page, testInfo);
  const main = screen(page);
  await expect(main).toContainText('Your card pays ₦3,000 on');
  // The card pays it: no second way to pay the same month.
  await expect(
    main.getByRole('button', { name: 'Pay for next month' }),
  ).toHaveCount(0);

  plan.autoRenew = { available: true, on: true, refused: true };
  await page.reload();
  await expect(main.locator('.dr-notice')).toContainText(
    'Your card was refused',
  );
  await main
    .locator('.dr-notice')
    .getByRole('button', { name: 'Pay for next month' })
    .click();
  await expect(paySheet(page)).toBeVisible();

  Object.assign(plan, {
    current: month(inDays(-1)),
    autoRenew: { available: true, on: false, refused: false },
  });
  await page.reload();
  await expect(main.locator('.dr-notice')).toContainText(
    'Your Pro month has ended',
  );
  await expect(
    main.locator('.dr-panel').getByRole('button', { name: 'Pay to keep Pro' }),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: 'See my plan' })).toHaveAttribute(
    'href',
    '/dashboard/settings#plan',
  );
});

test('Not on sale yet, an unfinished payment, and a plan that can’t be read', async ({
  page,
}, testInfo) => {
  const plan = await planSays(page, { billingOn: false, price: null });
  await openPro(page, testInfo);
  const main = screen(page);
  await expect(main.getByRole('link', { name: 'Ask for Pro' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Get Pro' })).toHaveCount(0);

  Object.assign(plan, {
    billingOn: true,
    price: PRICE,
    openPurchase: purchase('PENDING', '/dashboard/help?carry-on'),
  });
  await page.reload();
  await expect(main.locator('.dr-notice')).toContainText(
    'Your payment isn’t finished',
  );
  await expect(
    main.getByRole('link', { name: 'Continue to payment' }),
  ).toHaveAttribute('href', '/dashboard/help?carry-on');
  // One payment at a time.
  await expect(main.getByRole('button', { name: 'Get Pro' })).toHaveCount(0);

  await page.unroute('**/v1/me/pro');
  await page.route('**/v1/me/pro', (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
    }),
  );
  await page.reload();
  await expect(main.getByRole('alert').first()).toContainText(
    'We couldn’t load your plan',
  );
  await expect(main.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('with suggestions on, the page says what Pro does first, then whether it’s worth it @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const plan = await planSays(page, {
    savings: { amountMinor: '29000', since: inDays(-84) },
    worth: { tips30Minor: '4860000', lastMonth: null },
  });
  await page.goto('/dashboard/pro');
  const main = page.locator('main.dr');
  await expect(
    main.getByRole('heading', { name: 'Do more with your page' }),
  ).toBeVisible();
  await expect(main).toContainText('A code for each place, up to 20');
  await expect(main).toContainText('TipMe keeps 3% of each tip, not 5%.');
  await expect(main).toContainText('Free is enough for now');
  await expect(main).toContainText(
    'You got ₦48,600 in tips in the last 30 days. The lower fee only pays for Pro above ₦150,000.',
  );
  // One figure of theirs is enough: today's 12 weeks and the ₦10,000 tip are not beside it.
  await expect(main).not.toContainText(/last 12 weeks|₦10,000/);
  await expect(main.getByRole('button', { name: 'Get Pro' })).toBeEnabled();

  plan.worth = {
    tips30Minor: '18200000',
    lastMonth: { savedMinor: '64000', tipsMinor: '18200000' },
  };
  await page.reload();
  await expect(main).toContainText('Pro would have saved you');
  await expect(main).toContainText('₦640 last month');
  await expect(main).toContainText(
    'You got ₦182,000 in tips. That’s after paying ₦3,000 for Pro.',
  );
});
