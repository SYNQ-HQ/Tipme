import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BusinessDetail, BusinessPro } from '../../packages/contracts/src';
import { accountOf, seedBusiness } from './business-fixtures';
import {
  gotoSettled,
  signOutOfDashboard,
  signUpRecipient,
  violationLines,
  withAxe,
} from './helpers';
import { sql } from './ops-helpers';
import { posterOn } from './poster-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Business Pro on the web (boards BP1 and BP2, owner 22 Dec 2026). The first two tests turn the real
// switches on, which every business on the lane feels, so they run @alone and turn them off again.
// The rest answer the plan's read here, at a price that is not the one in the database, so a number
// written into the page would show.

test.describe.configure({ timeout: 150_000 });

const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1440, height: 900 };
const PROVIDER = /bachs|paystack|flutterwave|stripe/i;
/** With BUSINESS_PRO_SHOTS set: each state at a phone's and a desktop's size, for review. */
const SHOTS = process.env.BUSINESS_PRO_SHOTS;

const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['business_pro', 'business_pro_billing']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** axe on this feature's own part: the frame's footer wordmark and the home's tape are not its. */
const partAccessible = (page: Page, part: string) =>
  withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .include(part)
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });

const planUrl = (businessId: string) =>
  `/dashboard/business?business=${businessId}#plan`;

/** An owner of a verified business, on the poster dashboard. */
async function owner(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  await posterOn(page);
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    name: 'Example Café',
    locations: [{ slug: 'lekki', name: 'Lekki' }],
  });
  return { ...who, userId, ...business };
}

/** The API reads its switches again within 15 seconds: wait until this person's business says so. */
const switchesFelt = (page: Page, businessId: string) =>
  expect
    .poll(
      async () =>
        (
          await page.request.get(
            `${API_ORIGIN}/v1/me/businesses/${businessId}/pro`,
          )
        ).status(),
      { timeout: 30_000 },
    )
    .toBe(200);

async function invite(page: Page, email: string) {
  const staff = page.locator('#people');
  await staff.getByLabel('Their email address').fill(email);
  await staff.getByRole('button', { name: 'Send invitation' }).click();
  return staff;
}

test('@alone Free is full: the typed email is kept, a month is bought, it turns on once confirmed, and the invitation goes out', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await setSwitches(true);
  try {
    await switchesFelt(page, businessId);
    await page.goto(`/dashboard/business?business=${businessId}`);
    for (const n of [1, 2, 3]) {
      const staff = await invite(page, `staff${n}@example.com`);
      await expect(staff).toContainText(
        `Invitation sent to staff${n}@example.com.`,
      );
    }
    const staff = await invite(page, 'bola@example.com');
    const moment = page.getByTestId('business-limit-staff');
    await expect(
      moment.getByRole('heading', { name: 'Free includes 3 staff' }),
    ).toBeFocused();
    await expect(moment).toContainText(
      'Business Pro allows up to 25, for ₦5,000 a month. 3 of 3 staff spots are used, including invitations.',
    );
    await expect(moment).toContainText('We’ve kept bola@example.com.');
    expect(await fits(page)).toBe(true);

    // "Not now" gives the form back, with what was typed.
    await moment.getByRole('button', { name: 'Not now' }).click();
    const send = staff.getByRole('button', { name: 'Send invitation' });
    await expect(send).toBeFocused();
    await expect(staff.getByLabel('Their email address')).toHaveValue(
      'bola@example.com',
    );
    await send.click();
    await moment.getByRole('link', { name: 'See Business Pro' }).click();

    await expect(page).toHaveURL(/#plan$/);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Room for your whole team.',
      }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Get Business Pro' }).click();
    const sheet = page.getByRole('dialog', { name: 'Get Business Pro' });
    await expect(sheet).toContainText('Example Café');
    await expect(sheet).toContainText('₦5,000');
    // Back closes the sheet and stays on the plan.
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/#plan$/);
    await page.getByRole('button', { name: 'Get Business Pro' }).click();
    await sheet.getByRole('button', { name: 'Continue to payment' }).click();
    await page.waitForURL(/\/mock-checkout\/mock_pro_/);
    const reference = decodeURIComponent(
      new URL(page.url()).pathname.split('/').pop()!,
    );

    // Coming back proves nothing: not paid yet, so it is not on.
    await page.goto(planUrl(businessId));
    await expect(page.getByTestId('plan-pending')).toContainText(
      'We’re confirming your payment',
    );
    await expect(page.getByTestId('plan-word')).toHaveCount(0);
    await expect(page.getByText('Thank you.')).toHaveCount(0);

    const paid = await page.request.post(
      `${API_ORIGIN}/v1/mock-provider/checkout/${encodeURIComponent(reference)}`,
      { data: { outcome: 'succeed', method: 'card' } },
    );
    expect(paid.ok()).toBe(true);
    await expect(page.getByTestId('plan-word')).toHaveText('On.', {
      timeout: 30_000,
    });
    await expect(
      page.getByText('Thank you. Example Café is on Business Pro until'),
    ).toBeVisible();
    await expect(page.getByTestId('plan-sentence')).toContainText('Paid until');

    // The invitation that could not go out is offered, and goes out.
    await page.getByRole('link', { name: 'See staff' }).click();
    await expect(staff).toContainText(
      'We’ve kept bola@example.com. You can send the invitation now.',
    );
    await staff.getByRole('button', { name: 'Send invitation' }).click();
    await expect(staff).toContainText('Invitation sent to bola@example.com.');
    await page.reload();
    await expect(staff.getByLabel('Their email address')).toHaveValue('');
  } finally {
    await setSwitches(false);
  }
});

