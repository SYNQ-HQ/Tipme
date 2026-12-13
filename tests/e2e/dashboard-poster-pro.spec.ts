import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Pro behind the dashboard_poster switch (SCREENS §14): /dashboard/pro picks it on the
// server while the switch is on, and goes to /pro (today's Pro page) otherwise. The price and the
// plan are answered here in the server's shapes, so no real price or payment is involved; the
// purchase request is never answered with a checkout. Behaviour only: how it looks is checked by
// eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane. The file runs in order
// in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

const PROVIDER = /bachs|paystack|flutterwave|stripe/i;

/** The public price read: a mock amount, so no test depends on what staff set. */
async function answerPrice(
  page: Page,
  answer: { billingOn: boolean; oldAmountMinor?: string } | 'none' | 'error',
) {
  await page.route('**/v1/pro/price', (route) => {
    if (answer === 'none')
      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'PRO_PRICE_NOT_SET' } }),
      });
    if (answer === 'error') return route.fulfill({ status: 500, body: '{}' });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          amountMinor: '470000',
          // Present only when staff set an old price, as the server answers.
          ...(answer.oldAmountMinor
            ? { oldAmountMinor: answer.oldAmountMinor }
            : {}),
          currency: 'NGN',
          interval: 'month',
          billingOn: answer.billingOn,
        },
      }),
    });
  });
}

/** What GET /v1/me/pro says Pro kept, or would have kept, in the last 12 weeks. */
const savings = (amountMinor: string) => ({
  savings: {
    amountMinor,
    currency: 'NGN',
    from: '2026-09-21',
    to: '2026-12-13',
    counted: 7,
    leftOut: 0,
  },
});

/** This page's own plan, as GET /v1/me/pro answers it. */
async function answerPlan(
  page: Page,
  plan: 'free' | 'pro',
  extra: Record<string, unknown> = {},
) {
  await page.route('**/v1/me/pro', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          plan,
          source: plan === 'pro' ? 'paid' : null,
          current: null,
          next: null,
          openPurchase: null,
          price: { amountMinor: '470000', currency: 'NGN', interval: 'month' },
          methods: ['card'],
          billingOn: true,
          autoRenew: { available: false, on: false },
          savings: null,
          ...extra,
        },
      }),
    }),
  );
}

async function openPro(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  // Before sign-up, so the live stream never opens against the real server.
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await signUpRecipient(page, testInfo);
}

