import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql, withDatabase } from './ops-helpers';
import { posterOn } from './poster-preview';
import { API_ORIGIN } from './stack';

// TipMe's hosted checkout (/checkout/<chk_id>, public API step 3) and the receipt's "Back to <site>",
// as the public boards C1–C8 draw them (owner, 17 Dec 2026: "go with defaults" on all 11 calls).
// The page wears the creator's Page Studio style, like the receipt, inside the receipt's frame:
// the TipMe logo only, the one-line footer pinned to the bottom. One real checkout goes through
// the pretend payment partner; every other state answers the page's reads here, so no tip is made.
// HOSTED_CHECKOUT_SCREENS names a folder for the PR's photos (never a baseline, never in CI).
test.describe.configure({ timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const RETURN = 'https://shop.example.com/done';
const BACK = 'Back to shop.example.com';
const TRUST =
  'You pay on our payment partner’s secure page, by card or bank. TipMe never stores your card details.';
/** A checkout id of the right shape; its reads are answered here. */
const ID = 'chk_e2eHostedCheckout0000001';

type View = Record<string, unknown>;

/** A hosted checkout as the API sends it: Ada's ₦5,000 tip from Tobi, started on shop.example.com. */
const view = (extra: View = {}): View => ({
  status: 'pending',
  amountMinor: '500000',
  currency: 'NGN',
  recipientDisplayName: 'Ada Okafor',
  recipientHandle: 'ada',
  recipientAvatarPath: null,
  recipientVerifiedBusiness: false,
  supporterName: 'Tobi',
  message: 'Loved the stream tonight',
  appName: null,
  returnUrl: null,
  returnHost: 'shop.example.com',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  tipId: null,
  ...extra,
});

const cors = (route: Route) => ({
  'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
});

const fail = (route: Route, status: number, code: string) =>
  route.fulfill({
    status,
    headers: cors(route),
    json: { error: { code, message: code } },
  });

/**
 * Answers the page's reads of its checkout: each read takes the next answer (the last repeats), a
 * view, a status code, or 'never' (the loading skeleton).
 */
async function reads(page: Page, ...answers: (View | number | 'never')[]) {
  let call = 0;
  await page.route('**/v1/hosted-checkouts/*', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    const next = answers[Math.min(call, answers.length - 1)]!;
    call += 1;
    if (next === 'never') return;
    if (typeof next === 'number')
      return fail(route, next, next === 404 ? 'NOT_FOUND' : 'INTERNAL');
    return route.fulfill({
      status: 200,
      headers: cors(route),
      json: { data: next },
    });
  });
}

/** Answers Pay with a refusal code ('NETWORK': no answer at all), or holds it until released. */
async function payAnswers(page: Page, code: string) {
  let release: (() => void) | null = null;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/v1/hosted-checkouts/*/pay', async (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    if (code === 'HOLD') await held;
    if (code === 'NETWORK') return route.abort('internetdisconnected');
    const status = code === 'RATE_LIMITED' ? 429 : 409;
    return fail(route, status, code === 'HOLD' ? 'PAYMENT_IN_PROGRESS' : code);
  });
  return () => release?.();
}

/** The look of the page being tipped: Classic, or the given look (as the receipt's spec does). */
async function lookOf(
  page: Page,
  look: { style: string; css: string; preload: null } | null = null,
) {
  await page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ status: 200, json: { data: look } }),
  );
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

const main = (page: Page) => page.locator('main#main');
const nameField = (page: Page) => page.getByLabel('Your name (optional)');
const messageField = (page: Page) =>
  page.getByLabel('Personal message (optional)');
const SHARE = /^Your name and message may be shared with /;
const card = (page: Page) => page.getByRole('region', { name: 'Your tip' });
const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });

/** The receipt's frame: the logo only, the site's own header and footer gone, the plain footer. */
async function frame(page: Page) {
  await expect(page.locator('.tpr main#main')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.locator('.site-footer')).toBeHidden();
}