test('@alone a location manager is told whom to ask: no price and nothing to buy, on the staff form and on the plan', async ({
  page,
  browser,
}, testInfo) => {
  const ownerPage = await (await browser.newContext()).newPage();
  const { businessId, locations } = await owner(ownerPage, testInfo);
  await page.setViewportSize(PHONE);
  await posterOn(page);
  const manager = await signUpRecipient(page, testInfo);
  const account = await accountOf(manager.email);
  await sql(
    `INSERT INTO business_managers (id, business_id, user_id, role, location_id)
     VALUES (gen_random_uuid(), $1, $2, 'location_manager', $3)`,
    [businessId, account.userId, locations[0]!.id],
  );
  await setSwitches(true);
  try {
    await switchesFelt(page, businessId);
    await page.goto(`/dashboard/business?business=${businessId}`);
    for (const n of [1, 2, 3]) {
      const staff = await invite(page, `team${n}@example.com`);
      await expect(staff).toContainText(
        `Invitation sent to team${n}@example.com.`,
      );
    }
    await invite(page, 'bola@example.com');
    const moment = page.getByTestId('business-limit-staff');
    await expect(moment).toContainText(
      /Ask the owner, .+, about Business Pro\./,
    );
    await expect(moment).not.toContainText('₦');
    await expect(moment.getByRole('link')).toHaveCount(0);
    await partAccessible(page, '.business-limit');
    await shoot(page, 'BP2-3-manager');
    // Never kept there: the form comes back, with what was typed.
    await moment.getByRole('button', { name: 'Back to the form' }).click();
    await expect(
      page.locator('#people').getByLabel('Their email address'),
    ).toHaveValue('bola@example.com');

    await page.goto(planUrl(businessId));
    await expect(page.getByTestId('plan-word')).toHaveText('Free.');
    const main = page.locator('.dpbz');
    await expect(main).toContainText(
      'It has used all 3 staff spots on Free, including invitations.',
    );
    await expect(main).not.toContainText('₦');
    await expect(
      main.getByRole('button', { name: /Get|Renew|Pay/ }),
    ).toHaveCount(0);
    await partAccessible(page, '.dpbz');
    await shoot(page, '10-manager');
  } finally {
    await setSwitches(false);
    await ownerPage.context().close();
  }
});

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const usageOf = (
  plan: 'free' | 'pro',
  staff: number,
  places: number,
): BusinessPro['usage'] => ({
  plan,
  staff: { used: staff, limit: plan === 'pro' ? 25 : 3 },
  locations: { used: places, limit: plan === 'pro' ? 25 : 1 },
});
const FREE: BusinessPro = {
  plan: 'free',
  usage: usageOf('free', 3, 1),
  current: null,
  next: null,
  openPurchase: null,
  paymentUnderReview: false,
  price: {
    amountMinor: '640000',
    oldAmountMinor: '1100000',
    currency: 'NGN',
    interval: 'month',
  } as BusinessPro['price'],
  methods: ['card'],
  balanceMinor: null,
  billingOn: true,
  canBuy: true,
  autoRenew: {
    available: { card: false, balance: false },
    on: false,
    refused: false,
    source: null,
  },
  lapsedAt: null,
  ownerName: null,
};
const month = (from: number): BusinessPro['current'] => ({
  startsAt: at(from),
  endsAt: at(from + 30),
  graceEndsAt: at(from + 33),
  paidBy: 'card',
});
const ON: BusinessPro = {
  ...FREE,
  plan: 'pro',
  usage: usageOf('pro', 12, 4),
  current: month(-6),
};
const PURCHASE = {
  purchaseId: '6f4be1fb-0000-4000-8000-000000000001',
  status: 'PENDING',
  amountMinor: '640000',
  startsAutoRenew: false,
} as unknown as NonNullable<BusinessPro['openPurchase']>;

