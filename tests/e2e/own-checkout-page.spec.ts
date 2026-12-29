import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import {
  ID,
  PARTNER_PAGE,
  EMAIL,
  type World,
  tip,
  opened,
  refused,
  payment,
  account,
  visit,
  at,
  pay,
  emailField,
  box,
  fillCard,
  payByCard,
  showAccount,
  cornerOf,
} from './pay-page-fixtures';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// TipMe's own payment page as boards PY1–PY4 draw it (owner, 22 Dec 2026): every state, on the
// pretend partner's real script and frames, with the answers of our API and of the partner given
// here, so no tip is made and nothing waits on the global switch. Whole payments are in
// own-checkout-pay.spec.ts. OWN_CHECKOUT_SCREENS names a folder for the PR's photos (never a
// baseline, never in CI).
test.describe.configure({ timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const LINEN =
  // The registry's Linen, Coral (packages/contracts studio-styles.ts).
  '.tpr.tpr{--bg:#f6f1e8;--card:#fffdf8;--card2:#efe8db;--fg:#2b2520;--sub:#6a5f55;--mute:#6a5f55;--line:#e3d9c8;--acc:#c4362b;--accfg:#ffffff;--hl:#c4362b;--av:#2b2520;--avfg:#f6f1e8;--rdisp:Georgia,serif}';

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const h3 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 3, name });
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * At 320 and 390 wide and on a desktop: no sideways scroll, the logo only at the top, the footer on the
 * bottom of a short page, the partner never named, no axe violations, and a photo when
 * OWN_CHECKOUT_SCREENS names a folder. Ends on the phone.
 */
async function drawn(page: Page, name: string) {
  const dir = process.env.OWN_CHECKOUT_SCREENS;
  await expect(page.locator('.site-header, .site-footer')).toHaveCount(0);
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words).not.toContain(partner);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => fits(page)).toBe(true);
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    const grounded = await page.evaluate(() => {
      const foot = document.querySelector('.tpr-foot');
      const doc = document.documentElement;
      if (!foot?.getClientRects().length) return true;
      if (doc.scrollHeight > doc.clientHeight + 1) return true;
      const { bottom } = foot.closest('.tpr-w')!.getBoundingClientRect();
      return Math.abs(bottom - doc.clientHeight) <= 1;
    });
    expect(grounded).toBe(true);
    await expectAccessible(page);
    if (!dir) continue;
    mkdirSync(dir, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    await page.screenshot({
      style: '.skip-link { visibility: hidden; }',
      path: `${dir}/${name}-${viewport.width}.png`,
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    });
  }
  await page.setViewportSize(PHONE);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE);
});

