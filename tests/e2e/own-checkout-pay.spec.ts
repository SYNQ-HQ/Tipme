import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { startTip } from '../shared/tip-flow';
import { signUpRecipient } from './helpers';
import { sql, withDatabase } from './ops-helpers';
import { posterOn } from './poster-preview';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN } from './stack';

// Paying on TipMe's own page, end to end on the pretend partner (spec 2026-12-22-own-checkout-design):
// the real tip form, tip button, developer's checkout, API, webhook and receipt. What each state looks
// like is own-checkout-page.spec.ts. The `own_checkout` switch is for everyone, so these run alone.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const EMAIL = 'tobi.private@example.com';
const RETURN = 'https://shop.example.com/done';

const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['own_checkout', 'developer_api']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );

let handle = '';
/** A developer's checkout for the page, as their server makes one. */
const developerCheckout = () =>
  withDatabase(async (db, ops) => {
    const [owner] = await sql<{ user_id: string }>(
      `SELECT user_id FROM profiles WHERE handle_lower = $1`,
      [handle],
    );
    const userId = owner!.user_id;
    const { key } = await ops.createApiKey(db, {
      userId,
      name: 'e2e shop',
      mode: 'live',
      kind: 'secret',
      scopes: ['checkouts:write'],
      returnUrls: [RETURN],
    });
    const { uuid } = await ops.findApiKeyByHash(db, ops.hashApiKey(key));
    const { profileId } = await ops.apiCheckoutPage(db, userId, handle);
    const checkout = await ops.createApiCheckout(db, {
      userId,
      keyUuid: uuid,
      profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: null,
      returnUrl: RETURN,
      metadata: {},
      now: new Date(),
    });
    return checkout.publicId as string;
  });

test.beforeAll(async ({ browser }, testInfo) => {
  await setSwitches(true);
  const page = await (await browser.newContext()).newPage();
  ({ handle } = await signUpRecipient(page, testInfo));
  handle = handle.toLowerCase();
  // The page's own tips are collected by TipMe, as after a sign-up with You collect on.
  const rows = await sql(
    `UPDATE profiles SET collection_mode = 'collect' WHERE handle_lower = $1 RETURNING id`,
    [handle],
  );
  expect(rows).toHaveLength(1);
  await page.context().close();
  // The API keeps switches for up to 15 seconds: wait until this page's checkouts are paid on TipMe.
  const id = await developerCheckout();
  await expect
    .poll(
      async () => {
        const answer = await fetch(`${API_ORIGIN}/v1/hosted-checkouts/${id}`);
        const body = (await answer.json()) as { data?: { ownPage?: true } };
        return body.data?.ownPage;
      },
      { timeout: 40_000, intervals: [2000] },
    )
    .toBe(true);
});
test.afterAll(() => setSwitches(false));

const at = (page: Page, stage: string) =>
  expect(page.locator(`[data-pay="${stage}"]`)).toBeVisible({
    timeout: 20_000,
  });
const box = (page: Page, title: string): FrameLocator =>
  page.frameLocator(`iframe[title="${title}"]`);
const pay = (page: Page) => page.getByRole('button', { name: /^Pay ₦/ });
const receipt = (page: Page) =>
  expect(
    page.getByRole('heading', { level: 1, name: /got your tip\.$/ }),
  ).toBeVisible({ timeout: 30_000 });
const tipIdOf = (page: Page) => new URL(page.url()).pathname.split('/')[2]!;

async function fillCard(page: Page, number: string) {
  await box(page, 'Card number').getByLabel('Card number').fill(number);
  await box(page, 'Expiry date').getByLabel('Expiry date').fill('12 / 30');
  await box(page, 'Security code').getByLabel('Security code').fill('123');
}

