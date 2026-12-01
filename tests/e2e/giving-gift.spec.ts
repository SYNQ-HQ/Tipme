import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { giftsOf, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';

// TipMe Giving, Task 18 (spec §6.1): a gift end to end on the pretend provider (G-R21; the e2e stack
// runs PAYMENT_PROVIDER=mock with the `giving` switch on). A scanned code's link → category → amount
// → email → Give → the pretend checkout → the receipt, which reads pending until the server has read
// the payment back, then "Paid via TipMe for …". The organisation's dashboard lists it as a QR gift.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Review screenshots only when GIVING_SCREENS names a folder; never a baseline, never in CI. */
async function screen(page: Page, name: string) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: `${dir}/${name}-${width}.png`,
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const step = (page: Page, name: string) =>
  page.getByRole('main').getByRole('heading', { level: 2, name });

/** From the code's link to the summary: Offering, ₦5,000, an email for the receipt. */
async function toSummary(page: Page, slug: string, email: string) {
  await page.goto(`/give/${slug}?src=qr`);
  const main = page.getByRole('main');
  await main
    .getByRole('list', { name: 'Categories' })
    .getByRole('button', { name: 'Offering' })
    .click();
  await expect(step(page, 'How much would you like to give?')).toBeFocused();
  await main.getByText('₦5,000', { exact: true }).click();
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(step(page, 'Anything to add?')).toBeFocused();
  await main.getByLabel('Email for your receipt (optional)').fill(email);
  await main.getByRole('button', { name: 'Continue' }).click();
  await expect(step(page, 'Check your gift')).toBeFocused();
  return main;
}

/** Give, and wait for the pretend checkout of the gift that started. */
async function give(page: Page, main: ReturnType<Page['getByRole']>) {
  await main.getByRole('button', { name: 'Give ₦5,000' }).click();
  await page.waitForURL(/\/mock-checkout\/mock_gift_[0-9a-f-]{36}$/);
  const checkout = page.getByRole('main');
  await expect(
    checkout.getByText('A gift to Grace Assembly, via TipMe'),
  ).toBeVisible();
  return checkout;
}

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('scan → Offering → ₦5,000 → email → Give → pay by transfer → pending, then paid; the dashboard lists it from QR', async ({
      page,
      browser,
    }, testInfo) => {
      // The organisation's owner, signed in in a window of their own.
      const ownerWindow = await browser.newContext({ viewport });
      testInfo.setTimeout(testInfo.timeout + 30_000);
      const owner = await ownerWindow.newPage();
      const who = await signUpRecipient(owner, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const org = await seedOrganisation({ owner: userId });

      // The giver: a guest, nothing signed in.
      const main = await toSummary(page, org.slug, 'giver.example@example.com');
      const summary = main.getByTestId('give-summary');
      await expect(
        summary.getByText('Paying to Grace Assembly · Offering', {
          exact: true,
        }),
      ).toBeVisible();
      // No giver fee (none until O2), so no fee line (Task 19).
      await expect(summary.locator('dt')).toHaveText(['Amount', 'Total']);
      await expect(
        summary.getByRole('button', { name: 'Give ₦5,000' }),
      ).toBeEnabled();
      await expect(
        summary.getByText('Paying online opens here soon.'),
      ).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '1-summary');

      // The pretend checkout: bank transfer only, since TipMe takes nothing on a gift (G12).
      const checkout = await give(page, main);
      await expect(
        checkout.getByRole('button', { name: /^Pay by bank transfer/ }),
      ).toBeVisible();
      await expect(
        checkout.getByRole('button', { name: /^Pay by card/ }),
      ).toHaveCount(0);
      await expect(checkout.getByText('NGN 5,000.00')).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '2-pretend-checkout');

      const [gift] = await giftsOf(org.organisationId);
      expect(gift).toMatchObject({ status: 'pending', source: 'qr' });
      // Before paying, the receipt (opened from this tab's token, as a giver's second tab would) is
      // pending: the server hasn't read any payment back.
      const token = await page.evaluate(
        (id) => sessionStorage.getItem(`tipme.gift-token.${id}`),
        gift!.giftId,
      );
      expect(token).toBeTruthy();
      const waiting = await page.context().newPage();
      await waiting.goto(`/gift/${gift!.giftId}#t=${token}`);
      await expect(
        waiting.getByText(
          'We’re confirming your gift with our payment partner.',
        ),
      ).toBeVisible();
      await expect(
        waiting.getByText('Paid via TipMe for Grace Assembly'),
      ).toHaveCount(0);
      await expectAccessible(waiting);

      // Pay: back to the receipt, which says what the server read back.
      await checkout
        .getByRole('button', { name: /^Pay by bank transfer/ })
        .click();
      await page.waitForURL(new RegExp(`/gift/${gift!.giftId}$`));
      const receipt = page.getByRole('main');
      await expect(
        receipt.getByText('Paid via TipMe for Grace Assembly'),
      ).toBeVisible();
      await expect(receipt.getByText(gift!.reference)).toBeVisible();
      await expect(
        receipt.getByText('Confirmed', { exact: true }),
      ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '3-receipt-paid');
      // The receipt that was waiting turns paid too.
      await expect(
        waiting.getByText('Paid via TipMe for Grace Assembly'),
      ).toBeVisible();
      await waiting.close();
      expect((await giftsOf(org.organisationId))[0]).toMatchObject({
        status: 'successful',
        source: 'qr',
        method: 'bank_transfer',
      });

      // The organisation's dashboard: the gift, successful, from a QR code.
      await owner.goto(
        `/dashboard/giving/transactions?org=${org.organisationId}`,
      );
      const table = owner.getByRole('table', { name: 'Gifts, newest first' });
      const row = table
        .locator('tbody tr')
        .filter({ hasText: gift!.reference });
      await expect(row).toContainText('Successful');
      await row.getByRole('link', { name: gift!.reference }).click();
      const card = owner.locator('.giving-gift__card');
      await expect(card.getByText('QR code', { exact: true })).toBeVisible();
      await expect(
        card.getByText('Bank transfer', { exact: true }),
      ).toBeVisible();
      await expectAccessible(owner);
      await ownerWindow.close();
    });

    test('decline: the receipt says the gift didn’t go through', async ({
      page,
    }) => {
      const org = await seedOrganisation();
      const main = await toSummary(page, org.slug, 'giver.example@example.com');
      const checkout = await give(page, main);
      await checkout.getByRole('button', { name: /^Decline/ }).click();
      const [gift] = await giftsOf(org.organisationId);
      await page.waitForURL(new RegExp(`/gift/${gift!.giftId}$`));
      const receipt = page.getByRole('main');
      await expect(
        receipt.getByRole('heading', { name: 'This gift didn’t go through' }),
      ).toBeVisible();
      await expect(
        receipt.getByText('Paid via TipMe for Grace Assembly'),
      ).toHaveCount(0);
      await expect(
        receipt.getByRole('link', { name: 'Give to Grace Assembly again' }),
      ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '4-receipt-declined');
      expect((await giftsOf(org.organisationId))[0]?.status).toBe('failed');
    });
  });
}