/** The plan's read answered here; `null` fails it, `'wait'` never answers. */
async function answerPlan(
  page: Page,
  businessId: string,
  pro: BusinessPro | null | 'wait',
) {
  const path = `**/v1/me/businesses/${businessId}/pro`;
  await page.unroute(path);
  await page.route(path, (route) =>
    pro === 'wait'
      ? undefined
      : route.fulfill(
          pro
            ? { json: { data: pro } }
            : { status: 500, json: { error: { code: 'INTERNAL' } } },
        ),
  );
}

/** What a visitor sees at the page's end: the footer meets the bottom of the screen, never above it. */
const footerGap = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector('.dps-view')!.getBoundingClientRect();
    const frame = document.querySelector('.dps')!;
    const pad = parseFloat(getComputedStyle(frame).paddingBottom);
    return Math.round(
      window.innerHeight - pad - (view.bottom + window.scrollY),
    );
  });

const STATES: {
  id: string;
  pro: BusinessPro | null | 'wait';
  says: string[];
  never?: string[];
}[] = [
  {
    id: '1-free',
    pro: FREE,
    says: [
      'Room for your whole team.',
      '₦6,400',
      '₦11,000',
      'Get Business Pro',
      '25 staff',
      '25 places',
    ],
  },
  {
    id: '3-pending',
    pro: { ...FREE, openPurchase: PURCHASE },
    says: ['We’re confirming your payment'],
    never: ['Get Business Pro', 'On.'],
  },
  {
    id: '5-on',
    pro: ON,
    says: ['Example Café is on Pro.', 'On.', 'It doesn’t renew by itself.'],
  },
  {
    id: '6-auto',
    pro: {
      ...ON,
      autoRenew: {
        available: { card: true, balance: false },
        on: true,
        refused: false,
        source: 'saved_card',
      },
    },
    says: [
      'Renews on',
      'for ₦6,400, from the saved card.',
      'Turn off auto-renew',
    ],
  },
  {
    id: '6-refused',
    pro: {
      ...ON,
      current: month(-29.5),
      autoRenew: {
        available: { card: true, balance: false },
        on: true,
        refused: true,
        source: 'saved_card',
      },
    },
    says: ['On.', 'The saved card was refused', 'Pay for next month'],
    never: ['Renews on', 'renews from the saved card'],
  },
  {
    id: '4-review',
    pro: {
      ...ON,
      current: month(-29.5),
      paymentUnderReview: true,
      autoRenew: {
        available: { card: true, balance: false },
        on: true,
        refused: true,
        source: 'saved_card',
      },
    },
    says: ['We’re checking a payment', 'The saved card was refused'],
    never: ['Pay for next month', 'Pay for next month yourself'],
  },
  {
    id: '3-pending-renews',
    pro: {
      ...FREE,
      openPurchase: {
        ...PURCHASE,
        startsAutoRenew: true,
        checkoutUrl: 'https://pay.example/x',
      },
    },
    says: [
      'Continue to payment',
      'It renews every month from the card you pay with, at the current price (₦6,400 today). You can turn it off any time.',
    ],
  },
  {
    id: '7-grace',
    pro: { ...ON, current: month(-30.01) },
    says: [
      'Your month has ended.',
      '3 more days',
      'Renew Business Pro',
      'Pay by',
    ],
  },
  {
    id: '8-ended',
    pro: { ...FREE, usage: usageOf('free', 12, 4), lapsedAt: at(-1) },
    says: ['Business Pro has ended.', 'Your staff and 4 places', 'Unlocks'],
  },
  {
    id: '9-closed',
    pro: { ...FREE, billingOn: false },
    says: ['₦6,400', 'Ask for Business Pro', 'Buying opens soon'],
    never: ['Get Business Pro', 'team can help'],
  },
  {
    id: '11-loading',
    pro: 'wait',
    says: ['Loading your plan'],
    never: ['₦', 'On.'],
  },
  {
    id: '12-error',
    pro: null,
    says: ['We couldn’t load your plan.', 'Try again'],
    never: ['₦', 'On.'],
  },
];