/** From the creator's page to the payment page, open and ready, with the tip's token kept. */
async function toPayment(page: Page): Promise<string> {
  await posterOn(page.context());
  await page.goto(`/@${handle}`);
  await startTip(page);
  await page.waitForURL(/\/pay\/[^/?#]+$/);
  await at(page, 'form');
  await expect(pay(page)).toBeEnabled({ timeout: 20_000 });
  return tipIdOf(page);
}

async function chooseTransfer(page: Page, email = EMAIL) {
  await page.getByLabel('Email for this payment').fill(email);
  await page.getByRole('radio', { name: 'Bank transfer' }).check();
  await page.getByRole('button', { name: 'Show account details' }).click();
  await at(page, 'transfer');
  return page.locator('.pay-acc__num dt + dd').innerText();
}

/**
 * Everything the browser sends to TipMe (the pretend partner's own routes aside), and the payment's
 * secret, read from our API's answer. `check` says neither the secret nor the email went to us, and
 * neither is kept in the browser or in an address.
 */
function watched(page: Page) {
  const sent: string[] = [];
  const secrets = new Set<string>();
  page.on('request', (request) => {
    const url = request.url();
    if (url.includes('/v1/mock-provider/')) return;
    sent.push(
      [url, JSON.stringify(request.headers()), request.postData() ?? ''].join(
        ' ',
      ),
    );
  });
  page.on('response', async (response) => {
    if (
      response.request().method() !== 'POST' ||
      !/\/v1\/tips\/[^/]+\/payment$/.test(response.url())
    )
      return;
    const body = (await response.json().catch(() => null)) as {
      data?: { clientSecret?: string };
    } | null;
    if (body?.data?.clientSecret) secrets.add(body.data.clientSecret);
  });
  return async () => {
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
    for (const text of [...sent, kept])
      for (const hidden of [secret, EMAIL, encodeURIComponent(EMAIL)])
        expect(text).not.toContain(hidden);
  };
}

test('a card: the tip form, our page, then the receipt; the email and the secret never come to TipMe @alone', async ({
  page,
}) => {
  const check = watched(page);
  // Nobody is signed in, so no account is asked for.
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/v1/me/')) asked.push(request.url());
  });
  const tipId = await toPayment(page);
  await expect(page.getByLabel('Email for this payment')).toHaveValue('');
  await page.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(page, '4242 4242 4242 4242');
  await pay(page).click();
  await page.waitForURL(`**/tip/${tipId}`);
  await receipt(page);
  await check();
  expect(asked).toEqual([]);
  // Back never offers to pay again: the receipt took this page's place.
  await page.goto(`/pay/${tipId}`);
  await at(page, 'paid');
  await page.getByRole('link', { name: 'See your receipt' }).click();
  await receipt(page);
});

test('someone signed in to TipMe finds their email in the field; only the email goes along @alone', async ({
  page,
}, testInfo) => {
  const { email } = await signUpRecipient(page, testInfo);
  const tipId = await toPayment(page);
  const field = page.getByLabel('Email for this payment');
  await expect(field).toHaveValue(email);
  await expect(page.getByText('From your TipMe account.')).toBeVisible();
  // The partner's script runs here, so this page may not read the account itself.
  const read = await page.evaluate(
    (url) =>
      fetch(url, { credentials: 'include' }).then(
        () => 'read',
        () => 'refused',
      ),
    `${API_ORIGIN}/v1/me/account`,
  );
  expect(read).toBe('refused');
  await fillCard(page, '4242 4242 4242 4242');
  await pay(page).click();
  await page.waitForURL(`**/tip/${tipId}`);
  await receipt(page);
  expect(
    await page.evaluate(
      (id) => sessionStorage.getItem(`tipme.email.${id}`),
      tipId,
    ),
  ).toBeNull();
});

test('declined, then paid with another card on the same tip @alone', async ({
  page,
}) => {
  const tipId = await toPayment(page);
  await page.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(page, '4000 0000 0000 0002');
  await pay(page).click();
  await expect(page.getByText('This payment was declined')).toBeVisible();
  await expect(pay(page)).toBeEnabled({ timeout: 20_000 });
  await fillCard(page, '4242 4242 4242 4242');
  await pay(page).click();
  await page.waitForURL(`**/tip/${tipId}`);
  await receipt(page);
});

test('the bank asks for a code @alone', async ({ page }) => {
  const tipId = await toPayment(page);
  await page.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(page, '4000 0000 0000 3184');
  await pay(page).click();
  await at(page, 'step');
  const step = page.locator('.pay-box').frameLocator('iframe');
  await step.getByLabel('One-time code').fill('123456');
  await step.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(`**/tip/${tipId}`);
  await receipt(page);
});

test('a bank transfer opens the receipt by itself @alone', async ({ page }) => {
  const check = watched(page);
  const tipId = await toPayment(page);
  await chooseTransfer(page);
  await page.getByRole('button', { name: 'I’ve sent it' }).click();
  await at(page, 'sent');
  await page.waitForURL(`**/tip/${tipId}`, { timeout: 60_000 });
  await receipt(page);
  await check();
});

test('a reload during a transfer keeps the same account; paid in one tab, the other opens its receipt @alone', async ({
  page,
}) => {
  const tipId = await toPayment(page);
  const number = await chooseTransfer(page, 'tobi+never@example.com');
  await page.reload();
  await at(page, 'transfer');
  await expect(page.locator('.pay-acc__num dt + dd')).toHaveText(number);

  // The same payment in a second tab (which has the token, as a copied tab does), paid there by card.
  const token = await page.evaluate(
    (id) => sessionStorage.getItem(`tipme.token.${id}`),
    tipId,
  );
  const other = await page.context().newPage();
  await other.goto(`/pay/${tipId}#t=${token}`);
  await at(other, 'transfer');
  // The token has left the address bar.
  await expect.poll(() => new URL(other.url()).hash).toBe('');
  await other.getByRole('button', { name: 'Use another way to pay' }).click();
  await other
    .getByRole('button', { name: 'I haven’t sent it. Change' })
    .click();
  await at(other, 'form');
  await expect(pay(other)).toBeEnabled({ timeout: 20_000 });
  // A card whose bank asks for a code: its box must be back after the account details took its place.
  await fillCard(other, '4000 0000 0000 3184');
  await pay(other).click();
  await at(other, 'step');
  const step = other.locator('.pay-box').frameLocator('iframe');
  await step.getByLabel('One-time code').fill('123456');
  await step.getByRole('button', { name: 'Continue' }).click();
  await other.waitForURL(`**/tip/${tipId}`);
  await receipt(other);
  await page.bringToFront();
  await page.waitForURL(`**/tip/${tipId}`, { timeout: 60_000 });
  await receipt(page);
});