/** The payment partner is never named. */
async function noPartnerName(page: Page) {
  const text = (await page.locator('body').innerText()).toLowerCase();
  for (const name of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(text).not.toContain(name);
}

/** No sideways scroll. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * At a phone and a desktop: no sideways scroll, the footer's links are 44px targets, a short page's
 * footer rests on the bottom of the screen (owner, 17 Dec 2026), no axe violations (UI checks), and
 * a photo when HOSTED_CHECKOUT_SCREENS names a folder. Ends on the phone.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.HOSTED_CHECKOUT_SCREENS;
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    const links = page.locator('.tpr-foot a');
    for (const link of await links.all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    const grounded = await page.evaluate(() => {
      const foot = document.querySelector('.tpr-foot');
      if (!foot) return true;
      const doc = document.documentElement;
      // Taller than the screen: it follows the content, so there is nothing to check.
      if (doc.scrollHeight > doc.clientHeight + 1) return true;
      return (
        Math.abs(
          foot.closest('.tpr-w')!.getBoundingClientRect().bottom -
            doc.clientHeight,
        ) <= 1
      );
    });
    expect(grounded).toBe(true);
    await expectAccessible(page);
    if (!dir) continue;
    mkdirSync(dir, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );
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

test.describe('the hosted checkout page', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
    await lookOf(page);
  });

  test('C1: who the tip is for, the amount, the words to edit, who may see them, Pay and the trust line', async ({
    page,
  }) => {
    await reads(page, view());
    await page.goto(`/checkout/${ID}`);
    await frame(page);
    await expect(
      main(page).getByText('Started on shop.example.com'),
    ).toBeVisible();
    await expect(h1(page, 'You’re tipping Ada Okafor')).toBeVisible();
    await expect(main(page).getByText('@ada', { exact: true })).toBeVisible();
    await expect(main(page).getByText('Verified business')).toHaveCount(0);
    // Owner, 20 Dec 2026: the site's words are editable fields, pre-filled, until Pay.
    await expect(main(page).getByText('Tip from Tobi')).toHaveCount(0);
    await expect(nameField(page)).toHaveValue('Tobi');
    await expect(nameField(page)).toHaveAttribute('maxlength', '60');
    await expect(messageField(page)).toHaveValue('Loved the stream tonight');
    await expect(messageField(page)).toHaveAttribute('maxlength', '280');
    await expect(
      card(page).getByText(
        'Shown to Ada Okafor with your tip. Leave it empty to stay anonymous.',
      ),
    ).toBeVisible();
    await expect(
      card(page).getByText('24/280 characters. Sent with your tip.'),
    ).toBeVisible();
    // One line before Pay: who may see them, linking to the privacy notice.
    const share = card(page).getByRole('link', {
      name: 'Your name and message may be shared with shop.example.com. (opens in a new tab)',
    });
    await expect(share).toHaveAttribute('href', '/legal/privacy');
    // A new tab, so the edits stay (review m-4), and a 44px target (m-3).
    await expect(share).toHaveAttribute('target', '_blank');
    expect((await share.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const above = await page.evaluate(() => {
      const line = document.querySelector('.tpr-share');
      const pay = document.querySelector('.tpr-paybtn');
      return Boolean(
        line &&
        pay &&
        line.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    expect(above).toBe(true);
    await expect(card(page).getByText('Tip', { exact: true })).toBeVisible();
    await expect(card(page).getByText('Total', { exact: true })).toBeVisible();
    await expect(
      card(page).getByRole('button', { name: 'Pay ₦5,000' }),
    ).toBeVisible();
    await expect(card(page).getByText(TRUST)).toBeVisible();
    await expect(
      card(page).getByText(
        'You’ll see your receipt, then a link back to shop.example.com.',
      ),
    ).toBeVisible();
    // The page's style: Classic when the creator has none.
    await expect(page.locator('[data-checkout]')).toHaveAttribute(
      'data-look',
      'classic',
    );
    await noPartnerName(page);
    await atBothWidths(page, 'c1');
  });

  test('C1 without a supporter name, message or return URL: empty fields, no chip, no receipt line', async ({
    page,
  }) => {
    await reads(
      page,
      view({ supporterName: null, message: null, returnHost: null }),
    );
    await page.goto(`/checkout/${ID}`);
    await expect(h1(page, 'You’re tipping Ada Okafor')).toBeVisible();
    await expect(main(page).getByText(/Started on/)).toHaveCount(0);
    await expect(main(page).getByText(/Tip from/)).toHaveCount(0);
    await expect(nameField(page)).toHaveValue('');
    await expect(messageField(page)).toHaveValue('');
    await expect(
      card(page).getByRole('link', {
        name: 'Your name and message may be shared with the site that sent you here. (opens in a new tab)',
      }),
    ).toBeVisible();
    await expect(main(page).getByText(/a link back to/)).toHaveCount(0);
    await expect(card(page).getByText(TRUST)).toBeVisible();
    await expectAccessible(page);
  });

  test('C1 through a connected app: the sharing line names the app', async ({
    page,
  }) => {
    await reads(page, view({ appName: 'Example App' }));
    await page.goto(`/checkout/${ID}`);
    await expect(
      card(page).getByRole('link', {
        name: 'Your name and message may be shared with Example App. (opens in a new tab)',
      }),
    ).toBeVisible();
    await atBothWidths(page, 'c1-app');
  });

  test('C1: Pay sends the name and message as the supporter left them', async ({
    page,
  }) => {
    await reads(page, view());
    let sent: unknown = null;
    await page.route('**/v1/hosted-checkouts/*/pay', (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      sent = route.request().postDataJSON();
      return fail(route, 409, 'TIPPING_NOT_OPEN');
    });
    await page.goto(`/checkout/${ID}`);
    await nameField(page).fill('  Bola ');
    await messageField(page).fill('');
    await expect(
      card(page).getByText('0/280 characters. Sent with your tip.'),
    ).toBeVisible();
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    await expect(
      card(page).getByText('Tips can’t be taken here right now'),
    ).toBeVisible();
    expect(sent).toEqual({ supporterName: 'Bola', message: '' });
    // Board C6: after a refusal the fields and the sharing line are gone (review I-1), and Try
    // again sends the same words, so nothing changes behind the supporter's back (m-2).
    await expect(nameField(page)).toHaveCount(0);
    await expect(messageField(page)).toHaveCount(0);
    await expect(main(page).getByText(SHARE)).toHaveCount(0);
    // Review I-A: "Tip from" is the name that will be sent, never the site's pre-fill.
    await expect(main(page).getByText('Tip from Bola')).toBeVisible();
    await expect(main(page).getByText('Tip from Tobi')).toHaveCount(0);
    sent = null;
    await card(page).getByRole('button', { name: 'Try again' }).click();
    await expect
      .poll(() => sent)
      .toEqual({ supporterName: 'Bola', message: '' });
  });

  test('C6 after clearing the name: no “Tip from” line, and Try again sends none', async ({
    page,
  }) => {
    await reads(page, view());
    let sent: unknown = null;
    await page.route('**/v1/hosted-checkouts/*/pay', (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      sent = route.request().postDataJSON();
      return fail(route, 429, 'RATE_LIMITED');
    });
    await page.goto(`/checkout/${ID}`);
    await nameField(page).fill('');
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    await expect(card(page).getByText('Please wait a minute')).toBeVisible();
    expect(sent).toEqual({
      supporterName: '',
      message: 'Loved the stream tonight',
    });
    // Review I-A: the supporter chose to stay anonymous, so the card never says otherwise.
    await expect(main(page).getByText(/Tip from/)).toHaveCount(0);
    await expect(main(page).getByText('Tobi')).toHaveCount(0);
  });

  test('Try again from C6: no fields or sharing line flash back while busy', async ({
    page,
  }) => {
    await reads(page, view());
    let press = 0;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/v1/hosted-checkouts/*/pay', async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      press += 1;
      if (press > 1) await held;
      return fail(route, 409, 'TIPPING_NOT_OPEN');
    });
    await page.goto(`/checkout/${ID}`);
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    await card(page).getByRole('button', { name: 'Try again' }).click();
    // Review I-B: boards C2 and C6 draw no fields and no sharing line, busy included.
    await expect(
      card(page).getByRole('button', { name: 'Taking you there' }),
    ).toBeVisible();
    await expect(nameField(page)).toHaveCount(0);
    await expect(messageField(page)).toHaveCount(0);
    await expect(main(page).getByText(SHARE)).toHaveCount(0);
    await expect(main(page).getByText('Tip from Tobi')).toBeVisible();
    release();
    await expect(
      card(page).getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
  });

  test('an older API (no message on the view): today’s “Tip from”, no fields, and Pay sends no words', async ({
    page,
  }) => {
    const older = view();
    delete older.message;
    delete older.appName;
    await reads(page, older);
    let sent: unknown = 'unset';
    await page.route('**/v1/hosted-checkouts/*/pay', (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      sent = route.request().postDataJSON();
      return fail(route, 409, 'TIPPING_NOT_OPEN');
    });
    await page.goto(`/checkout/${ID}`);
    await expect(main(page).getByText('Tip from Tobi')).toBeVisible();
    await expect(nameField(page)).toHaveCount(0);
    await expect(main(page).getByText(SHARE)).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    await expect.poll(() => sent).toEqual({});
  });

  test('C1 for a verified business: the mark TipMe checked, in place of the handle', async ({
    page,
  }) => {
    await reads(page, view({ recipientVerifiedBusiness: true }));
    await page.goto(`/checkout/${ID}`);
    await expect(main(page).getByText('Verified business')).toBeVisible();
    await expect(main(page).getByText('@ada', { exact: true })).toHaveCount(0);
    await expectAccessible(page);
  });

  test('C1 loading: the skeleton alone, said once', async ({ page }) => {
    await reads(page, 'never');
    await page.goto(`/checkout/${ID}`);
    await expect(
      page.getByRole('status', { name: 'Loading your tip' }),
    ).toBeVisible();
    await expect(page.locator('.tpr-foot')).toBeHidden();
  });

  test('C2 then C3: Pay is busy, then a payment already in progress continues', async ({
    page,
  }) => {
    // Ruling m-A: once Pay is pressed the view carries no name.
    await reads(
      page,
      view(),
      view({ status: 'paying', supporterName: null, message: null }),
    );
    const release = await payAnswers(page, 'HOLD');
    await page.goto(`/checkout/${ID}`);
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    const busy = card(page).getByRole('button', { name: 'Taking you there' });
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(busy).toBeDisabled();
    // Board C2: no fields and no sharing line while taking you there (review I-B); "Tip from" is
    // the name being sent, from the page's own state.
    await expect(nameField(page)).toHaveCount(0);
    await expect(messageField(page)).toHaveCount(0);
    await expect(main(page).getByText(SHARE)).toHaveCount(0);
    await expect(main(page).getByText('Tip from Tobi')).toBeVisible();
    await expect(
      card(page).getByText(
        'Taking you to our payment partner to pay ₦5,000. Keep this tab open.',
      ),
    ).toBeVisible();
    release();
    await expect(
      card(page).getByText('This tip is already being paid'),
    ).toBeVisible();
    await expect(
      card(page).getByText(
        'Pay was pressed in another tab or window. Finish there, or continue here: it’s still one tip and one payment.',
      ),
    ).toBeVisible();
    await expect(
      card(page).getByRole('button', { name: 'Continue to payment' }),
    ).toBeEnabled();
    await expect(card(page).getByText(TRUST)).toBeVisible();
    // C3 draws "Tip from" from this tab's own state: the view no longer has a name.
    await expect(main(page).getByText('Tip from Tobi')).toBeVisible();
    await atBothWidths(page, 'c3');
  });

  test('PY5: when TipMe’s own page takes the payment, only the words change', async ({
    page,
  }) => {
    const own = view({ ownPage: true });
    const paying = { status: 'paying', supporterName: null, message: null };
    await reads(page, own, view({ ownPage: true, ...paying }));
    const release = await payAnswers(page, 'HOLD');
    await page.goto(`/checkout/${ID}`);
    const next =
      'Next, pay by card or bank transfer. TipMe never sees your card details.';
    await expect(card(page).getByText(next)).toBeVisible();
    await expect(nameField(page)).toHaveValue('Tobi');
    await expect(
      main(page).getByText(/our payment partner’s( secure)? page/),
    ).toHaveCount(0);
    await atBothWidths(page, 'py5-open');
    await card(page)
      .getByRole('button', { name: 'Continue to payment' })
      .click();
    await expect(
      card(page).getByRole('button', { name: 'One moment' }),
    ).toBeDisabled();
    await expect(card(page).getByText('Opening your payment.')).toBeVisible();
    await atBothWidths(page, 'py5-busy');
    release();
    await expect(
      card(page).getByText('This tip is already being paid'),
    ).toBeVisible();
    await page.reload();
    await expect(
      card(page).getByText(
        'Continue to finish. It’s still one tip and one payment.',
      ),
    ).toBeVisible();
  });

  test('C2: back before paying, the page says so and continues', async ({
    page,
  }) => {
    // Ruling m-A: once Pay is pressed the view carries no name or message.
    await reads(
      page,
      view({ status: 'paying', supporterName: null, message: null }),
    );
    await page.goto(`/checkout/${ID}`);
    await expect(
      card(page).getByText('You started paying already'),
    ).toBeVisible();
    // Reloaded mid-payment: this tab never saw the words sent, so no "Tip from" line, no fields and
    // no sharing line.
    await expect(main(page).getByText(/Tip from/)).toHaveCount(0);
    await expect(nameField(page)).toHaveCount(0);
    await expect(messageField(page)).toHaveCount(0);
    await expect(main(page).getByText(SHARE)).toHaveCount(0);
    await expect(
      card(page).getByRole('button', { name: 'Continue to payment' }),
    ).toBeVisible();
  });

  test('C6: can’t pay says so without saying why, and keeps Try again', async ({
    page,
  }) => {
    for (const [code, title, body] of [
      [
        'TIPPING_NOT_OPEN',
        'Tips can’t be taken here right now',
        'You haven’t been charged. Please try again later.',
      ],
      [
        'RATE_LIMITED',
        'Please wait a minute',
        'Too many tries from this connection. Wait a minute, then try again.',
      ],
      [
        'NETWORK',
        'We couldn’t reach TipMe',
        'Check your connection and try again.',
      ],
    ] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await lookOf(page);
      await reads(page, view());
      await payAnswers(page, code);
      await page.goto(`/checkout/${ID}`);
      await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
      await expect(card(page).getByText(title)).toBeVisible();
      await expect(card(page).getByText(body)).toBeVisible();
      await expect(
        card(page).getByRole('button', { name: 'Try again' }),
      ).toBeVisible();
      await expect(card(page).getByText(TRUST)).toBeVisible();
      await expect(card(page)).not.toContainText(/paus|revok|hold|key/i);
      await expectAccessible(page);
    }
  });

  test('C6: a tip that can’t be paid any more offers no Pay and no false promise', async ({
    page,
  }) => {
    await reads(page, view());
    await payAnswers(page, 'TIP_NOT_PAYABLE');
    await page.goto(`/checkout/${ID}`);
    await card(page).getByRole('button', { name: 'Pay ₦5,000' }).click();
    await expect(
      card(page).getByText('This tip can’t be paid any more'),
    ).toBeVisible();
    await expect(
      card(page).getByText('Go back to shop.example.com for a new one.'),
    ).toBeVisible();
    await expect(card(page)).not.toContainText('charged');
    await expect(card(page).getByRole('button')).toHaveCount(0);
    await expect(card(page).getByText(TRUST)).toHaveCount(0);
    await expectAccessible(page);
  });

  test('C4: an expired link says nothing was charged; Back only with a return URL', async ({
    page,
  }) => {
    await reads(
      page,
      view({ status: 'expired', returnUrl: `${RETURN}?checkout_id=${ID}` }),
    );
    await page.goto(`/checkout/${ID}`);
    await expect(h1(page, 'This tip link has expired')).toBeVisible();
    await expect(
      main(page).getByText(
        'Tip links can be paid for 60 minutes. You weren’t charged. Go back to shop.example.com to start a new tip.',
      ),
    ).toBeVisible();
    await expect(
      main(page).getByText('₦5,000 tip to Ada Okafor'),
    ).toBeVisible();
    await expect(main(page).getByRole('link', { name: BACK })).toHaveAttribute(
      'href',
      `${RETURN}?checkout_id=${ID}`,
    );
    await expect(main(page).getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'c4');

    await page.unroute('**/v1/hosted-checkouts/*');
    await reads(page, view({ status: 'expired', returnHost: null }));
    await page.goto(`/checkout/${ID}`);
    await expect(
      main(page).getByText(
        'Tip links can be paid for 60 minutes. You weren’t charged. Go back to the site you came from to start a new tip.',
      ),
    ).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: /^Back to/ }),
    ).toHaveCount(0);
  });

  test('C5: already paid; the receipt opens only in the tab that paid', async ({
    page,
  }) => {
    const tipId = randomUUID();
    const paid = view({
      status: 'paid',
      tipId,
      returnUrl: `${RETURN}?checkout_id=${ID}`,
    });
    await reads(page, paid);
    await page.goto(`/checkout/${ID}`);
    await expect(h1(page, 'This tip is already paid')).toBeVisible();
    await expect(
      main(page).getByText(
        'Ada Okafor got this ₦5,000 tip, confirmed by our payment partner. There’s nothing more to pay. Your receipt is in the tab you paid from, or at the receipt link you copied.',
      ),
    ).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: 'See your receipt' }),
    ).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: BACK })).toBeVisible();
    // Never on its own to the receipt.
    expect(new URL(page.url()).pathname).toBe(`/checkout/${ID}`);
    await expectAccessible(page);

    // The tab that paid holds the receipt's token.
    await page.evaluate(
      (key) => sessionStorage.setItem(key, 'e2e-token'),
      `tipme.token.${tipId}`,
    );
    await page.reload();
    await expect(h1(page, 'This tip is already paid')).toBeVisible();
    await expect(
      main(page).getByText(/Your receipt is in the tab you paid from/),
    ).toHaveCount(0);
    await expect(
      main(page).getByRole('link', { name: 'See your receipt' }),
    ).toHaveAttribute('href', `/tip/${tipId}`);
    await expect(main(page).getByRole('link', { name: BACK })).toBeVisible();
    await expectAccessible(page);
  });

  test('C7: an unknown link and a failed read, each with its way on', async ({
    page,
  }) => {
    await reads(page, 404);
    await page.goto(`/checkout/${ID}`);
    await expect(h1(page, 'We couldn’t find this tip link')).toBeVisible();
    await expect(
      main(page).getByText(
        'The link may be incomplete or mistyped. Go back to the site you came from and start your tip again.',
      ),
    ).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await atBothWidths(page, 'c7');

    await page.unroute('**/v1/hosted-checkouts/*');
    await reads(page, 500, view());
    await page.goto(`/checkout/${ID}`);
    await expect(h1(page, 'This page is unavailable')).toBeVisible();
    await expect(
      main(page).getByText(
        'We couldn’t load this tip just now. Check your connection, then try again.',
      ),
    ).toBeVisible();
    await expectAccessible(page);
    await main(page).getByRole('button', { name: 'Try again' }).click();
    await expect(h1(page, 'You’re tipping Ada Okafor')).toBeVisible();
  });

  test('the page wears the creator’s Page Studio style, as the receipt does', async ({
    page,
  }) => {
    await page.unroute('**/api/receipt-look/**');
    await lookOf(page, {
      style: 'linen',
      css: '.tpr.tpr{--acc:#c4362b;--accfg:#ffffff;--bg:#f6f1e8;}',
      preload: null,
    });
    await reads(page, view());
    await page.goto(`/checkout/${ID}`);
    await expect(page.locator('[data-checkout]')).toHaveAttribute(
      'data-look',
      'linen',
    );
    await expect(
      card(page).getByRole('button', { name: 'Pay ₦5,000' }),
    ).toHaveCSS('background-color', 'rgb(196, 54, 43)');
    await expectAccessible(page);
  });
});