test("@alone with the switch off, /dashboard/pro goes to today's Pro page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/pro');
  await expect(page).toHaveURL(/\/pro$/);
  await expect(
    page
      .locator('main')
      .getByRole('heading', { level: 1, name: 'Grow your appreciation.' }),
  ).toBeVisible();
  await expect(page.locator('.dppro')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's pages again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone free: purple scene, white text, the price from the server and the stamps', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'free');
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    const root = page.locator('.dppro');
    await expect(root).toBeVisible();
    // Home's purple with white text, never white on white.
    await expect(root).toHaveCSS('background-color', 'rgb(122, 50, 249)');
    await expect(root).toHaveCSS('color', 'rgb(255, 255, 255)');
    const heading = root.getByRole('heading', {
      level: 1,
      name: 'Keep more of every tip.',
    });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((el) => getComputedStyle(el).color)).not.toBe(
      await root.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    await expect(root.getByTestId('pro-price')).toContainText('₦4,700');
    await expect(root.getByTestId('pro-price')).toContainText('a month');
    await expect(
      root
        .getByRole('list', { name: 'What Pro unlocks' })
        .getByRole('listitem'),
    ).toHaveCount(6);
    // No saving from the server: no saving line, no struck price, no price-drop tag.
    await expect(root.getByTestId('pro-savings')).toHaveCount(0);
    await expect(root).not.toContainText(/have kept/i);
    await expect(root.getByTestId('pro-old-price')).toHaveCount(0);
    await expect(root.getByTestId('pro-price-drop')).toHaveCount(0);
    await expect(root).not.toContainText(PROVIDER);
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav).toBeVisible();
  });

  test('@alone free: the server’s saving in bold, the old price struck through and "Price drop"', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true, oldAmountMinor: '500000' });
    await answerPlan(page, 'free', savings('469100'));
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const root = page.locator('.dppro');
    const line = root.getByTestId('pro-savings');
    await expect(line).toHaveText(
      'On Pro you’d have kept ₦4,691 more in the last 12 weeks.',
    );
    const amount = line.locator('em');
    await expect(amount).toHaveText('₦4,691 more');
    await expect(amount).toHaveCSS('font-weight', '700');
    // The old price: a real <del> after the price, read as "was ₦5,000".
    const old = root.getByTestId('pro-price').getByTestId('pro-old-price');
    await expect(old).toHaveText('was ₦5,000');
    expect(await old.evaluate((el) => el.tagName)).toBe('DEL');
    await expect(root.getByTestId('pro-price')).toContainText('₦4,700');
    await expect(root.getByTestId('pro-price-drop')).toHaveText('Price drop');
    // Never white on white: the tag's text differs from its own background.
    const tag = root.getByTestId('pro-price-drop');
    expect(await tag.evaluate((el) => getComputedStyle(el).color)).not.toBe(
      await tag.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    await expect(root).not.toContainText(PROVIDER);
  });

  test('@alone pro: "Pro has kept" the server’s saving; no old price, no tag', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'pro', savings('1618500'));
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const root = page.locator('.dppro');
    await expect(
      root.getByRole('heading', { level: 1, name: 'You’re Pro.' }),
    ).toBeVisible();
    await expect(root.getByTestId('pro-savings')).toHaveText(
      'Pro has kept ₦16,185 more for you in the last 12 weeks.',
    );
    await expect(root.getByTestId('pro-savings').locator('em')).toHaveText(
      '₦16,185 more',
    );
    await expect(root.getByTestId('pro-old-price')).toHaveCount(0);
    await expect(root.getByTestId('pro-price-drop')).toHaveCount(0);
  });

  test('@alone a zero saving, or an old price not above the price, shows nothing', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true, oldAmountMinor: '470000' });
    await answerPlan(page, 'free', savings('0'));
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const root = page.locator('.dppro');
    await expect(root.getByTestId('pro-price')).toContainText('₦4,700');
    await expect(root.getByTestId('pro-savings')).toHaveCount(0);
    await expect(root.getByTestId('pro-old-price')).toHaveCount(0);
    await expect(root.getByTestId('pro-price-drop')).toHaveCount(0);
  });

  test('@alone checkout: Go Pro opens the sheet, Escape closes it and focus returns', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'free');
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const go = page.getByRole('button', { name: 'Go Pro' });
    await go.click();
    const sheet = page.getByRole('dialog', { name: 'Get Pro' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('₦4,700');
    await expect(
      sheet.getByRole('button', { name: 'Continue to payment' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(go).toBeFocused();
    // Back closes it too.
    await go.click();
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(sheet).toBeHidden();
  });

  test('@alone payment refused: the price changed is said in the sheet, nothing is taken', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'free');
    const posts: unknown[] = [];
    await page.route('**/v1/me/pro/purchases', async (route) => {
      if (route.request().method() === 'POST')
        posts.push(route.request().postDataJSON());
      // Slow enough that the second click of the double click lands while the first is in flight.
      await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'PRO_PRICE_CHANGED' } }),
      });
    });
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    await page.getByRole('button', { name: 'Go Pro' }).click();
    const sheet = page.getByRole('dialog', { name: 'Get Pro' });
    await sheet.getByRole('button', { name: 'Continue to payment' }).dblclick();
    await expect(sheet.getByRole('alert')).toContainText(
      'The price of Pro has changed',
    );
    // One buy action sends one request, at the price that was shown.
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ expectedAmountMinor: '470000' });
    await expect(page).toHaveURL(/\/dashboard\/pro$/);
  });

  test('@alone price not set: "Price coming soon", no Go Pro', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, 'none');
    await answerPlan(page, 'free', { price: null, billingOn: false });
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    await expect(page.getByTestId('pro-price-soon')).toHaveText(
      'Price coming soon',
    );
    await expect(page.getByRole('button', { name: 'Go Pro' })).toHaveCount(0);
  });

  test('@alone price unreadable: a way to try again and no number', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, 'error');
    await answerPlan(page, 'free');
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const banner = page.getByTestId('pro-price-error');
    await expect(banner).toContainText('We couldn’t load the price');
    await expect(page.getByTestId('pro-price')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Go Pro' })).toHaveCount(0);
  });

  test('@alone buying not open: coming soon to buy, Ask for Pro', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: false });
    await answerPlan(page, 'free', { billingOn: false });
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    await expect(page.getByTestId('pro-soon')).toContainText(
      'Pro is coming soon to buy',
    );
    await expect(
      page.getByRole('link', { name: 'Ask for Pro' }),
    ).toHaveAttribute(
      'href',
      'mailto:support@usetipme.xyz?subject=TipMe%20Pro',
    );
    await expect(page.getByRole('button', { name: 'Go Pro' })).toHaveCount(0);
  });

  test('@alone already Pro: "You’re Pro.", the renewal date and Manage my plan', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'pro', {
      current: {
        startsAt: '2099-01-01T00:00:00.000Z',
        endsAt: '2099-02-01T00:00:00.000Z',
        graceEndsAt: '2099-02-04T00:00:00.000Z',
        paidBy: 'card',
      },
    });
    await openPro(page, testInfo);
    await page.goto('/dashboard/pro');
    const root = page.locator('.dppro');
    await expect(
      root.getByRole('heading', { level: 1, name: 'You’re Pro.' }),
    ).toBeVisible();
    await expect(root.getByTestId('pro-sentence')).toContainText('Paid until');
    await expect(root.getByTestId('pro-sentence')).toContainText(
      'Paid until 1 Feb.',
    );
    await expect(
      root.getByRole('link', { name: 'Manage my plan' }),
    ).toHaveAttribute('href', '/dashboard/settings#plan');
    await expect(root.getByRole('button', { name: 'Go Pro' })).toHaveCount(0);
  });

  test('@alone payment failed: the screen says so and keeps the plan', async ({
    page,
  }, testInfo) => {
    await answerPrice(page, { billingOn: true });
    await answerPlan(page, 'free');
    await page.route('**/v1/me/pro/purchases/*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            purchaseId: 'p-1',
            status: 'FAILED',
            amountMinor: '470000',
            currency: 'NGN',
            checkoutUrl: null,
            expiresAt: null,
            paidAt: null,
          },
        }),
      }),
    );
    await openPro(page, testInfo);
    // The id of a purchase this tab sent to the checkout, as lib/pro-buy.ts remembers it.
    await page.evaluate(() =>
      sessionStorage.setItem('tipme:pro-purchase', 'p-1'),
    );
    await page.goto('/dashboard/pro');
    await expect(page.getByTestId('pro-returned')).toContainText(
      'The payment didn’t go through',
    );
    await expect(
      page.getByRole('heading', { level: 1, name: 'Keep more of every tip.' }),
    ).toBeVisible();
  });
});