test('the script is blocked: the partner’s own page, then the same receipt @alone', async ({
  page,
}) => {
  await page.route('**/v1/mock-provider/browser/script.js', (route) =>
    route.abort('blockedbyclient'),
  );
  await posterOn(page.context());
  await page.goto(`/@${handle}`);
  await startTip(page);
  await page.waitForURL(/\/mock-checkout\//, { timeout: 30_000 });
  await page.getByRole('button', { name: /^Pay/ }).click();
  await page.waitForURL(/\/tip\//);
  await receipt(page);
});

test('a developer’s checkout: Continue, our page, the receipt and back to the site @alone', async ({
  page,
}) => {
  const id = await developerCheckout();
  await posterOn(page.context());
  await page.goto(`/checkout/${id}`);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.waitForURL(/\/pay\/[^/?#]+$/);
  const tipId = tipIdOf(page);
  await expect(page.getByText('Started on shop.example.com')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Back to shop.example.com' }),
  ).toHaveAttribute('href', `${RETURN}?checkout_id=${id}`);
  await expect(pay(page)).toBeEnabled({ timeout: 20_000 });
  await page.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(page, '4242 4242 4242 4242');
  await pay(page).click();
  await page.waitForURL(`**/tip/${tipId}`);
  await receipt(page);
  await expect(
    page.getByRole('main').getByRole('link', {
      name: 'Back to shop.example.com',
    }),
  ).toHaveAttribute('href', `${RETURN}?checkout_id=${id}`);
});

test('a tip button: the page it opens pays on our page too @alone', async ({
  page,
}) => {
  // Not the poster receipt: only today's receipt tells the button's site of a paid tip so far.
  await page.goto(`/embed/${handle}`);
  await page.evaluate(() => {
    const heard: unknown[] = [];
    Object.assign(window, { heard });
    window.addEventListener('message', (event) => heard.push(event.data));
  });
  const [opened] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: /tip/i }).first().click(),
  ]);
  await startTip(opened);
  await opened.waitForURL(/\/pay\/[^/?#]+$/);
  const tipId = tipIdOf(opened);
  await expect(pay(opened)).toBeEnabled({ timeout: 20_000 });
  await opened.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(opened, '4242 4242 4242 4242');
  await pay(opened).click();
  await opened.waitForURL(`**/tip/${tipId}`);
  await receipt(opened);
  // The site's button still hears of it: our page keeps the link between the two windows.
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { heard: unknown[] }).heard),
    )
    .toContainEqual(
      expect.objectContaining({ type: 'tipme:paid', amount: '200000' }),
    );
});

test('redesigned (public_redesign): the form, a decline, the same tip paid, and the site that opened it is told @alone', async ({
  page,
}) => {
  await redesignOn(page.context());
  await page.goto(`/embed/${handle}`);
  await page.evaluate(() => {
    const heard: unknown[] = [];
    Object.assign(window, { heard });
    window.addEventListener('message', (event) => heard.push(event.data));
  });
  const [opened] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: /tip/i }).first().click(),
  ]);
  const check = watched(opened);
  await startTip(opened);
  await opened.waitForURL(/\/pay\/[^/?#]+$/);
  const tipId = tipIdOf(opened);
  await expect(opened.locator('.pub[data-pub="pay"]')).toBeVisible();
  await expect(pay(opened)).toBeEnabled({ timeout: 20_000 });
  await opened.getByLabel('Email for this payment').fill(EMAIL);
  await fillCard(opened, '4000 0000 0000 0002');
  await pay(opened).click();
  await expect(opened.getByText('This payment was declined')).toBeVisible();
  await expect(pay(opened)).toBeEnabled({ timeout: 20_000 });
  await fillCard(opened, '4242 4242 4242 4242');
  await pay(opened).click();
  await opened.waitForURL(`**/tip/${tipId}`);
  await expect(
    opened.getByRole('heading', { level: 1, name: /has your tip$/ }),
  ).toBeVisible({ timeout: 30_000 });
  await check();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { heard: unknown[] }).heard),
    )
    .toContainEqual(
      expect.objectContaining({ type: 'tipme:paid', amount: '200000' }),
    );
});