test.describe('the receipt after a checkout', () => {
  const TOKEN = 'e2e-hosted-receipt-token';
  const receipt = (tipId: string) => `/tip/${tipId}#t=${TOKEN}`;
  const tip = (state: string, extra: View = {}): View => ({
    state,
    recipient: { handle: 'ada', displayName: 'Ada Okafor' },
    amountMinor: '500000',
    currency: 'NGN',
    completedAt: state === 'paid' ? '2026-12-16T13:05:00.000Z' : null,
    reference: state === 'paid' ? '7K2Q4P' : null,
    returnHost: 'shop.example.com',
    ...extra,
  });
  async function status(page: Page, answer: View) {
    await page.route('**/v1/tips/*/status', (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      return route.fulfill({
        status: 200,
        headers: cors(route),
        json: { data: answer },
      });
    });
  }
  const link = `${RETURN}?checkout_id=${ID}`;

  test.beforeEach(async ({ page, context }) => {
    await posterOn(context);
    await page.setViewportSize(PHONE);
    await lookOf(page);
  });

  test('paid: Back to the site right under the confirmation, in place of Done', async ({
    page,
  }) => {
    await status(page, tip('paid', { returnUrl: link }));
    await page.goto(receipt(randomUUID()));
    await frame(page);
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    const back = main(page).getByRole('link', { name: BACK });
    await expect(back).toHaveAttribute('href', link);
    // Right under "confirmed by our payment partner", before the thank-you and the paper.
    expect(
      await back.evaluate((el) => {
        const lead = document.querySelector('.tpr-lead')!;
        return (
          lead.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING &&
          el.closest('.tpr-r > div') === lead.parentElement
        );
      }),
    ).toBeTruthy();
    await expect(back).toHaveClass(/tpr-back/);
    await expect(main(page).getByRole('link', { name: 'Done' })).toHaveCount(0);
    await noPartnerName(page);
    await atBothWidths(page, 'receipt-back');
  });

  test('didn’t go through or expired: Back replaces Try again', async ({
    page,
  }) => {
    await status(page, tip('declined', { returnUrl: link }));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'This payment didn’t go through')).toBeVisible();
    await expect(
      main(page).getByText(
        'Your tip to Ada Okafor wasn’t sent. To try again, go back to shop.example.com and start a new tip.',
      ),
    ).toBeVisible();
    await expect(main(page).getByRole('link', { name: BACK })).toHaveAttribute(
      'href',
      link,
    );
    await expect(
      main(page).getByRole('link', { name: 'Try again' }),
    ).toHaveCount(0);
    await expectAccessible(page);

    await page.unroute('**/v1/tips/*/status');
    await status(page, tip('cancelled', { returnUrl: link }));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'This tip expired')).toBeVisible();
    await expect(main(page).getByRole('link', { name: BACK })).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: 'Try again' }),
    ).toHaveCount(0);
  });

  test('still checking: no link yet, one line says it will appear', async ({
    page,
  }) => {
    await status(page, tip('waiting'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Checking your payment')).toBeVisible();
    await expect(
      main(page).getByText(
        'A link back to shop.example.com appears here once your payment is confirmed or doesn’t go through.',
      ),
    ).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: /^Back to/ }),
    ).toHaveCount(0);
    await expectAccessible(page);
  });

  test('a tip from anywhere else keeps Done and Try again', async ({
    page,
  }) => {
    await status(page, tip('paid', { returnHost: undefined }));
    await page.goto(receipt(randomUUID()));
    await expect(main(page).getByRole('link', { name: 'Done' })).toBeVisible();
    await expect(
      main(page).getByRole('link', { name: /^Back to/ }),
    ).toHaveCount(0);
  });
});