test.describe('PY1: choose how to pay', () => {
  test('a card: just opened, filled in, email missing, card details missing', async ({
    page,
  }) => {
    await visit(page);
    await at(page, 'form');
    await expect(pay(page)).toBeEnabled();
    await expect(page.getByRole('radio', { name: 'Card' })).toBeChecked();
    await drawn(page, 'py1-fresh');

    await pay(page).click();
    await expect(
      page.getByText('Enter your email, like name@example.com.'),
    ).toBeVisible();
    await expect(emailField(page)).toBeFocused();
    await expect(emailField(page)).toHaveAttribute('aria-invalid', 'true');
    await drawn(page, 'py1-nomail');

    await emailField(page).fill(EMAIL);
    // Typing answers the error: it goes, and the hint is back.
    await expect(emailField(page)).not.toHaveAttribute('aria-invalid');
    await fillCard(page);
    await drawn(page, 'py1-ready');

    await box(page, 'Card number').getByLabel('Card number').fill('');
    await pay(page).click();
    await expect(
      page.getByText(
        'Fill in your card number, expiry date and security code.',
      ),
    ).toBeVisible();
    await drawn(page, 'py1-cardmiss');
  });

  test('bank transfer, and only bank transfer', async ({ page }) => {
    await visit(page);
    await at(page, 'form');
    await emailField(page).fill(EMAIL);
    await page.getByRole('radio', { name: 'Bank transfer' }).check();
    await expect(
      page.getByRole('button', { name: 'Show account details' }),
    ).toBeEnabled();
    await expect(page.locator('iframe[title="Card number"]')).toHaveCount(0);
    await drawn(page, 'py1-bank');
    await visit(page, { view: tip({ methods: ['bank_transfer'] }) });
    await at(page, 'form');
    await expect(page.getByText('Pay by bank transfer')).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await drawn(page, 'py1-only');
  });

  test('started on another site, with the app’s fee under the total', async ({
    page,
  }) => {
    await visit(page, {
      view: tip({
        returnHost: 'shop.example.com',
        returnUrl: 'https://shop.example.com/done?checkout_id=chk_1',
        appFee: { appName: 'Shop', feeMinor: '10000' },
        totalMinor: '510000',
      }),
      read: payment({ amount: '5100.000000000000000000' }),
    });
    await at(page, 'form');
    await expect(page.getByText('Started on shop.example.com')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Back to shop.example.com' }),
    ).toHaveAttribute(
      'href',
      'https://shop.example.com/done?checkout_id=chk_1',
    );
    await expect(
      page.getByRole('button', { name: 'Pay ₦5,100' }),
    ).toBeEnabled();
    await drawn(page, 'py1-site');
  });

  test('loading: the page, then the card boxes, with Pay there but not ready', async ({
    page,
  }) => {
    await visit(page, { view: 'never' });
    await expect(
      page.getByRole('status', { name: 'Loading your payment' }),
    ).toBeVisible();
    // As wide as the card it stands in for.
    const card = page
      .getByRole('status', { name: 'Loading your payment' })
      .locator('.tpr-pay');
    await expect.poll(async () => (await card.boundingBox())?.width).toBe(358);
    await drawn(page, 'py1-loading');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await visit(page, { read: 'never' });
    await at(page, 'form');
    await expect(pay(page)).toBeDisabled();
    await expect(page.getByText('Loading the card boxes')).toBeAttached();
    await drawn(page, 'py1-boxes');
  });

  test('on a dark device the partner’s boxes are as dark as the card, with no white round them', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await visit(page);
    await at(page, 'form');
    await expect(pay(page)).toBeEnabled();
    await fillCard(page);
    await emailField(page).focus();
    for (const title of ['Card number', 'Expiry date', 'Security code']) {
      const frame = page.locator(`iframe[title="${title}"]`);
      // A frame of another scheme than its page is painted white behind, whatever it draws.
      await expect(frame).toHaveCSS('color-scheme', 'light');
      expect(await cornerOf(page, frame), title).toBe('#1e1b18');
    }
    const field = box(page, 'Card number').getByLabel('Card number');
    await expect(field).toHaveCSS('background-color', 'rgb(30, 27, 24)');
    await expect(field).toHaveCSS('color', 'rgb(243, 242, 238)');
    await drawn(page, 'py1-dark');
  });

  test('someone signed in to TipMe finds their email there, and can change it', async ({
    page,
  }) => {
    await visit(page, { email: 'ada@example.com' });
    await at(page, 'form');
    await expect(emailField(page)).toHaveValue('ada@example.com');
    await expect(page.getByText('From your TipMe account.')).toBeVisible();
    await emailField(page).fill(EMAIL);
    await expect(page.getByText('From your TipMe account.')).toHaveCount(0);
    await expect(emailField(page)).toHaveAccessibleDescription('');
    await emailField(page).fill('');
    await expect(emailField(page)).toHaveValue('');
  });

  test('in the creator’s style', async ({ page }) => {
    await visit(page, { look: { style: 'linen', css: LINEN, preload: null } });
    await at(page, 'form');
    await emailField(page).fill(EMAIL);
    await fillCard(page);
    await expect(page.locator('[data-pay]')).toHaveAttribute(
      'data-look',
      'linen',
    );
    // The partner's boxes take the style's colour.
    await expect(page.locator('iframe[title="Card number"]')).toHaveAttribute(
      'src',
      /color=%23c4362b&fill=%23fffdf8&text=%232b2520&edge=%236a5f55/i,
    );
    await drawn(page, 'py1-linen');
  });
});

