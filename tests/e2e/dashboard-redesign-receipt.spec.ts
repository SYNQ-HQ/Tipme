import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { tipFromProfile } from '../shared/tip-flow';
import {
  allowClipboard,
  expectAccessible,
  readClipboard,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { answer, answerPost, receipt, view } from './receipt-fixtures';
import { lookIn } from './pub-looks';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The redesigned receipt (batch 5, approved 25 Dec 2026). One tip goes through the pretend checkout;
// every other state answers the receipt's status read here. What is read, and when a tip counts as
// paid, is today's (tip-receipt-poster.spec.ts, live-receipt.spec.ts, embed-message.spec.ts).

test.describe.configure({ timeout: 180_000 });

const LONG = 'Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi';
const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const link = (page: Page, name: string) => page.getByRole('link', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name });
const slip = (page: Page) => page.getByRole('region', { name: 'Your receipt' });
/** Any face at all, to squeeze or only drawn. */
const face = (page: Page) => page.locator('.pub .dr-heart');
const carry = (page: Page) => page.locator('.pub-carry');
const own = (page: Page) => link(page, 'Get your own page');
const open = async (
  page: Page,
  ...answers: Parameters<typeof answer> extends [Page, ...infer Rest]
    ? Rest
    : never
) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, ...answers);
  await page.goto(receipt(randomUUID()));
};

async function sound(page: Page, name: string) {
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words, name).not.toContain(partner);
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
  }
  const small = await page
    .locator('.pub :is(a, button):visible')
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