// Final review B I1: Back from our payment partner's page may restore the summary from the
// back/forward cache, mid-"Opening our payment partner…". Playwright's Chromium reloads on goBack
// instead (a mark left on the window is gone), so the test does what such a restore does: the
// gift starts for real, its checkout address is swapped for one that goes nowhere (`javascript:`,
// so this page stays), then the browser fires `pageshow` with `persisted`. The Give button must be
// ready again, and a second tap is the same gift (its key is kept), never a second one.
test('restored from the back/forward cache, "Give ₦5,000" is ready to tap again', async ({
  page,
}) => {
  const org = await seedOrganisation();
  const main = await toSummary(page, org.slug, 'giver.example@example.com');
  await page.route('**/v1/gifts', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.checkoutUrl = 'javascript:void 0';
    await route.fulfill({ response, json: body });
  });
  const summary = main.getByTestId('give-summary');
  await summary.getByRole('button', { name: 'Give ₦5,000' }).click();
  await expect(
    summary.getByRole('button', { name: 'Opening our payment partner…' }),
  ).toBeDisabled();
  // The start answered (the checkout address went nowhere): the gift exists, still busy.
  await expect
    .poll(async () => (await giftsOf(org.organisationId)).length)
    .toBe(1);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  const again = summary.getByRole('button', { name: 'Give ₦5,000' });
  await expect(again).toBeEnabled();
  await expect(again).not.toHaveAttribute('aria-busy', 'true');
  await page.unroute('**/v1/gifts');
  await give(page, main);
  expect(await giftsOf(org.organisationId)).toHaveLength(1);
});

// Final review B minor 2: a refusal that can never succeed on retry doesn't say "try again". A
// category archived or hidden while the page was open takes the giver back to the categories,
// without it, to choose another.
test('a category closed while the page was open: back to the categories, choose another', async ({
  page,
}) => {
  const org = await seedOrganisation();
  const main = await toSummary(page, org.slug, 'giver.example@example.com');
  await page.route('**/v1/gifts', (route) =>
    route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'GIVING_CATEGORY_NOT_FOUND',
          message: 'Not found',
          reference: 'r',
        },
      }),
    }),
  );
  await main.getByRole('button', { name: 'Give ₦5,000' }).click();
  await expect(
    step(page, 'What would you like to give towards?'),
  ).toBeFocused();
  await expect(main.getByRole('alert')).toHaveText(
    'This is no longer open, and no money was taken. Choose another.',
  );
  const list = main.getByRole('list', { name: 'Categories' });
  await expect(list.getByRole('button', { name: 'Offering' })).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Tithe' })).toBeVisible();
  await expect(main).not.toContainText('Please try again');
  await expectAccessible(page);
  expect(await giftsOf(org.organisationId)).toHaveLength(0);
});

/**
 * Staff's largest gift (Task 16) for this test, put back after: settings are history, so "back" is a
 * newer row with what was in force before. @alone: it is one setting for every organisation.
 */