/** A live checkout for this person's own page, made as POST /v1/checkouts does. */
async function liveCheckout(handle: string): Promise<string> {
  await sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('developer_api', true, 'staff', now(), 'e2e: hosted checkouts')
     ON CONFLICT (key) DO UPDATE SET enabled = true`,
  );
  const id = await withDatabase(async (db, ops) => {
    const [owner] = await sql<{ user_id: string }>(
      `SELECT user_id FROM profiles WHERE handle_lower = $1`,
      [handle.toLowerCase()],
    );
    const { key } = await ops.createApiKey(db, {
      userId: owner!.user_id,
      name: 'e2e shop',
      mode: 'live',
      kind: 'secret',
      scopes: ['checkouts:write'],
      returnUrls: [RETURN],
    });
    const apiKey = await ops.findApiKeyByHash(db, ops.hashApiKey(key));
    const page = await ops.apiCheckoutPage(
      db,
      owner!.user_id,
      handle.toLowerCase(),
    );
    const checkout = await ops.createApiCheckout(db, {
      userId: owner!.user_id,
      keyUuid: apiKey.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'A private note',
      returnUrl: RETURN,
      metadata: {},
      now: new Date(),
    });
    return checkout.publicId as string;
  });
  // The API keeps switches for up to 15 seconds: wait until it answers for this checkout.
  await expect
    .poll(
      async () =>
        (await fetch(`${API_ORIGIN}/v1/hosted-checkouts/${id}`)).status,
      { timeout: 40_000, intervals: [2000] },
    )
    .toBe(200);
  return id;
}

test('a real checkout: Pay, the pretend partner, the receipt’s Back, then already paid', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const id = await liveCheckout(who.handle);
  const context = await browser.newContext();
  await posterOn(context);
  const supporter = await context.newPage();
  await supporter.goto(`/checkout/${id}`);
  await expect(main(supporter).getByText(/^You’re tipping/)).toBeVisible();
  await expect(
    main(supporter).getByText(`@${who.handle}`, { exact: true }),
  ).toBeVisible();
  // The site's words, pre-filled; the supporter changes the name and keeps the message.
  await expect(nameField(supporter)).toHaveValue('Bola');
  await expect(messageField(supporter)).toHaveValue('A private note');
  await expect(
    card(supporter).getByRole('link', {
      name: 'Your name and message may be shared with shop.example.com. (opens in a new tab)',
    }),
  ).toBeVisible();
  await expectAccessible(supporter);
  await nameField(supporter).fill('Bola A.');
  await card(supporter).getByRole('button', { name: 'Pay ₦5,000' }).click();
  await supporter.waitForURL(/\/mock-checkout\//);
  await supporter.getByRole('button', { name: /^Pay/ }).click();
  await supporter.waitForURL(/\/tip\//);
  const tipId = new URL(supporter.url()).pathname.split('/')[2]!;
  const [stored] = await sql<{ name: string | null; message: string | null }>(
    `SELECT t.payer_display_label AS name, m.body AS message
       FROM tips t LEFT JOIN tip_messages m ON m.tip_id = t.id WHERE t.id = $1`,
    [tipId],
  );
  expect(stored).toEqual({ name: 'Bola A.', message: 'A private note' });
  await expect(h1(supporter, /got your tip\.$/)).toBeVisible({
    timeout: 30_000,
  });
  const back = main(supporter).getByRole('link', { name: BACK });
  await expect(back).toHaveAttribute('href', `${RETURN}?checkout_id=${id}`);
  await expect(main(supporter).getByRole('link', { name: 'Done' })).toHaveCount(
    0,
  );
  await expectAccessible(supporter);

  // The same tab opens the checkout again: it holds the receipt, so it offers it.
  await supporter.goto(`/checkout/${id}`);
  await expect(h1(supporter, 'This tip is already paid')).toBeVisible();
  await expect(
    main(supporter).getByRole('link', { name: 'See your receipt' }),
  ).toHaveAttribute('href', `/tip/${tipId}`);
  // Any other tab: where the receipt is, and Back.
  const other = await (await browser.newContext()).newPage();
  await other.goto(`/checkout/${id}`);
  await expect(h1(other, 'This tip is already paid')).toBeVisible();
  await expect(
    main(other).getByRole('link', { name: 'See your receipt' }),
  ).toHaveCount(0);
  await expect(
    main(other).getByText(/Your receipt is in the tab you paid from/),
  ).toBeVisible();
  await expect(main(other).getByRole('link', { name: BACK })).toBeVisible();
  await noPartnerName(other);
  await other.context().close();
  await context.close();
});

test.describe('the hosted checkout page, app fees', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
    await lookOf(page);
  });

  test('round 7 (R6-1): an app’s checkout with no fee sends Pay without appFeeMinor', async ({
    page,
  }) => {
    await reads(page, view({ appName: 'Example Books', appFee: null }));
    let sent: unknown = null;
    await page.route('**/v1/hosted-checkouts/*/pay', async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      sent = route.request().postDataJSON();
      return fail(route, 409, 'TIP_NOT_PAYABLE');
    });
    await page.goto(`/checkout/${ID}`);
    await frame(page);
    await expect(card(page)).not.toContainText('’s fee');
    await card(page).getByRole('button', { name: /^Pay/ }).click();
    // Exactly the words, as a key's checkout sends: an API without the field still takes it.
    await expect
      .poll(() => sent)
      .toEqual({
        supporterName: 'Tobi',
        message: 'Loved the stream tonight',
      });
  });

  test('F6 (step 9): an app’s fee sits under the tip, the total is tip + fee, and Pay sends the fee shown', async ({
    page,
  }) => {
    await reads(
      page,
      view({
        appFee: {
          appName: 'Example Books',
          feeMinor: '25000',
          totalMinor: '525000',
        },
      }),
    );
    let sent: unknown = null;
    await page.route('**/v1/hosted-checkouts/*/pay', async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors(route) });
      sent = route.request().postDataJSON();
      return fail(route, 409, 'APP_FEE_CHANGED');
    });
    await page.goto(`/checkout/${ID}`);
    await frame(page);
    await expect(card(page)).toContainText('Example Books’s fee');
    await expect(card(page)).toContainText('added by the app, not TipMe');
    await expect(card(page).locator('.tpr-pay__fee')).toContainText('₦250');
    await expect(card(page).locator('.tpr-pay__tot')).toContainText('₦5,250');
    await atBothWidths(page, 'f6-fee');
    await card(page).getByRole('button', { name: /^Pay/ }).click();
    // The supporter's words (#560, board C1) go with the fee the page showed.
    await expect
      .poll(() => sent)
      .toEqual({
        supporterName: 'Tobi',
        message: 'Loved the stream tonight',
        appFeeMinor: '25000',
      });
    // Round 4 (I-2): a fee changed since the page loaded: nothing charged, read the new total.
    await expect(page.getByText('The app’s fee changed')).toBeVisible();
    await expect(
      page.getByText(
        'You haven’t been charged. Check the new total, then pay.',
      ),
    ).toBeVisible();
    await noPartnerName(page);
  });
});