test.describe('PY2: paying by card', () => {
  test('paying: the button keeps the focus and says so; longer after 20 seconds', async ({
    page,
  }) => {
    await page.clock.install();
    await visit(page);
    await payByCard(page);
    await at(page, 'working');
    const busy = page.getByRole('button', { name: 'Paying' });
    await expect(busy).toBeFocused();
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await expect(
      page.getByText(/^Paying ₦5,000\. This can take/),
    ).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^Back to/ })).toHaveCount(0);
    await drawn(page, 'py2-work');
    await page.clock.runFor(21_000);
    await expect(page.getByText(/^Still working\. Your bank/)).toBeVisible();
    await drawn(page, 'py2-long');
  });

  for (const [result, title, label] of [
    ['pin', 'Enter your card PIN', 'Card PIN'],
    ['otp', 'Enter the code from your bank', 'One-time code'],
  ] as const)
    test(`the bank asks for a ${result}`, async ({ page }) => {
      await visit(page, {
        confirm: { result },
        verify: { result: 'declined' },
      });
      await payByCard(page);
      await expect(h3(page, title)).toBeFocused();
      const bank = box(page, 'Your bank’s step');
      await expect(bank.getByLabel(label)).toBeVisible();
      await expect(page.locator('iframe[title="Card number"]')).toBeHidden();
      await drawn(page, result === 'pin' ? 'py2-pin' : 'py2-code');
      await bank.getByLabel(label).fill('1234');
      await bank.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByText('This payment was declined')).toBeVisible();
    });

  test('declined: said, the email fixed, and the same payment can be tried again', async ({
    page,
  }) => {
    await visit(page, { confirm: { result: 'declined' } });
    await payByCard(page, '4000 0000 0000 0002');
    await expect(page.getByText('This payment was declined')).toBeVisible();
    await expect(page.getByText(EMAIL)).toBeVisible();
    await expect(emailField(page)).toHaveCount(0);
    await expect(
      box(page, 'Card number').getByLabel('Card number'),
    ).toHaveValue('');
    await expect(pay(page)).toBeFocused();
    await drawn(page, 'py2-declined');
  });

  test('connection lost: never “pay again”; checked by itself once back online', async ({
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
    await expect(
      page.getByRole('button', { name: 'Check again' }),
    ).toBeVisible();
    await drawn(page, 'py2-lost');
    await context.setOffline(false);
    // Not paid: the same payment, opened again.
    await at(page, 'form');
  });

  test('accepted: “Confirming”, no Pay, and longer after 30 seconds', async ({
    page,
  }) => {
    await page.clock.install();
    await visit(page, { confirm: { result: 'succeeded' } });
    await payByCard(page);
    await expect(h1(page, 'Confirming your tip')).toBeFocused();
    await expect(pay(page)).toHaveCount(0);
    await drawn(page, 'py2-confirm');
    await page.clock.runFor(31_000);
    await expect(
      page.getByRole('link', { name: 'Go to your receipt' }),
    ).toHaveAttribute('href', `/tip/${ID}`);
    await drawn(page, 'py2-conflong');
  });

  test('paying in the creator’s style', async ({ page }) => {
    await visit(page, { look: { style: 'linen', css: LINEN, preload: null } });
    await payByCard(page);
    await at(page, 'working');
    await drawn(page, 'py2-linen');
  });
});