async function withMaximum(maxMinor: number, run: () => Promise<void>) {
  const [before] = await sql<{
    grace_days: number;
    max_gift_minor: string | null;
  }>(
    `SELECT grace_days, max_gift_minor FROM giving_settings
      WHERE effective_from <= now() ORDER BY effective_from DESC, created_at DESC LIMIT 1`,
  );
  const set = (grace: number, max: number | string | null, reason: string) =>
    sql(
      `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
       VALUES (gen_random_uuid(), $1, $2, '{registration_certificate,proof_of_authority}', now(), $3)`,
      [grace, max, reason],
    );
  await set(
    before?.grace_days ?? 14,
    maxMinor,
    'e2e: a largest gift for giving-gift.spec',
  );
  try {
    await run();
  } finally {
    await set(
      before?.grace_days ?? 14,
      before?.max_gift_minor ?? null,
      'e2e: the setting giving-gift.spec found, back in force',
    );
  }
}

test('@alone above the staff maximum: the form flags it, and the server refuses a page that predates it', async ({
  page,
}) => {
  // A page read before the maximum was set (cached, as a Sunday's is) still offers ₦5,000.
  const early = await seedOrganisation();
  const main = await toSummary(page, early.slug, '');
  await withMaximum(300_000, async () => {
    // The server checks again at the start (Task 16's setting, carried to Task 18): refused, nothing
    // started, and the giver reads why in plain words.
    await main.getByRole('button', { name: 'Give ₦5,000' }).click();
    const refusal = main.getByRole('alert');
    await expect(refusal).toContainText('Your gift hasn’t started');
    await expect(refusal).toContainText(
      'That gift is more than this organisation can take at once.',
    );
    await expect(
      main.getByRole('button', { name: 'Give ₦5,000' }),
    ).toBeEnabled();
    await expect(page).toHaveURL(new RegExp(`/give/${early.slug}`));
    expect(await giftsOf(early.organisationId)).toHaveLength(0);
    await expectAccessible(page);

    // A page read now knows the maximum: the typed amount is refused and flagged before any start.
    const late = await seedOrganisation();
    await page.goto(`/give/${late.slug}/offering`);
    const amount = page.getByRole('main');
    await amount.getByRole('textbox', { name: /other amount/i }).fill('5,000');
    await amount.getByRole('button', { name: 'Continue' }).click();
    await expect(amount.getByRole('alert')).toHaveText(
      'The largest gift is ₦3,000.',
    );
    // The field's flag names the limit too (shown with the error).
    await expect(amount.getByText('above ₦3,000')).toBeVisible();
    await expectAccessible(page);
    expect(await giftsOf(late.organisationId)).toHaveLength(0);
  });
});

/**
 * A kind-wide Giving fee waiver (Task 19) for this test, ended after: the table is append-only, so
 * "ended" is a newer row on the key with normal rules. @alone: it is one rule for every gift.
 */
async function withGivingWaiver(run: (ruleId: string) => Promise<void>) {
  const key = `scope = 'kind' AND kind = 'giving' AND fee = 'tip'`;
  const add = (payer: string, reason: string) =>
    sql<{ id: string }>(
      `INSERT INTO fee_waivers (id, scope, kind, fee, payer, starts_at, reason, created_at)
       SELECT gen_random_uuid(), 'kind', 'giving', 'tip', $1,
              GREATEST(clock_timestamp(), (SELECT max(starts_at) FROM fee_waivers WHERE ${key})),
              $2, clock_timestamp()
       RETURNING id`,
      [payer, reason],
    );
  const [rule] = await add(
    'tipme',
    'e2e: a Giving waiver for giving-gift.spec',
  );
  try {
    await run(rule!.id);
  } finally {
    await add('account', 'e2e: normal rules again after giving-gift.spec');
  }
}

test('@alone under a Giving fee waiver: no fee line, the giver pays the amount, the gift records the rule, bank transfer only', async ({
  page,
}) => {
  await withGivingWaiver(async (ruleId) => {
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      const org = await seedOrganisation();
      const main = await toSummary(page, org.slug, '');
      const summary = main.getByTestId('give-summary');
      // Amount and total only: TipMe paying the fee never shows the giver a fee line.
      await expect(summary.locator('dt')).toHaveText(['Amount', 'Total']);
      await expect(
        summary.getByRole('button', { name: 'Give ₦5,000' }),
      ).toBeEnabled();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, '5-summary-waived');
      const checkout = await give(page, main);
      await expect(
        checkout.getByRole('button', { name: /^Pay by card/ }),
      ).toHaveCount(0);
      await expect(checkout.getByText('NGN 5,000.00')).toBeVisible();
      const [gift] = await giftsOf(org.organisationId);
      const [row] = await sql<{ fee_waiver_id: string | null }>(
        `SELECT fee_waiver_id FROM giving_gifts WHERE id = $1`,
        [gift!.giftId],
      );
      expect(row?.fee_waiver_id).toBe(ruleId);
    }
  });
});