test('a real tip lands on the receipt, with a link that opens it again @mobile', async ({
  page,
  browser,
}, testInfo) => {
  // The new look is the supporter's here; the creator signs up on today's pages.
  await page.context().clearCookies();
  const { handle } = await signUpRecipient(page, testInfo);
  const context = await browser.newContext();
  await redesignOn(context);
  const guest = await context.newPage();
  await allowClipboard(guest);
  await guest.goto(`/@${handle}`);
  await tipFromProfile(guest);
  await expect(
    guest.getByRole('heading', { level: 1, name: /has your tip$/ }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(guest.locator('.pub[data-pub="receipt"]')).toBeVisible();
  await expect(guest.locator('header.site-header')).toBeHidden();
  await expect(face(guest)).toHaveCount(1);
  await expect(own(guest)).toHaveAttribute('href', '/sign-up');
  await expect(guest.getByRole('link', { name: /^Back to/ })).toHaveAttribute(
    'href',
    `/@${handle}`,
  );
  // The token left the address bar, and the copied link carries it.
  expect(new URL(guest.url()).hash).toBe('');
  await button(guest, 'Copy receipt link').click();
  await expect(button(guest, 'Receipt link copied')).toBeVisible();
  const again = await readClipboard(guest);
  expect(again).toMatch(/\/tip\/[^#]+#t=.+/);
  const other = await context.newPage();
  await other.goto(again);
  await expect(
    other.getByRole('heading', { level: 1, name: /has your tip$/ }),
  ).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test('it never looks paid before it is; one region says every change @mobile', async ({
  page,
}) => {
  await open(page, view('waiting'));
  const region = page.locator('[data-status-live]');
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await expect(carry(page)).not.toHaveAttribute('data-still');
  await expect(slip(page)).toHaveCount(0);
  await expect(own(page)).toBeHidden();
  await sound(page, 'waiting');
  const same = await region.elementHandle();
  for (const [state, title, faces] of [
    ['checking', 'Still checking', 1],
    ['collected', 'Your payment went through', 1],
    ['paid', 'Ada has your tip', 1],
  ] as const) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await answer(page, view(state));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(h1(page, title)).toBeVisible({ timeout: 15_000 });
    expect(await region.evaluate((el, old) => el === old, same)).toBe(true);
    await expect(face(page)).toHaveCount(faces);
    // Nothing new is known while it is checked: the heart stands still.
    if (state === 'checking')
      await expect(carry(page)).toHaveAttribute('data-still');
    if (state === 'paid') await expect(carry(page)).toHaveCount(0);
    await sound(page, state);
  }
});

test('declined, expired and refunded: the truth, the way on, and no face @mobile', async ({
  page,
}) => {
  await open(page, view('declined'));
  await expect(h1(page, 'This payment didn’t go through')).toBeVisible();
  await expect(page.getByText(/^Your tip to Ada wasn’t sent\./)).toBeVisible();
  await expect(link(page, 'Try again')).toHaveAttribute('href', '/@ada');
  await expect(face(page)).toHaveCount(0);
  await sound(page, 'declined');

  await open(page, view('cancelled'));
  await expect(h1(page, 'This tip expired')).toBeVisible();
  await expect(link(page, 'Start a new tip')).toHaveAttribute('href', '/@ada');
  await expect(face(page)).toHaveCount(0);

  await open(
    page,
    view('paid', {
      collectedByTipMe: true,
      refund: { refundedMinor: '475000' },
      thanks: { line: 'Thank you.', style: 'paper' },
    }),
  );
  await expect(h1(page, 'This tip was refunded')).toBeVisible();
  await expect(slip(page)).toContainText('16 Dec 2026, 14:05');
  await expect(page.getByTestId('receipt-refund')).toHaveText(
    /Refunded\s*TipMe’s fee is kept\s*₦4,750/,
  );
  await expect(page.getByText('Paid to TipMe for Ada Okafor')).toBeVisible();
  await expect(page.getByText('Thank you.')).toHaveCount(0);
  await expect(face(page)).toHaveCount(0);
  await sound(page, 'refunded');
});

test('offline, no answer, and taking too long: nothing is claimed', async ({
  page,
  context,
}) => {
  await open(page, view('waiting'), 503);
  await expect(page.locator('.pub').getByRole('alert')).toContainText(
    'Connection lost',
    {
      timeout: 15_000,
    },
  );
  await expect(carry(page)).toHaveAttribute('data-still');

  await open(page, view('waiting'));
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator('.pub').getByRole('alert')).toContainText(
    'You’re offline',
  );
  await expect(
    page.getByText('We’ll carry on when you’re back online.'),
  ).toBeVisible();
  await expect(carry(page)).toHaveAttribute('data-still');
  await context.setOffline(false);
  await expect(page.locator('.pub').getByRole('alert')).toHaveCount(0);

  await page.clock.install();
  await open(page, view('collected'));
  await expect(h1(page, 'Your payment went through')).toBeVisible();
  await page.clock.runFor(30 * 60_000);
  await expect(
    page.getByText(
      'This is taking longer than usual. You don’t need to pay again. Keep your receipt link and check back later.',
    ),
  ).toBeVisible();
  await sound(page, 'long');
  await button(page, 'Check again').click();
  await expect(button(page, 'Check again')).toHaveCount(0);
});

test('loading, can’t reach TipMe, half a link, and no such tip', async ({
  page,
}) => {
  await open(page, 'never');
  await expect(
    page.getByRole('status', { name: 'Loading your tip' }),
  ).toBeVisible();
  await sound(page, 'loading');

  await open(page, 503);
  await expect(h1(page, 'We can’t reach TipMe right now')).toBeVisible({
    timeout: 15_000,
  });
  await expect(face(page)).toHaveCount(0);
  await sound(page, 'unreachable');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, view('waiting'));
  await button(page, 'Check again').click();
  await expect(h1(page, 'Checking your payment')).toBeVisible();

  await page.goto(`/tip/${randomUUID()}`);
  await expect(h1(page, 'This receipt link is incomplete')).toBeVisible();
  await expect(link(page, 'Go to TipMe')).toHaveAttribute('href', '/');
  await sound(page, 'incomplete');

  await open(page, 404);
  await expect(h1(page, 'We couldn’t find this tip')).toBeVisible();
  await sound(page, 'not found');
});

const atWork = {
  businessNote: {
    open: true,
    written: false,
    person: 'Ada',
    business: 'Mama Put',
  },
};

test('a tip at a business may say what stood out, once', async ({ page }) => {
  await open(page, view('paid', atWork));
  await answerPost(page, 'business-note', 500);
  const note = page.getByRole('form', { name: 'Say what stood out' });
  await expect(note).toContainText('Ada and Mama Put will read it.');
  await sound(page, 'note');
  await button(page, 'Send note').click();
  await expect(note.getByRole('alert')).toHaveText(
    'Choose what stood out, or write a few words.',
  );
  await note.getByLabel('A few words').fill('Call me on 08012345678');
  await button(page, 'Send note').click();
  await expect(note.getByRole('alert')).toHaveText(
    'Links, emails and phone numbers can’t be sent.',
  );
  await note.getByLabel('A few words').fill('Remembered my order.');
  await expect(note).toContainText('20 of 280');
  await button(page, 'Friendly').click();
  await expect(button(page, 'Friendly')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await button(page, 'Send note').click();
  await expect(note.getByRole('alert')).toContainText(
    'Your note wasn’t sent. Check your connection and try again. Your tip is unchanged.',
  );
  await page.unroute('**/v1/tips/*/business-note');
  await answerPost(page, 'business-note', 204);
  await button(page, 'Send note').click();
  await expect(page.getByRole('heading', { name: 'Note sent' })).toBeVisible();
  await sound(page, 'note sent');

  await open(page, view('paid', atWork));
  await button(page, 'Skip').click();
  await expect(note).toHaveCount(0);
  await expect(slip(page)).toBeVisible();
});

test('someone recognised can stop it, and forget their tips here', async ({
  page,
}) => {
  const tipId = randomUUID();
  await page.addInitScript((id) => {
    sessionStorage.setItem(
      `tipme.pending.${id}`,
      JSON.stringify({ optIn: true, handle: 'ada' }),
    );
  }, tipId);
  await answer(page, view('paid', { recognised: true }));
  await answerPost(page, 'recognition/stop', 500);
  await page.goto(receipt(tipId));
  const choices = page.getByRole('region', { name: 'Your choices' });
  await expect(choices).toContainText('Ada can recognise you next time.');
  await sound(page, 'recognised');
  await button(page, 'Stop Ada recognising me').click();
  await expect(choices.getByRole('alert')).toHaveText(
    'We couldn’t stop it just now. Nothing changed. Please try again.',
  );
  await page.unroute('**/v1/tips/*/recognition/stop');
  await answerPost(page, 'recognition/stop', 204);
  await button(page, 'Stop Ada recognising me').click();
  await expect(
    page.getByText('Ada won’t see your tips together any more.'),
  ).toBeFocused();
  await button(page, 'Forget my tips on this phone').click();
  await expect(
    page.getByText('This phone no longer remembers your tips.'),
  ).toBeVisible();
  await expect(button(page, 'Forget my tips on this phone')).toHaveCount(0);
});

test('a tip started on another site goes back there', async ({ page }) => {
  const from = { returnHost: 'shop.example.com' };
  const back = 'https://shop.example.com/done?checkout_id=chk_1';
  await open(page, view('waiting', from));
  await expect(
    page.getByText(/^A link back to shop\.example\.com appears here once/),
  ).toBeVisible();
  await open(
    page,
    view('paid', {
      ...from,
      returnUrl: back,
      appFee: { appName: 'Shop', feeMinor: '25000', paidMinor: '525000' },
    }),
  );
  await expect(link(page, 'Back to shop.example.com')).toHaveAttribute(
    'href',
    back,
  );
  await expect(link(page, 'Back to Ada’s page')).toHaveCount(0);
  await expect(slip(page)).toContainText('₦5,250');
  await sound(page, 'site');
  await open(page, view('declined', { ...from, returnUrl: back }));
  await expect(
    page.getByText(/go back to shop\.example\.com and start a new tip\.$/),
  ).toBeVisible();
  await expect(link(page, 'Try again')).toHaveCount(0);
  await expect(link(page, 'Back to shop.example.com')).toBeVisible();
});

test('a long name and a big amount fit, dark too', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const big = {
    recipient: { handle: 'ada', displayName: LONG },
    amountMinor: '123456700',
    ...atWork,
  };
  await open(page, view('waiting', big));
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await sound(page, 'long, waiting');
  await open(
    page,
    view('paid', {
      ...big,
      thanks: {
        line: 'Thank you so much. You have no idea how much this helps the girls and me this season.',
        style: 'night',
        signature: 'Oluwadamilola',
      },
    }),
  );
  await expect(h1(page, 'Oluwadamilola has your tip')).toBeVisible();
  await sound(page, 'long, paid');
});

// Owner, 25 Dec 2026: the creator's page style, lilac for a creator on Classic, and the date again.
const styled = async (page: Page, look: unknown) =>
  page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ status: 200, json: { data: look } }),
  );