test.describe('PY3: paying by bank transfer', () => {
  test('the details, copied, and “I’ve sent it” with the receipt link', async ({
    page,
    context,
    browserName,
  }) => {
    if (browserName === 'chromium')
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await visit(page, {
      confirm: { result: 'transfer', instructions: account(29.6) },
    });
    await showAccount(page);
    await expect(
      h3(page, 'Send exactly ₦5,000 from your bank app'),
    ).toBeFocused();
    await expect(page.getByText('0000 000 000')).toBeVisible();
    await expect(page.getByRole('timer')).toHaveText(/^29:\d\d$/);
    await drawn(page, 'py3-show');
    await page.getByRole('button', { name: 'Copy account number' }).click();
    await expect(
      page.getByRole('button', { name: 'Copied account number' }),
    ).toBeVisible();
    if (browserName === 'chromium')
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        '0000000000',
      );
    await drawn(page, 'py3-copied');
    await page.getByRole('button', { name: 'I’ve sent it' }).click();
    await expect(h3(page, 'Waiting for your transfer')).toBeFocused();
    await drawn(page, 'py3-sent');
    await page.getByRole('button', { name: 'Copy your receipt link' }).click();
    if (browserName === 'chromium')
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        `${WEB_ORIGIN}/tip/${ID}#t=token-1`,
      );
    await page
      .getByRole('button', { name: 'Show the account details' })
      .click();
    await at(page, 'transfer');
  });

  test('getting the details', async ({ page }) => {
    await visit(page);
    await showAccount(page);
    await expect(page.getByText('Getting your account details.')).toBeVisible();
    await drawn(page, 'py3-getting');
  });

  test('almost out of time, then expired: don’t send money to it', async ({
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
    await drawn(page, 'py3-low');
    await page.clock.runFor(60_000);
    await expect(
      page.getByText('Less than 1 minute left to send it.'),
    ).toBeAttached();
    await page.clock.runFor(60_000);
    await expect(h1(page, 'These account details have expired')).toBeFocused();
    await expect(
      page.getByRole('link', { name: 'Start a new tip' }),
    ).toHaveAttribute('href', '/@ada');
    await drawn(page, 'py3-expired');
  });

  test('another way to pay asks first; a refused cancel keeps the details', async ({
    page,
  }) => {
    await visit(page, {
      read: payment({ email: EMAIL, instructions: account(18.6) }),
      cancel: { cancelled: false },
    });
    await at(page, 'transfer');
    await page.getByRole('button', { name: 'Use another way to pay' }).click();
    await expect(h3(page, 'Have you sent the money?')).toBeFocused();
    await drawn(page, 'py3-switch');
    await page
      .getByRole('button', { name: 'Keep the account details' })
      .click();
    await at(page, 'transfer');
    await page.getByRole('button', { name: 'Use another way to pay' }).click();
    await page
      .getByRole('button', { name: 'I haven’t sent it. Change' })
      .click();
    await expect(
      page.getByText('We couldn’t cancel this transfer'),
    ).toBeVisible();
    await expect(page.getByText('0000 000 000')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Use another way to pay' }),
    ).toHaveCount(0);
    await drawn(page, 'py3-refused');
  });

  test('cancelled, the card boxes come back', async ({ page }) => {
    await visit(page, {
      read: payment({ email: EMAIL, instructions: account(18.6) }),
    });
    await at(page, 'transfer');
    await page.getByRole('button', { name: 'Use another way to pay' }).click();
    await page
      .getByRole('button', { name: 'I haven’t sent it. Change' })
      .click();
    await at(page, 'form');
    await expect(page.getByRole('radio', { name: 'Card' })).toBeChecked();
    await expect(
      box(page, 'Card number').getByLabel('Card number'),
    ).toBeVisible();
    await expect(pay(page)).toBeEnabled();
  });

  test('the details in the creator’s style', async ({ page }) => {
    await visit(page, {
      look: { style: 'linen', css: LINEN, preload: null },
      read: payment({ email: EMAIL, instructions: account(29.6) }),
    });
    await at(page, 'transfer');
    await drawn(page, 'py3-linen');
  });
});