async function shoot(page: Page, name: string) {
  if (!SHOTS) return;
  for (const [size, viewport] of [
    ['phone', PHONE],
    ['desktop', WIDE],
  ] as const) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/${name}-${size}.png` });
  }
  await page.setViewportSize(PHONE);
}

test('every state of the plan: its words from the API, no sideways scroll, the footer at the bottom', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  for (const { id, pro, says, never = [] } of STATES) {
    await test.step(id, async () => {
      await answerPlan(page, businessId, pro);
      await page.goto('about:blank');
      await page.goto(planUrl(businessId));
      const plan = page.locator('.dpbz');
      for (const words of says) await expect(plan).toContainText(words);
      // Visible words only: the closed checkout sheet is in the page.
      for (const words of never)
        await expect(
          plan.getByText(words).filter({ visible: true }),
          `${id}: ${words}`,
        ).toHaveCount(0);
      await expect(plan).not.toContainText(PROVIDER);
      expect(await fits(page), `${id} fits 390px`).toBe(true);
      expect(await footerGap(page), `${id} footer`).toBeLessThanOrEqual(1);
      await page.setViewportSize(WIDE);
      expect(await footerGap(page), `${id} footer, wide`).toBeLessThanOrEqual(
        1,
      );
      await page.setViewportSize(PHONE);
      await partAccessible(page, '.dpbz');
      await shoot(page, id);
    });
  }
});

/** Escape steps back over the sheet's history entry; a reload before that lands would be aborted. */
async function escapeSheet(page: Page) {
  await page.evaluate(() => {
    window.addEventListener(
      'popstate',
      () => (document.documentElement.dataset.stepped = 'yes'),
      { once: true },
    );
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('html[data-stepped="yes"]')).toBeAttached();
  await page.evaluate(() => delete document.documentElement.dataset.stepped);
}

test('the checkout sheet offers to renew only when the API does, and never ticked; offline it can’t pay', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, FREE);
  await page.goto(planUrl(businessId));
  const get = page.getByRole('button', { name: 'Get Business Pro' });
  const sheet = page.getByRole('dialog', { name: 'Get Business Pro' });
  await get.click();
  await expect(sheet).toContainText('₦6,400');
  await expect(sheet).toContainText('Up to 25 of each');
  await expect(sheet.getByRole('checkbox')).toHaveCount(0);
  await shoot(page, '2-sheet');
  await escapeSheet(page);

  await answerPlan(page, businessId, {
    ...FREE,
    autoRenew: { ...FREE.autoRenew, available: { card: true, balance: false } },
  });
  await page.reload();
  await get.click();
  await expect(sheet.getByLabel(/Renew every month/)).not.toBeChecked();
  await expect(sheet).toContainText('Pays ₦6,400 from this card a day before');
  await partAccessible(page, '.dpbz');
  await shoot(page, '2-sheet-renew');
  // Back closes it, and it opens again as new.
  await sheet.getByLabel(/Renew every month/).check();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await get.click();
  await expect(sheet.getByLabel(/Renew every month/)).not.toBeChecked();

  // Another owner opened a payment that renews, since this page was read: it isn't joined unasked.
  await page.route(`**/businesses/${businessId}/pro/purchases`, (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'PRO_PURCHASE_OPEN' } },
    }),
  );
  await answerPlan(page, businessId, {
    ...FREE,
    autoRenew: { ...FREE.autoRenew, available: { card: true, balance: false } },
    openPurchase: {
      ...PURCHASE,
      startsAutoRenew: true,
      checkoutUrl: `${WEB_ORIGIN}/mock-checkout/mock_pro_theirs`,
    },
  });
  await sheet.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(sheet.getByRole('alert')).toContainText(
    'A payment is already open.',
  );
  await expect(page).toHaveURL(/#plan$/);
  await escapeSheet(page);
  await expect(page.getByTestId('plan-pending')).toContainText(
    'Paying by card also turns on auto-renew.',
  );
  await answerPlan(page, businessId, FREE);
  await page.reload();
  await expect(get).toBeEnabled();
  await expect(sheet).toBeHidden();

  await context.setOffline(true);
  await expect(page.getByTestId('plan-offline')).toContainText(
    'Paying needs a connection.',
  );
  await expect(get).toBeDisabled();
  await partAccessible(page, '.dpbz');
  await shoot(page, '13-offline');
  await context.setOffline(false);
});

test('a payment that failed says so, and the plan has not changed', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, { ...FREE, openPurchase: PURCHASE });
  await page.route(
    `**/businesses/${businessId}/pro/purchases/*`,
    async (route) => {
      await answerPlan(page, businessId, FREE);
      await route.fulfill({
        json: { data: { ...PURCHASE, status: 'FAILED' } },
      });
    },
  );
  await page.goto(planUrl(businessId));
  await expect(page.getByTestId('plan-failed')).toContainText(
    'The payment didn’t go through',
  );
  await expect(
    page.getByRole('button', { name: 'Get Business Pro' }),
  ).toBeVisible();
  await expect(page.getByTestId('plan-word')).toHaveCount(0);
  await partAccessible(page, '.dpbz');
  await shoot(page, '4-failed');
});

test('a paid month whose plan can’t be read at first: asked again, never stuck on "confirming"', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, { ...FREE, openPurchase: PURCHASE });
  let reads = 0;
  await page.route(
    `**/businesses/${businessId}/pro/purchases/*`,
    async (route) => {
      reads += 1;
      // The plan fails once the payment is in, then answers.
      await answerPlan(page, businessId, reads === 1 ? null : ON);
      await route.fulfill({ json: { data: { ...PURCHASE, status: 'PAID' } } });
    },
  );
  await page.goto(planUrl(businessId));
  await expect(page.getByTestId('plan-word')).toHaveText('On.', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('plan-pending')).toHaveCount(0);
});

test('a refused payment says why, and the sheet stays to try again', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, {
    ...FREE,
    autoRenew: { ...FREE.autoRenew, available: { card: true, balance: false } },
  });
  let code = '';
  await page.route(`**/businesses/${businessId}/pro/purchases`, (route) =>
    route.fulfill({ status: 409, json: { error: { code } } }),
  );
  await page.goto(planUrl(businessId));
  await page.getByRole('button', { name: 'Get Business Pro' }).click();
  const sheet = page.getByRole('dialog', { name: 'Get Business Pro' });
  const pay = sheet.getByRole('button', { name: 'Continue to payment' });
  for (const [answer, says] of [
    [
      'BUSINESS_NOT_VERIFIED',
      'Only a business TipMe has verified can buy this',
    ],
    ['PRO_PURCHASE_OPEN', 'A payment is already open.'],
    ['PRO_PAYMENT_IN_REVIEW', 'We’re still checking your last payment'],
  ] as const) {
    code = answer;
    await pay.click();
    await expect(sheet.getByRole('alert')).toContainText(says);
    await expect(pay).toBeEnabled();
  }
  await sheet.getByLabel(/Renew every month/).check();
  code = 'VALIDATION_FAILED';
  await pay.click();
  await expect(sheet.getByRole('alert')).toContainText(
    'Untick it and pay as usual.',
  );
  // Another owner's one-month payment is open: joining it would renew nothing, so it isn't joined.
  await answerPlan(page, businessId, {
    ...FREE,
    autoRenew: { ...FREE.autoRenew, available: { card: true, balance: false } },
    openPurchase: {
      ...PURCHASE,
      checkoutUrl: `${WEB_ORIGIN}/mock-checkout/mock_pro_theirs`,
    },
  });
  code = 'PRO_PURCHASE_OPEN';
  await pay.click();
  await expect(sheet.getByRole('alert')).toContainText(
    'A payment is already open.',
  );
  await expect(page).toHaveURL(/#plan$/);
});

/** The business as a copy with Business Pro on answers it, over the real one. */
async function answerBusiness(
  page: Page,
  businessId: string,
  patch: Partial<BusinessDetail>,
) {
  const path = `**/v1/me/businesses/${businessId}`;
  await page.unroute(path);
  await page.route(path, async (route) => {
    const response = await route.fetch();
    const { data } = await response.json();
    await route.fulfill({ response, json: { data: { ...data, ...patch } } });
  });
}

test('on the business home: a full plan in place of the location form, and the notice after it ended', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, FREE);
  await answerBusiness(page, businessId, {
    plan: 'free',
    usage: usageOf('free', 3, 1),
  });
  await page.goto(`/dashboard/business?business=${businessId}`);
  await page.getByRole('button', { name: 'Add location' }).click();
  const place = page.getByTestId('business-limit-place');
  await expect(place).toContainText('Free includes one place');
  await expect(place).toContainText('Lekki keeps taking tips as it does now.');
  await partAccessible(page, '.business-limit');
  await shoot(page, 'BP2-2-place');
  await place.getByRole('button', { name: 'Not now' }).click();
  await expect(
    page.getByRole('button', { name: 'Add location' }),
  ).toBeFocused();
  // A place was closed elsewhere: the form takes the notice's place by itself, with the keyboard.
  await answerPlan(page, businessId, { ...FREE, usage: usageOf('free', 3, 0) });
  await page.getByRole('button', { name: 'Add location' }).click();
  await expect(page.getByLabel('Location name')).toBeFocused();
  await expect(place).toHaveCount(0);
  await answerPlan(page, businessId, FREE);
  await page.reload();
  const card = page.getByRole('region', { name: 'Plan', exact: true });
  await expect(card).toContainText(
    'Example Café is on Free: 3 of 3 staff spots used, invitations included',
  );

  await page.route(`**/businesses/${businessId}/invitations`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 409,
          json: { error: { code: 'BUSINESS_STAFF_LIMIT' } },
        })
      : route.fallback(),
  );
  await invite(page, 'bola@example.com');
  await expect(page.getByTestId('business-limit-staff')).toContainText(
    'for ₦6,400 a month',
  );
  await partAccessible(page, '.business-limit');
  await expect(page.getByTestId('business-limit-staff')).toContainText(
    'You can send the invitation after you upgrade.',
  );
  await shoot(page, 'BP2-1-staff');

  // Buying closed: there is no upgrade to wait for.
  await page.getByRole('button', { name: 'Not now' }).click();
  await answerPlan(page, businessId, { ...FREE, billingOn: false });
  await invite(page, 'bola@example.com');
  await expect(page.getByTestId('business-limit-staff')).toContainText(
    'You can send the invitation once there’s room.',
  );
  await shoot(page, 'BP2-1-staff-closed');

  // Someone left meanwhile: the form comes back by itself, with what was typed.
  await answerPlan(page, businessId, {
    ...FREE,
    usage: usageOf('free', 2, 1),
  });
  await page.getByRole('button', { name: 'Not now' }).click();
  await invite(page, 'bola@example.com');
  await expect(page.getByTestId('business-limit-staff')).toHaveCount(0);
  await expect(
    page.locator('#people').getByLabel('Their email address'),
  ).toHaveValue('bola@example.com');

  // At 25 on Business Pro: the same way back, and an owner (who takes no staff spot) can be invited.
  await answerPlan(page, businessId, { ...ON, usage: usageOf('pro', 25, 4) });
  await answerBusiness(page, businessId, {
    plan: 'pro',
    usage: usageOf('pro', 25, 4),
  });
  await page.reload();
  await invite(page, 'bola@example.com');
  const most = page.getByTestId('business-limit-staff');
  await expect(most).toContainText('All 25 staff spots are used');
  await expect(most).toContainText(
    'You can send the invitation once there’s room.',
  );
  await partAccessible(page, '.business-limit');
  await shoot(page, 'BP2-4-most');
  await most.getByRole('button', { name: 'Back to the form' }).click();
  await page.locator('#people').getByLabel('Owner', { exact: true }).check();
  await expect(
    page.locator('#people').getByRole('button', { name: 'Email me a code' }),
  ).toBeEnabled();

  await answerPlan(page, businessId, {
    ...FREE,
    usage: usageOf('free', 12, 4),
    lapsedAt: at(-1),
  });
  await answerBusiness(page, businessId, {
    plan: 'free',
    usage: usageOf('free', 12, 4),
    proLapsedAt: at(-1),
  });
  await page.reload();
  const lapsed = page.getByTestId('business-lapsed');
  await expect(lapsed).toContainText('Business Pro ended on');
  await expect(lapsed).toContainText(
    'Your staff and 4 places keep working and taking tips.',
  );
  await partAccessible(page, '.dpbz-slip');
  await shoot(page, 'BP2-5-lapsed');
  await lapsed.getByRole('link', { name: 'Renew · ₦6,400' }).click();
  await expect(page).toHaveURL(/#plan$/);
  await page.goBack();
  await expect(lapsed).toBeVisible();

  // The bell's own notice opens the plan from the very page it is part of.
  await page.route('**/v1/me/notifications*', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: '6f4be1fb-0000-4000-8000-000000000002',
            kind: 'business_pro_ended',
            tipId: null,
            momentId: null,
            reportId: null,
            invitationId: null,
            givingOrganisationId: null,
            businessId,
            title: 'Business Pro has ended',
            body: 'Example Café is on Free now.',
            read: true,
            createdAt: at(-1),
          },
        ],
      },
    }),
  );
  await page.getByRole('button', { name: /notifications/i }).click();
  await page
    .getByRole('dialog', { name: 'Notifications' })
    .getByRole('link', { name: /Business Pro has ended/ })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Business Pro has ended.' }),
  ).toBeVisible();
});

/** The dashboard's own menu, where Business and the account are. */
const openMenu = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: /^e2e_/ }).first().click();

test('the address is the business chosen: the picker, a reload, Back, the menu, and one that isn’t theirs', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(WIDE);
  const a = await owner(page, testInfo);
  const b = await seedBusiness({ owner: a.userId, name: 'Second Café' });
  await answerPlan(page, a.businessId, FREE);
  await answerPlan(page, b.businessId, {
    ...FREE,
    usage: usageOf('free', 2, 1),
  });
  for (const id of [a.businessId, b.businessId])
    await answerBusiness(page, id, {
      plan: 'free',
      usage: usageOf('free', 2, 1),
    });
  const heading = page.getByRole('heading', { level: 1 });
  const planOf = async (name: string) => {
    await expect(heading).toHaveText('Room for your whole team.');
    await expect(page.locator('.dpbz-back')).toContainText(name);
  };

  await page.goto(`/dashboard/business?business=${a.businessId}`);
  await page.getByLabel('Business', { exact: true }).selectOption(b.businessId);
  await expect(page).toHaveURL(new RegExp(`business=${b.businessId}$`));
  await page.getByRole('link', { name: 'See Business Pro' }).click();
  await planOf('Second Café');
  await page.reload();
  await planOf('Second Café');

  // "Skip to content" stays on the plan.
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  await planOf('Second Café');
  await page.goBack();
  await planOf('Second Café');
  await page.goBack();
  await expect(page.locator('.dpbz')).toHaveCount(0);

  // The menu's Business leaves the plan, however it was opened.
  const menu = async () => {
    await openMenu(page);
    await page.locator('a[href="/dashboard/business"]:visible').click();
  };
  await gotoSettled(page, '/dashboard/business');
  await page.getByRole('link', { name: 'See Business Pro' }).click();
  await expect(page.locator('.dpbz')).toHaveCount(1);
  await menu();
  await expect(page.locator('.dpbz')).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/business$/);
  await page.goto(planUrl(b.businessId));
  await planOf('Second Café');
  await menu();
  await expect(page.locator('.dpbz')).toHaveCount(0);

  // A business that isn't theirs: never another one's plan.
  await page.goto(planUrl('6f4be1fb-0000-4000-8000-00000000000a'));
  await expect(heading).toHaveText('We can’t find this business.');
  await expect(page.getByText('Get Business Pro')).toHaveCount(0);
  await partAccessible(page, '.dpbz');
  await shoot(page, '14-missing');
  await page.setViewportSize(WIDE);
  await page.getByRole('link', { name: 'See your businesses' }).click();
  await expect(page.locator('.dpbz')).toHaveCount(0);
});

test('an invitation kept in the tab is cleared on sign-out', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(WIDE);
  const { businessId } = await owner(page, testInfo);
  await answerPlan(page, businessId, FREE);
  await answerBusiness(page, businessId, {
    plan: 'free',
    usage: usageOf('free', 3, 1),
  });
  await page.route(`**/businesses/${businessId}/invitations`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 409,
          json: { error: { code: 'BUSINESS_STAFF_LIMIT' } },
        })
      : route.fallback(),
  );
  await page.goto(`/dashboard/business?business=${businessId}`);
  await invite(page, 'bola@example.com');
  await expect(page.getByTestId('business-limit-staff')).toContainText(
    'We’ve kept bola@example.com.',
  );
  const kept = () =>
    page.evaluate(() => JSON.stringify(Object.entries(sessionStorage)));
  expect(await kept()).toContain('bola@example.com');
  await openMenu(page);
  await signOutOfDashboard(page);
  await page.waitForURL(/\/sign-in/);
  expect(await kept()).not.toContain('bola@example.com');
});

for (const look of ['today’s', 'the new'] as const)
  test(`a business added since Business was opened opens itself on ${look} dashboard, never the first one`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(WIDE);
    if (look === 'the new') await posterOn(page);
    const who = await signUpRecipient(page, testInfo);
    const { userId } = await accountOf(who.email);
    const first = await seedBusiness({ owner: userId, name: 'First Café' });
    await page.goto('/dashboard/business');
    const heading = page
      .getByRole('heading', { level: 1 })
      .filter({ visible: true });
    const showsAddress = (businessId: string) =>
      expect(page).toHaveURL(new RegExp(`business=${businessId}(#plan)?$`));
    const home = page.locator('main').filter({ visible: true });
    await expect(home).toContainText('First Café');
    // The app's own links, so this page's old list is still there.
    const follow = (href: string) =>
      page.evaluate(
        (to) =>
          (
            window as unknown as {
              next: { router: { push: (href: string) => void } };
            }
          ).next.router.push(to),
        href,
      );

    // From another page of the dashboard, with a list that comes late.
    await follow('/dashboard/settings');
    await expect(page).toHaveURL(/\/dashboard\/settings/);
    const second = await seedBusiness({ owner: userId, name: 'Second Café' });
    await page.route('**/v1/me/business-roles', async (route) => {
      const response = await route.fetch();
      await new Promise((done) => setTimeout(done, 700));
      await route.fulfill({ response });
    });
    const addresses: string[] = [];
    page.on('framenavigated', (frame) => addresses.push(frame.url()));
    await follow(`/dashboard/business?business=${second.businessId}`);
    await expect(heading).toBeVisible();
    await expect(home).toContainText('Second Café');
    await showsAddress(second.businessId);
    expect(addresses.join(' ')).not.toContain(first.businessId);

    // On the page itself, straight to its plan: never "can't find" while the list is read.
    const third = await seedBusiness({ owner: userId, name: 'Third Café' });
    await page.evaluate(() => {
      const seen = window as unknown as { missing?: boolean };
      new MutationObserver(() => {
        if (document.body.innerText.includes('We can’t find this business'))
          seen.missing = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await follow(`/dashboard/business?business=${third.businessId}#plan`);
    await expect(home).toContainText('Third Café');
    await showsAddress(third.businessId);
    expect(
      await page.evaluate(
        () => (window as unknown as { missing?: boolean }).missing ?? false,
      ),
    ).toBe(false);

    // One that really isn't theirs still falls back to the first, once the list says so.
    await follow(
      '/dashboard/business?business=6f4be1fb-0000-4000-8000-00000000000a',
    );
    await showsAddress(first.businessId);
    await expect(home).toContainText('First Café');
    // A late read may still be on its way.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

test('today’s dashboard shows the plan where the bell, the mails and the checkout lead', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const { businessId } = await seedBusiness({
    owner: userId,
    name: 'Example Café',
    locations: [{ slug: 'lekki', name: 'Lekki' }],
  });
  await answerPlan(page, businessId, FREE);
  await answerBusiness(page, businessId, {
    plan: 'free',
    usage: usageOf('free', 3, 1),
  });
  await page.goto(planUrl(businessId));
  const plan = page.getByRole('region', { name: 'Plan', exact: true });
  await expect(plan).toBeInViewport();
  await expect(plan).toContainText('Business Pro is ₦6,400 a month.');
  await expect(
    plan.getByRole('button', { name: /Get Business Pro/ }),
  ).toBeEnabled();
  expect(await fits(page)).toBe(true);
  await partAccessible(page, '#plan');
  await shoot(page, 'today-1-free');

  // Buying closed: that is all it says, and the counts over Free's limits say everyone stays.
  await answerPlan(page, businessId, {
    ...FREE,
    billingOn: false,
    usage: usageOf('free', 3, 4),
  });
  await page.reload();
  await expect(plan.getByTestId('plan-closed')).toHaveText('Buying opens soon');
  await expect(plan).toContainText('All 4 keep working.');
  await partAccessible(page, '#plan');
  await shoot(page, 'today-3-closed');

  await answerPlan(page, businessId, {
    ...ON,
    autoRenew: {
      ...FREE.autoRenew,
      on: true,
      refused: true,
      source: 'saved_card',
    },
  });
  await page.reload();
  await expect(plan).toContainText('Example Café is on Pro.');
  await expect(plan).toContainText('The saved card was refused');
  await expect(
    plan.getByRole('button', { name: /Pay for next month/ }),
  ).toBeEnabled();
  await partAccessible(page, '#plan');
  await shoot(page, 'today-2-refused');

  await page.goto(planUrl('6f4be1fb-0000-4000-8000-00000000000a'));
  await expect(page.getByText('We can’t find this business.')).toBeVisible();
  await expect(plan).toHaveCount(0);
});

test('@alone paid in the days to pay: on until the new date, thanked with it, and nothing left to renew', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { businessId } = await owner(page, testInfo);
  await setSwitches(true);
  try {
    await switchesFelt(page, businessId);
    const payOnce = async () => {
      await page.getByRole('button', { name: 'Continue to payment' }).click();
      await page.waitForURL(/\/mock-checkout\/mock_pro_/);
      const reference = new URL(page.url()).pathname.split('/').pop()!;
      const paid = await page.request.post(
        `${API_ORIGIN}/v1/mock-provider/checkout/${reference}`,
        { data: { outcome: 'succeed', method: 'card' } },
      );
      expect(paid.ok()).toBe(true);
      await page.goto(planUrl(businessId));
      await expect(page.getByTestId('plan-word')).toHaveText('On.', {
        timeout: 30_000,
      });
    };
    await page.goto(planUrl(businessId));
    await page.getByRole('button', { name: 'Get Business Pro' }).click();
    await payOnce();

    // The month ended an hour ago: the days to pay.
    await sql(
      `UPDATE pro_periods SET starts_at = starts_at - (ends_at - now()) - interval '1 hour',
              ends_at = now() - interval '1 hour',
              grace_ends_at = grace_ends_at - (ends_at - now()) - interval '1 hour'
        WHERE business_id = $1`,
      [businessId],
    );
    await page.goto(planUrl(businessId));
    await page.reload();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Your month has ended.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Renew Business Pro' }).click();
    await payOnce();

    const [paid] = await sql<{ until: string }>(
      `SELECT to_char(max(ends_at) AT TIME ZONE 'Africa/Lagos', 'FMDD FMMonth YYYY') AS until
         FROM pro_periods WHERE business_id = $1`,
      [businessId],
    );
    await expect(page.getByTestId('plan-sentence')).toContainText(
      `Paid until ${paid!.until}`,
    );
    await expect(
      page.getByText(`is on Business Pro until ${paid!.until}`),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Renew/ })).toHaveCount(0);
    await expect(page.getByText('Your month has ended.')).toHaveCount(0);
  } finally {
    await setSwitches(false);
  }
});