const LILAC = 'rgb(231, 219, 255)';
const LINEN = 'rgb(246, 241, 232)';
const wears = (page: Page, look: string) =>
  expect(page.locator('[data-receipt]')).toHaveAttribute('data-look', look);

test('a paid receipt says when, in Lagos; one still being checked has no date', async ({
  page,
}) => {
  await open(page, view('paid'));
  await expect(slip(page).getByRole('definition').nth(2)).toHaveText(
    '16 Dec 2026, 14:05',
  );
  await wears(page, 'lilac');
  await open(page, view('waiting'));
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await expect(page.locator('.pub dt', { hasText: 'Date' })).toHaveCount(0);
});

test('in the creator’s style: waiting, paid with each thank-you, and dark @mobile', async ({
  page,
}) => {
  const html = page.locator('html');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, view('waiting'));
  await styled(page, lookIn('linen'));
  await page.goto(receipt(randomUUID()));
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await wears(page, 'linen');
  await expect(html).toHaveCSS('background-color', LINEN);
  await sound(page, 'linen, waiting');
  for (const style of ['paper', 'violet', 'night']) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await styled(page, lookIn('linen'));
    await answer(
      page,
      view('paid', {
        thanks: { line: 'Thank you.', style, signature: 'Ada' },
      }),
    );
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada has your tip')).toHaveCSS(
      'font-family',
      /Studio (?!Inter)/,
    );
    await sound(page, `linen, ${style}`);
    await page.emulateMedia({ colorScheme: 'dark' });
    await sound(page, `linen, ${style}, dark`);
    await page.emulateMedia({ colorScheme: 'light' });
  }
});