test.describe('PY4: when the page can’t be used', () => {
  test('the form doesn’t load: the partner’s own page, for the same tip', async ({
    page,
  }) => {
    await page.route('**/v1/mock-provider/browser/script.js', (route) =>
      route.abort('blockedbyclient'),
    );
    const asked: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/payment'))
        asked.push(request.postDataJSON());
    });
    await page.route('**/mock-checkout/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Partner</h1>' }),
    );
    await visit(page, { open: { ui: 'hosted', checkoutUrl: PARTNER_PAGE } });
    // What this page says while it opens is drawn below: here it is already leaving.
    await page.waitForURL(PARTNER_PAGE);
    expect(asked).toEqual([{ ui: 'hosted' }]);
  });

  for (const [name, world, title, words] of [
    [
      'hold',
      { open: refused(409, 'TIPPING_NOT_OPEN') },
      'Tips can’t be taken right now',
      'You haven’t been charged. Please try again later.',
    ],
    [
      'old',
      { open: refused(409, 'QUOTE_EXPIRED') },
      'This tip can’t be paid any more',
      'Too much time has passed since you started it. You haven’t been charged. Start a new tip from Ada’s page.',
    ],
    [
      'paid',
      { view: tip({ state: 'paid' }) },
      'You’ve already paid this tip',
      'There’s nothing more to pay. Your receipt has the details.',
    ],
    [
      'key',
      { token: false },
      'We can’t open this payment here',
      'Payment pages only open in the browser tab where the tip was started. Go back to that tab, or start a new tip.',
    ],
    [
      'net',
      { view: 'offline' },
      'We couldn’t load this payment',
      'Check your connection, then try again. Nothing was started just now.',
    ],
  ] as [string, World, string, string][])
    test(`${title}`, async ({ page }) => {
      await visit(page, world);
      await expect(h1(page, title)).toBeVisible();
      await expect(page.getByText(words)).toBeVisible();
      await drawn(page, `py4-${name}`);
    });

  test('the partner’s page, drawn while it opens', async ({ page }) => {
    await visit(page, { view: tip({ scriptUrl: null }), open: 'never' });
    await expect(h1(page, 'Taking you to our payment partner')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Taking you there' }),
    ).toBeDisabled();
    await drawn(page, 'py4-fallback');
  });

  test('Try again after a hold opens the payment', async ({ page }) => {
    await visit(page, {
      open: (call) => (call === 0 ? refused(409, 'TIPPING_NOT_OPEN') : opened),
    });
    await page.getByRole('button', { name: 'Try again' }).click();
    await at(page, 'form');
  });
});

test('the whole form works from the keyboard, in reading order', async ({
  page,
}) => {
  await visit(page);
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  await emailField(page).focus();
  await page.keyboard.type(EMAIL);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Card' })).toBeFocused();
  for (const [title, value] of [
    ['Card number', '4242424242424242'],
    ['Expiry date', '1230'],
    ['Security code', '123'],
  ] as const) {
    await page.keyboard.press('Tab');
    await expect(box(page, title).getByLabel(title)).toBeFocused();
    await page.keyboard.type(value);
  }
  await page.keyboard.press('Tab');
  await expect(pay(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await at(page, 'working');
});

test('with reduced motion nothing glides', async ({ page }) => {
  await visit(page, { read: 'never' });
  await at(page, 'form');
  const moving = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((animation) => animation.playState === 'running').length,
  );
  expect(moving).toBe(0);
});

test('only this page lets the partner’s script and frames run, and nothing it does is refused', async ({
  page,
  request,
}) => {
  const refusedByPolicy: string[] = [];
  page.on('console', (message) => {
    if (/content security policy|refused to/i.test(message.text()))
      refusedByPolicy.push(message.text());
  });
  await visit(page);
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled();
  expect(refusedByPolicy).toEqual([]);

  const mine = (await request.get(`/pay/${ID}`)).headers();
  const csp = mine['content-security-policy'] ?? '';
  const host = new URL(WEB_ORIGIN).host;
  expect(csp).toContain(`script-src 'self' 'unsafe-inline' ${API_ORIGIN};`);
  expect(csp).toContain(`frame-src ${API_ORIGIN};`);
  expect(csp).toContain(
    `connect-src ${API_ORIGIN}/v1/tips/${ID}/payment ${API_ORIGIN}/v1/tips/${ID}/status ${host}/api/receipt-look/;`,
  );
  expect(csp).toContain("frame-ancestors 'none'");
  expect(mine['referrer-policy']).toBe('no-referrer');
  expect(mine['x-robots-tag']).toContain('noindex');
  expect(mine['cache-control']).toContain('no-store');

  for (const path of [
    '/',
    `/tip/${ID}`,
    '/checkout/chk_1',
    `/pay/${ID}/more`,
  ]) {
    const other =
      (await request.get(path)).headers()['content-security-policy'] ?? '';
    expect(other, path).toContain("script-src 'self' 'unsafe-inline';");
    expect(other, path).toContain("frame-src 'self' blob:;");
    expect(other, path).toContain(`connect-src 'self' ${API_ORIGIN};`);
  }
});