test('a tip made at a business stays lilac', async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await styled(page, lookIn('linen'));
  await answer(page, view('paid', atWork));
  await page.goto(receipt(randomUUID()));
  await expect(h1(page, 'Ada has your tip')).toBeVisible();
  await wears(page, 'lilac');
  await expect(page.locator('html')).toHaveCSS('background-color', LILAC);
});

test('the style a creator really published reaches their receipt, and leaves with it', async ({
  page,
  browser,
}, testInfo) => {
  await page.context().clearCookies();
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [handle],
  );
  const studio = `${API_ORIGIN}/v1/me/studio`;
  const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };
  const rev = async (response: { json(): Promise<unknown> }) =>
    ((await response.json()) as { data: { rev: number } }).data.rev;
  const saved = await page.request.put(`${studio}/draft`, {
    headers,
    data: {
      rev: await rev(await page.request.get(studio)),
      draft: {
        v: 2,
        style: 'linen',
        accent: null,
        mode: 'light',
        cover: 'yours',
        blocks: [
          { id: 'e2eblk01', kind: 'text', variant: 'heading', text: 'Hello' },
        ],
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const published = await page.request.post(`${studio}/publish`, {
    headers,
    data: { rev: await rev(saved) },
  });
  expect(published.status(), await published.text()).toBe(200);

  const context = await browser.newContext();
  await redesignOn(context);
  const guest = await context.newPage();
  await expect(async () => {
    await guest.unrouteAll({ behavior: 'ignoreErrors' });
    await answer(
      guest,
      view('paid', { recipient: { handle, displayName: 'Ada Okafor' } }),
    );
    await guest.goto(receipt(randomUUID()));
    await expect(guest.locator('[data-receipt]')).toHaveAttribute(
      'data-look',
      'linen',
      { timeout: 3000 },
    );
  }).toPass({ timeout: 60_000 });
  await expect(guest.locator('html')).toHaveCSS('background-color', LINEN);
  // Next keeps the receipt behind the page it leads to: its style must not follow.
  await guest.getByRole('link', { name: 'Get your own page' }).click();
  await guest.waitForURL('**/sign-up**');
  await expect(guest.locator('html')).toHaveCSS(
    'background-color',
    'rgb(122, 50, 249)',
  );
  await context.close();
});

test('with the switch off, the receipt is today’s', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await open(page, view('paid'));
  await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
