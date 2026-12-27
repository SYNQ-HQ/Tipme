import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bankNameIs,
  chooseBank,
  freshNumber,
  withPartnerRedis,
} from './bank-fixtures';
import {
  expectAccessible,
  fitsViewport,
  signUpRecipient,
  tipAsVisitor,
} from './helpers';
import { secondOwner } from './ops-helpers';
import { API_ORIGIN, E2E_REDIS_URL, LANE, WEB_ORIGIN, stackEnv } from './stack';
import { tipFromProfile } from '../shared/tip-flow';

/*
 * You collect (plan Task 14, spec §2 and §10): what a recipient on `collect` and their supporters
 * see. The `you_collect` switch stays off on this stack, so every sign-up here is undecided
 * (direct); a test puts its own page on `collect` in the lane's database, as a sign-up with the
 * switch on would. Everything after that is the real API on the pretend payment partner.
 */

// The spec's words (§10), as a reader sees them. COLLECT_COPY is checked against the spec in
// apps/web/test/collect-copy.test.mjs; these are what the browser must show.
const COPY = {
  // The Home to-do that replaces the passive noBank line while no bank is saved.
  todo: 'Add your bank account',
  noBank:
    'You can take tips now. Add your bank account when you want to withdraw.',
  kept: 'Kept for you until you add your bank account.',
  addBank: 'Add bank account',
  ownName: 'Use a bank account in your own name.',
  checking: 'We’re checking your details. This usually takes a few minutes.',
  manual: 'We’re checking this by hand. We’ll tell you when it’s done.',
  mismatch:
    // The owner's wording (22 Nov), now spec §10's.
    'This account isn’t in your name. Use one that is.',
  verified:
    'You’re all set. Your tips are arriving, and you can withdraw them once they’re ready.',
  paused:
    'Your page has paused tips. Add your bank account to start taking tips again.',
  // The one line under the total (flow fixes #9).
  nothingReady: 'Nothing ready to withdraw yet',
  // A first tip is inside the no-wait allowance, so no wait line (spec §4.6); the daily limit is said.
  waitLine: /^Your first ₦[\d,]+ in tips arrives straight away\./,
  daily: 'You can withdraw up to ₦200,000 a day.',
} as const;

// A route stub still running when a test ends (its page or a visitor's context closing) must not
// fail the test with "Response has been disposed" (re-review 2 R2-M2).
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

const VIEWPORTS = [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1440, height: 900 }],
] as const;

async function database() {
  const { openTestDatabase } =
    await import('../../packages/database/dist/test-support.js');
  return openTestDatabase();
}

/** Puts this handle's page on You collect, as a sign-up with the switch on does. Returns its id. */
async function putOnCollect(handle: string): Promise<string> {
  const db = await database();
  try {
    const { rows } = await db.pool.query<{ id: string }>(
      `UPDATE profiles SET collection_mode = 'collect'
        WHERE handle_lower = $1 RETURNING id`,
      [handle.toLowerCase()],
    );
    expect(rows).toHaveLength(1);
    return rows[0]!.id;
  } finally {
    await db.close();
  }
}

async function collectionModeOf(handle: string): Promise<string | null> {
  const db = await database();
  try {
    const { rows } = await db.pool.query<{ mode: string | null }>(
      `SELECT collection_mode AS mode FROM profiles WHERE handle_lower = $1`,
      [handle.toLowerCase()],
    );
    return rows[0]?.mode ?? null;
  } finally {
    await db.close();
  }
}

/**
 * The pretend partner's next answer for this recipient's bank (the mock's markCollectAnswer): its
 * account reference is the profile id, as the pretend partner has no accounts.
 */
async function partnerAnswers(
  profileId: string,
  answer: 'destination-rejected' | 'destination-pending-review',
) {
  await withPartnerRedis((redis) =>
    redis.set(
      `mockprovider:${LANE.queuePrefix}:collect-answer:${profileId}`,
      answer,
    ),
  );
}

const hintOf = (email: string) => {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

/**
 * The newest bank-account code email to this address, once it has arrived. `notBefore`: codes
 * already used, so a second add waits for its own email.
 */
async function bankCode(page: Page, email: string, notBefore: string[] = []) {
  const inbox = await page.context().newPage();
  try {
    let found = '';
    await expect(async () => {
      await inbox.goto('/dev/inbox');
      await expect(inbox.getByRole('article').first()).toBeVisible();
      const mails = await inbox
        .getByRole('article')
        .filter({ hasText: hintOf(email) })
        .filter({ hasText: 'Confirm your TipMe bank account' })
        .allTextContents();
      found = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
      expect(found).not.toBe('');
      expect(notBefore).not.toContain(found);
    }).toPass({ timeout: 20_000 });
    return found;
  } finally {
    await inbox.close();
  }
}

/** A new recipient whose page is live and on You collect, on their Withdraw page. */
async function collectRecipient(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  const who = await signUpRecipient(page, testInfo);
  const profileId = await putOnCollect(who.handle);
  return { ...who, profileId };
}

/** The add-bank-details form on Withdraw. */
const bankForm = (page: Page) =>
  page.getByRole('region', { name: COPY.addBank });

const BANK = 'Pretend Guaranty Bank';

/** The phone's Bank field is a button that opens a full-screen sheet; a desktop's is a combobox. */
const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 640;

async function pickBank(page: Page, form: Locator) {
  if (!onPhone(page)) return chooseBank(form, 'guaranty', BANK);
  await form.getByRole('button', { name: /^Bank/ }).click();
  const sheet = form.getByRole('dialog', { name: 'Choose your bank' });
  await sheet
    .getByRole('combobox', { name: 'Search your bank' })
    .fill('guaranty');
  await sheet.getByRole('option', { name: BANK, exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(
    form.getByRole('button', { name: /^Bank/ }),
  ).toHaveAccessibleName(`Bank ${BANK}`);
}

/** A legal name as the person types it. */
type Person = { first: string; last: string };
const ADA: Person = { first: 'Ada', last: 'Okafor' };
const TOBI: Person = { first: 'Tobi', last: 'Adeyemi' };

/** A name as a bank writes it: upper case, first name then last. */
const asBankHasIt = (who: Person) => `${who.first} ${who.last}`.toUpperCase();

/**
 * Fills the details step and asks for the bank's name. `bankHas`: the name the pretend partner's
 * bank holds for the number, scripted first (by default the typed name, so TipMe's check passes).
 * Returns the account number.
 */
async function enterDetails(
  page: Page,
  form: Locator,
  accountNumber = freshNumber(),
  who: Person = ADA,
  bankHas = asBankHasIt(who),
) {
  await bankNameIs(accountNumber, bankHas);
  await form.getByLabel('First name').fill(who.first);
  await form.getByLabel('Last name').fill(who.last);
  await pickBank(page, form);
  await form.getByLabel('Account number').fill(accountNumber);
  await form.getByRole('button', { name: 'Continue' }).click();
  return accountNumber;
}

/** From "Is this you?" to the code step, and the code from the inbox entered. */
async function confirmAndEnterCode(
  page: Page,
  form: Locator,
  email: string,
  bankHas = asBankHasIt(ADA),
) {
  await expect(form.getByText(`Is this you? ${bankHas}`)).toBeVisible();
  await form.getByRole('button', { name: 'Confirm' }).click();
  const code = form.getByLabel('6-digit code');
  await expect(code).toBeVisible();
  await code.fill(await bankCode(page, email));
}

/** The words as they show (the form also says them in a screen-reader-only live line). */
const shownTo = (form: Locator, words: string) =>
  form.locator(':not(.sr-only)').filter({ hasText: words }).last();

/** Types the bank's name into a Bank search, moves to its option and presses Enter on it. */
async function chooseByKeys(page: Page, search: Locator) {
  await page.keyboard.type('guaranty');
  const option = page.getByRole('option', { name: BANK, exact: true });
  const optionId = (await option.getAttribute('id')) ?? '';
  await expect(async () => {
    if ((await search.getAttribute('aria-activedescendant')) !== optionId)
      await page.keyboard.press('ArrowDown');
    await expect(search).toHaveAttribute('aria-activedescendant', optionId, {
      timeout: 200,
    });
  }).toPass({ timeout: 5_000 });
  await page.keyboard.press('Enter');
}

for (const [label, viewport] of VIEWPORTS) {
  test.describe(`${label}`, () => {
    test.use({ viewport });

    test('a new collect recipient sees the add-bank to-do (not the passive line), and the kept-for-you note after a tip', async ({
      page,
      browser,
    }, testInfo) => {
      const { handle } = await collectRecipient(page, testInfo);

      await page.goto('/dashboard');
      const main = page.getByRole('main');
      await expect(main.getByText(COPY.todo, { exact: true })).toBeVisible();
      // One prompt: the passive line is replaced by the to-do, which leads to Withdraw.
      await expect(main.getByText(COPY.noBank)).toHaveCount(0);
      // On a phone it sits under the greeting, wider it is in Reminders: one place either way.
      // (Home's pill may show the same link too; every one of them goes to Withdraw.)
      await expect(
        main
          .getByRole('link', { name: 'Add bank account', exact: true })
          .first(),
      ).toHaveAttribute('href', '/dashboard/withdraw');

      await tipAsVisitor(browser, handle);
      await page.goto('/dashboard');
      const balance = main.getByRole('region', { name: 'Your balance' });
      await expect(balance.getByTestId('kept')).toContainText(COPY.kept);
      // The tip's share is in the balance, and none of it is ready to withdraw.
      await expect(balance.getByTestId('balance')).not.toHaveText('₦0');
      await expect(balance.getByTestId('ready-line')).toHaveText(
        COPY.nothingReady,
      );
      await expect(main.getByText(COPY.todo, { exact: true })).toBeVisible();

      await page.goto('/dashboard/earnings');
      await expect(page.getByRole('main').getByTestId('kept')).toContainText(
        COPY.kept,
      );
      expect(await fitsViewport(page)).toBe(true);
    });

    test('money on hold for a refund is in the one total, and Withdraw lists it as On hold (flow fixes #9)', async ({
      page,
      browser,
    }, testInfo) => {
      const { handle } = await collectRecipient(page, testInfo);
      await tipAsVisitor(browser, handle);
      // ₦3,000 of what TipMe holds for them is held for a refund of one of their tips.
      await page.route('**/v1/me/dashboard', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: { data: { ...body.data, refundHeldMinor: '300000' } },
        });
      });
      await page.goto('/dashboard');
      const main = page.getByRole('main');
      const balance = main.getByRole('region', { name: 'Your balance' });
      await expect(balance.getByTestId('kept')).toContainText(COPY.kept);
      await expect(balance.getByTestId('ready-line')).toHaveText(
        COPY.nothingReady,
      );
      // No note of its own any more: it is part of the one total.
      await expect(main.getByTestId('refund-held-note')).toHaveCount(0);
      await expect(main).not.toContainText('held while a refund');
      expect(await fitsViewport(page)).toBe(true);

      await page.goto('/dashboard/withdraw');
      const onHold = main
        .getByTestId('money-parts')
        .locator('[data-part="on_hold"]');
      await expect(onHold).toContainText('On hold');
      await expect(onHold).toContainText('₦3,000');
      await expect(main.getByTestId('ready-line')).toHaveText(
        COPY.nothingReady,
      );
      expect(await fitsViewport(page)).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`${label}-30-withdraw-on-hold.png`),
        fullPage: label === 'desktop',
      });
    });

    test('adding bank account: confirm the name, see checking, then all set', async ({
      page,
    }, testInfo) => {
      const { email } = await collectRecipient(page, testInfo);
      await page.goto('/dashboard/withdraw');
      const form = bankForm(page);
      await expect(form.getByText(COPY.ownName)).toBeVisible();
      // The owner's words (22 Nov): said once, plainly.
      await expect(
        form.getByText('Use the name on your bank account.', { exact: true }),
      ).toBeVisible();
      await expect(form).not.toContainText('as your bank has it');
      // Each field's error is as plain.
      await form.getByRole('button', { name: 'Continue' }).click();
      await expect(form.getByLabel('First name')).toHaveAccessibleDescription(
        'Enter your first name.',
      );
      await expect(form.getByLabel('Last name')).toHaveAccessibleDescription(
        'Enter your last name.',
      );

      const accountNumber = await enterDetails(page, form);
      await confirmAndEnterCode(page, form, email);

      // Hold the partner's answer, so the in-between state can be seen.
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/v1/me/collect/bank', async (route) => {
        await held;
        await route.continue();
      });
      await form.getByRole('button', { name: 'Add bank account' }).click();
      await expect(
        page.getByRole('main').getByText(COPY.checking),
      ).toBeVisible();
      release();

      const main = page.getByRole('main');
      await expect(main.getByText(COPY.verified)).toBeVisible();
      // Nothing to withdraw and nothing arriving (owner, 23 Nov 2026): the total's one line says
      // it, with no amount field, no Withdraw key and no first-withdrawal cap for money that isn't
      // there.
      await expect(main.getByTestId('ready-line')).toHaveText(
        COPY.nothingReady,
      );
      await expect(page.getByLabel('Amount (NGN)')).toHaveCount(0);
      await expect(
        main.getByText(/Your first withdrawal can be up to/),
      ).toHaveCount(0);
      await expect(bankForm(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(accountNumber);
      await expect(page.locator('body')).not.toContainText(/bachs/i);
      expect(await fitsViewport(page)).toBe(true);
    });

    test('verified with tips on their way: Withdraw says how much, where it can go and the daily limit, with no Withdraw key', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      const { email, handle } = await collectRecipient(page, testInfo);
      await tipAsVisitor(browser, handle);
      await page.goto('/dashboard/withdraw');
      const form = bankForm(page);
      await enterDetails(page, form);
      await confirmAndEnterCode(page, form, email);
      await form.getByRole('button', { name: 'Add bank account' }).click();
      const main = page.getByRole('main');
      await expect(main.getByText(COPY.verified)).toBeVisible();

      // A fresh visit: the tip's share waits the new-account delay (24 hours at the defaults).
      // The amount is said once, with when it can go; the bank is where withdrawals go, never where
      // the money is going now (it reaches their own account first, ADR-0016).
      await page.goto('/dashboard/withdraw');
      // The one total on top (flow fixes #9), its line, and the share listed as Arriving.
      await expect(
        main.getByRole('heading', { name: 'Your balance' }),
      ).toBeVisible();
      await expect(main.getByTestId('withdraw-total')).toHaveText(
        /^₦[\d,]+(\.\d\d)?$/,
      );
      await expect(main.getByTestId('ready-line')).toHaveText(
        COPY.nothingReady,
      );
      await expect(
        main.getByTestId('money-parts').locator('[data-part="arriving"]'),
      ).toContainText('Arriving');
      await expect(
        main.getByText('You can withdraw it once it arrives.', { exact: true }),
      ).toBeVisible();
      await expect(
        main.getByText(/^Withdrawals go to .+ ••6789$/),
      ).toBeVisible();
      await expect(main.getByRole('link', { name: 'Change' })).toHaveAttribute(
        'href',
        '/dashboard/settings#get-paid',
      );
      await expect(main.getByText(COPY.waitLine)).toHaveCount(0);
      await expect(
        main
          .getByRole('region', { name: 'New accounts' })
          .getByText(COPY.daily),
      ).toBeVisible();
      await expect(main).not.toContainText(/is on its way to|To .+ ••6789/);
      // No Withdraw key, and nothing that would only be refused.
      await expect(page.getByLabel('Amount (NGN)')).toHaveCount(0);
      await expect(main.getByRole('button', { name: /^Withdraw/ })).toHaveCount(
        0,
      );
      await expect(
        main.getByText(/Your first withdrawal can be up to/),
      ).toHaveCount(0);
      await expect(
        main.getByRole('region', { name: 'Your withdrawals' }),
      ).toBeVisible();
      await expect(page.locator('body')).not.toContainText(/bachs/i);
      expect(await fitsViewport(page)).toBe(true);
      await expectAccessible(page);
      await page.screenshot({
        path: testInfo.outputPath(`${label}-50-withdraw-on-its-way.png`),
        fullPage: label === 'desktop',
      });
    });

    // Phone only: desktop repeats it (the same screens are checked at desktop by the fresh-state and add-form tests).
    if (label === 'phone') {
      test('a name mismatch says so and keeps nothing', async ({
        page,
      }, testInfo) => {
        const { email, profileId } = await collectRecipient(page, testInfo);
        await page.goto('/dashboard/withdraw');
        const form = bankForm(page);
        // An account the bank has no name for (the pretend partner: one ending 0000), in the owner's
        // words (22 Nov), at the field.
        await enterDetails(page, form, '0123450000');
        await expect(
          form.getByLabel('Account number'),
        ).toHaveAccessibleDescription(
          'We couldn’t find this account. Check the bank and account number.',
        );
        // The lookup, held so its busy line can be read.
        let release = () => {};
        const held = new Promise<void>((resolve) => (release = resolve));
        await page.route('**/v1/me/collect/bank/lookup', async (route) => {
          await held;
          await route.continue();
        });
        // Their own name at the bank, so it is the partner that refuses, after TipMe's check.
        const own = freshNumber();
        await bankNameIs(own, asBankHasIt(ADA));
        await form.getByLabel('Account number').fill(own);
        await form.getByRole('button', { name: 'Continue' }).click();
        await expect(form.getByText('Finding your account…')).toBeVisible();
        release();
        await expect(form.getByText('Is this you? ADA OKAFOR')).toBeVisible();
        await page.unroute('**/v1/me/collect/bank/lookup');
        await confirmAndEnterCode(page, form, email);
        await partnerAnswers(profileId, 'destination-rejected');
        await form.getByRole('button', { name: 'Add bank account' }).click();

        // The words are at the field, tied to it.
        const number = form.getByLabel('Account number');
        await expect(number).toHaveAttribute('aria-invalid', 'true');
        await expect(number).toHaveAccessibleDescription(
          new RegExp(COPY.mismatch.replace(/[.?]/g, '\\$&')),
        );
        await expect(
          page.getByRole('main').getByText(COPY.verified),
        ).toHaveCount(0);

        // Nothing was saved: no bank, and the form again after a reload.
        const status = await page.request.get(`${API_ORIGIN}/v1/me/collect`);
        expect(status.ok()).toBe(true);
        expect((await status.json()).data.bank).toBeNull();
        await page.reload();
        await expect(bankForm(page).getByLabel('Account number')).toHaveValue(
          '',
        );
      });
    }

    // Phone only: desktop repeats it (the same screens are checked at desktop by the fresh-state and add-form tests).
    if (label === 'phone') {
      test('manual review shows the by-hand message', async ({
        page,
      }, testInfo) => {
        const { email, profileId } = await collectRecipient(page, testInfo);
        await page.goto('/dashboard/withdraw');
        const form = bankForm(page);
        await enterDetails(page, form);
        await confirmAndEnterCode(page, form, email);
        await partnerAnswers(profileId, 'destination-pending-review');
        await form.getByRole('button', { name: 'Add bank account' }).click();

        const main = page.getByRole('main');
        await expect(main.getByText(COPY.manual)).toBeVisible();
        await page.reload();
        await expect(main.getByText(COPY.manual)).toBeVisible();
        await expect(main.getByText(COPY.verified)).toHaveCount(0);
      });
    }

    test('a paused page tells the supporter only that they can’t take tips right now', async ({
      page,
      browser,
    }, testInfo) => {
      const { handle } = await collectRecipient(page, testInfo);
      const said = `${handle} can’t take tips right now. Please try again later.`;

      // The recipient: the dashboard banner (the pause is the API's; held here, as reaching the
      // holding cap takes ₦50,000 or 30 days).
      await page.route('**/v1/me/events**', (route) =>
        route.fulfill({ status: 204 }),
      );
      await page.route('**/v1/me/collect', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: {
            data: { ...body.data, paused: true, pausedReason: 'days' },
          },
        });
      });
      // As production says it (S4): the payment-account read every page makes carries the pause.
      await page.route('**/v1/me/payment-account', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: { data: { ...body.data, paused: true, bank: false } },
        });
      });
      await page.goto('/dashboard');
      const banner = page.getByRole('main').getByText(COPY.paused);
      await expect(banner).toBeVisible();
      // One prompt on Home: the banner, never the paused to-do as well.
      await expect(page.getByText(COPY.paused)).toHaveCount(1);
      await expect(page.getByRole('main').getByText(COPY.noBank)).toHaveCount(
        0,
      );
      // Withdraw says it too, above the add-bank-details form, once.
      await page.goto('/dashboard/withdraw');
      await expect(page.getByRole('main').getByText(COPY.paused)).toBeVisible();
      await expect(page.getByText(COPY.paused)).toHaveCount(1);
      await expect(bankForm(page)).toBeVisible();
      // Every other page: the paused to-do, leading to Withdraw.
      await page.goto('/dashboard/tips');
      await expect(page.getByText(COPY.paused)).toHaveCount(1);
      await expect(
        page.getByRole('link', { name: 'Add bank account' }).first(),
      ).toHaveAttribute('href', '/dashboard/withdraw');

      // The supporter: refused before paying, at the quote, with no reason and no amount.
      const context = await browser.newContext({ viewport });
      const supporter = await context.newPage();
      await supporter.route('**/v1/tip-quotes', (route) =>
        route.fulfill({
          status: 409,
          json: {
            error: {
              code: 'PAGE_PAUSED',
              message:
                'This page can’t take tips right now. Please try again later.',
            },
          },
        }),
      );
      await supporter.goto(`/@${handle}`);
      await supporter.getByRole('radio', { name: '2,000 NGN' }).click();
      await supporter.getByRole('button', { name: /^Tip ₦/ }).click();
      const form = supporter.locator('form').filter({ hasText: said });
      await expect(shownTo(form, said)).toBeVisible();
      await expect(form).not.toContainText(
        /cap|limit|50,000|days|bank|paused/i,
      );
      expect(supporter.url()).not.toMatch(/mock-checkout/);

      // And at the intent, if the page paused after the quote: the same words, nothing charged.
      await supporter.unroute('**/v1/tip-quotes');
      await supporter.route('**/v1/tip-intents', (route) =>
        route.fulfill({
          status: 409,
          json: {
            error: {
              code: 'PAGE_PAUSED',
              message:
                'This page can’t take tips right now. Please try again later.',
            },
          },
        }),
      );
      await supporter.reload();
      await supporter.getByRole('radio', { name: '2,000 NGN' }).click();
      await supporter.getByRole('button', { name: /^Tip ₦/ }).click();
      await expect(shownTo(form, said)).toBeVisible();
      expect(supporter.url()).not.toMatch(/mock-checkout/);
      await context.close();
    });

    test('the receipt says Paid to TipMe for the person on a collect tip, and is unchanged on a direct tip', async ({
      page,
      browser,
    }, testInfo) => {
      const { handle } = await collectRecipient(page, testInfo);
      const context = await browser.newContext({ viewport });
      const supporter = await context.newPage();
      await supporter.goto(`/@${handle}`);
      await tipFromProfile(supporter);
      const receipt = supporter.getByRole('region', { name: 'Your receipt' });
      await expect(receipt).toBeVisible({ timeout: 30_000 });
      await expect(
        receipt.getByText(`Paid to TipMe for ${handle}`),
      ).toBeVisible();
      await expect(receipt).not.toContainText('passes your tip on');

      // A direct page (the switch is off: a sign-up is undecided, so direct): today's receipt.
      const other = await browser.newContext();
      const direct = await signUpRecipient(await other.newPage(), {
        ...testInfo,
        workerIndex: testInfo.workerIndex + 5,
      });
      expect(await collectionModeOf(direct.handle)).toBeNull();
      await supporter.goto(`/@${direct.handle}`);
      await tipFromProfile(supporter);
      await expect(receipt).toBeVisible({ timeout: 30_000 });
      await expect(receipt).not.toContainText('Paid to TipMe');
      await context.close();
      await other.close();
    });

    test('the add-bank-details form works by keyboard alone and passes axe', async ({
      page,
    }, testInfo) => {
      const { email } = await collectRecipient(page, testInfo);
      await page.goto('/dashboard/withdraw');
      const form = bankForm(page);
      await expect(form.getByLabel('First name')).toBeVisible();
      // The bank list loads first (a hint stands in for the Bank field until it has), so wait for
      // the field itself: a Tab pressed before it exists lands on the account number instead.
      await expect(
        onPhone(page)
          ? form.getByRole('button', { name: /^Bank/ })
          : form.getByRole('combobox', { name: 'Bank' }),
      ).toBeVisible();
      await expectAccessible(page);

      await form.getByLabel('First name').focus();
      await page.keyboard.type('Ada');
      await page.keyboard.press('Tab');
      await expect(form.getByLabel('Last name')).toBeFocused();
      await page.keyboard.type('Okafor');
      await page.keyboard.press('Tab');
      if (onPhone(page)) {
        // The phone's Bank button opens its sheet with the search ready (bank-picker.spec.ts).
        const trigger = form.getByRole('button', { name: /^Bank/ });
        await expect(trigger).toBeFocused();
        await page.keyboard.press('Enter');
        const search = form
          .getByRole('dialog', { name: 'Choose your bank' })
          .getByRole('combobox', { name: 'Search your bank' });
        await expect(search).toBeFocused();
        await chooseByKeys(page, search);
        await expect(trigger).toHaveAccessibleName(`Bank ${BANK}`);
        await expect(trigger).toBeFocused();
        // The sheet's close event (a task after it closes) puts focus on the Bank key again: let it
        // run before the next Tab, or that Tab's focus is taken back.
        await page.evaluate(() => new Promise((done) => setTimeout(done, 50)));
      } else {
        const bank = form.getByRole('combobox', { name: 'Bank' });
        await expect(bank).toBeFocused();
        await chooseByKeys(page, bank);
        await expect(bank).toHaveValue(BANK);
      }
      await page.keyboard.press('Tab');
      const number = form.getByLabel('Account number');
      await expect(number).toBeFocused();
      const own = freshNumber();
      await bankNameIs(own, asBankHasIt(ADA));
      await page.keyboard.type(own);
      await page.keyboard.press('Enter');

      // Each step's first key takes focus as it appears.
      const confirm = form.getByRole('button', { name: 'Confirm' });
      await expect(confirm).toBeFocused();
      await expectAccessible(page);
      await page.keyboard.press('Enter');
      const code = form.getByLabel('6-digit code');
      await expect(code).toBeFocused();
      await expectAccessible(page);
      await page.keyboard.type(await bankCode(page, email));
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('main').getByText(COPY.verified),
      ).toBeVisible();
      await expectAccessible(page);
    });
  });
}

test('nothing changes for a recipient who is not on You collect', async ({
  page,
  browser,
}, testInfo) => {
  // The switch is off on this stack: a new sign-up is undecided, which is direct.
  const { handle } = await signUpRecipient(page, testInfo);
  expect(await collectionModeOf(handle)).toBeNull();
  await tipAsVisitor(browser, handle);

  await page.goto('/dashboard');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('region', { name: 'Your balance' }),
  ).toBeVisible();
  for (const words of [
    COPY.noBank,
    COPY.todo,
    COPY.kept,
    COPY.paused,
    'Arriving',
  ])
    await expect(main.getByText(words)).toHaveCount(0);

  await page.goto('/dashboard/withdraw');
  await expect(
    main.getByRole('heading', { name: 'Withdraw', exact: true }),
  ).toBeVisible();
  await expect(main.getByTestId('withdraw-total')).toBeVisible();
  await expect(bankForm(page)).toHaveCount(0);
  await expect(main.getByRole('region', { name: 'New accounts' })).toHaveCount(
    0,
  );
  // Today's bank chip, with its Change into the Bank account card.
  await expect(main.getByRole('link', { name: 'Change' })).toHaveAttribute(
    'href',
    '/dashboard/settings#get-paid',
  );
  // A direct page's Bank account card is today's: its own form, never the You collect one.
  await page.goto('/dashboard/settings#get-paid');
  const card = page.locator('#get-paid');
  await expect(
    card.getByText('The bank account your withdrawals go to.'),
  ).toBeVisible();
  await expect(bankForm(page)).toHaveCount(0);
});

/** Answers `GET /v1/me/collect` with the real status, changed by `patch` (read at each request). */
async function stubCollect(page: Page, patch: () => Record<string, unknown>) {
  await page.route('**/v1/me/events**', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route('**/v1/me/collect', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { data: { ...body.data, ...patch() } },
    });
  });
}

/**
 * Answers `GET /v1/me/payment-account` as a live payment partner would, with `account()` over the
 * real answer: the real `collecting` (the recipient's mode) stays, so the shell's choice is the API's.
 */
async function livePartner(page: Page, account: () => Record<string, unknown>) {
  await page.route('**/v1/me/payment-account', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { data: { ...body.data, ...account() } },
    });
  });
}

const LIVE_PARTNER = {
  enabled: true,
  environment: 'live',
  payoutsEnabled: false,
  feeCollector: null,
  requirementsDue: [],
  lastSyncedAt: null,
};

test('a collect recipient is never told to set up payments, even with a live payment partner', async ({
  page,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  // A direct recipient on a live partner with no account: today's notice, so the stub is real.
  let account: Record<string, unknown> = {
    ...LIVE_PARTNER,
    status: null,
    chargesEnabled: false,
  };
  await livePartner(page, () => account);
  await page.goto('/dashboard');
  const attention = page.getByRole('region', { name: 'Needs your attention' });
  await expect(
    attention.getByText('Set up your payment account'),
  ).toBeVisible();

  await putOnCollect(handle);
  for (const next of [
    { status: null, chargesEnabled: false },
    // After a bank: the receive-only account takes no charges of its own.
    { status: 'ACTIVE', chargesEnabled: false },
  ]) {
    account = { ...LIVE_PARTNER, ...next };
    for (const path of ['/dashboard', '/dashboard/withdraw']) {
      await page.goto(path);
      await expect(
        page.getByRole('main').getByRole('heading').first(),
      ).toBeVisible();
      await expect(page.getByText(/^Set up payments/)).toHaveCount(0);
      // The payment reminders' titles (G2 #4: the Getting paid steps' names).
      const reminders = page.getByRole('region', {
        name: 'Needs your attention',
      });
      for (const title of [
        'Set up your payment account',
        'Confirm who you are',
      ])
        await expect(reminders.getByText(title, { exact: true })).toHaveCount(
          0,
        );
      await expect(page.getByText(/Supporters can’t tip you/)).toHaveCount(0);
    }
  }
  // The first-day steps say nothing about payments either.
  await page.goto('/dashboard');
  await expect(
    page.getByRole('main').getByText(COPY.todo, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Set up payments and payouts')).toHaveCount(0);
});

test('Settings sends a collect recipient with no bank to Withdraw, then shows the bank and changes it', async ({
  page,
}, testInfo) => {
  const { email } = await collectRecipient(page, testInfo);
  // Sign-up ends on Settings, read before the page went on collect: a fresh load.
  await page.goto('/dashboard');
  await page.goto('/dashboard/settings#get-paid');
  const card = page.locator('#get-paid');
  // One place to add a bank: Settings links to Withdraw and has no second form.
  await expect(
    card.getByRole('link', { name: 'Add bank account' }),
  ).toHaveAttribute('href', '/dashboard/withdraw');
  await expect(card.getByLabel('First name')).toHaveCount(0);
  // Never today's form, whose save the API refuses for a collect recipient.
  await expect(
    card.getByRole('button', { name: 'Email me a code' }),
  ).toHaveCount(0);
  // Nor the payment account card: nothing to set up.
  await expect(page.locator('#payments')).toHaveCount(0);

  await card.getByRole('link', { name: 'Add bank account' }).click();
  await page.waitForURL(/\/dashboard\/withdraw$/);
  const form = page
    .getByRole('main')
    .getByRole('region', { name: COPY.addBank });
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);
  const first = await form.getByLabel('6-digit code').inputValue();
  await form.getByRole('button', { name: 'Add bank account' }).click();
  await expect(page.getByRole('main').getByText(COPY.verified)).toBeVisible();
  await page.goto('/dashboard/settings#get-paid');
  await expect(card.getByText('Pretend Guaranty Bank ••6789')).toBeVisible();

  // With a bank saved, Home no longer asks for one. Home's 'Your balance' region is not on a new
  // page's first-day Home, so wait for what the to-do itself depends on instead: the shell's
  // collect answer, and the reminders (the recovery email is always among them for this account),
  // so the absence below is checked after Home has drawn them.
  const collectRead = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/v1/me/collect' &&
      response.request().method() === 'GET',
  );
  await page.goto('/dashboard');
  await collectRead;
  await expect(
    page.getByRole('main').getByText('Add a recovery email'),
  ).toBeVisible();
  await expect(
    page.getByRole('main').getByText(COPY.todo, { exact: true }),
  ).toHaveCount(0);

  // Withdraw's Change leads here.
  await page.goto('/dashboard/withdraw');
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Change' }),
  ).toHaveAttribute('href', '/dashboard/settings#get-paid');
  await page.getByRole('main').getByRole('link', { name: 'Change' }).click();
  await page.waitForURL(/\/dashboard\/settings#get-paid$/);

  // A verified recipient changes bank under the same (locked) name.
  await card.getByRole('button', { name: 'Change bank account' }).click();
  const change = card.getByRole('region', { name: 'Change bank account' });
  await enterDetails(page, change, freshNumber('6788'));
  await expect(change.getByText('Is this you? ADA OKAFOR')).toBeVisible();
  await change.getByRole('button', { name: 'Confirm' }).click();
  await change
    .getByLabel('6-digit code')
    .fill(await bankCode(page, email, [first]));
  await change.getByRole('button', { name: 'Add bank account' }).click();
  await expect(card.getByText('Pretend Guaranty Bank ••6788')).toBeVisible();
  await expect(change).toHaveCount(0);
  await page.reload();
  await expect(card.getByText('Pretend Guaranty Bank ••6788')).toBeVisible();
});

test('a collect status that fails to load is a load error with Try again, never the direct Withdraw screen', async ({
  page,
}, testInfo) => {
  await collectRecipient(page, testInfo);
  const failures: [
    string,
    (route: import('@playwright/test').Route) => Promise<void>,
  ][] = [
    [
      '429',
      (route) =>
        route.fulfill({
          status: 429,
          json: { error: { code: 'RATE_LIMITED' } },
        }),
    ],
    [
      '5xx',
      (route) =>
        route.fulfill({
          status: 503,
          json: { error: { code: 'DEPENDENCY_UNAVAILABLE' } },
        }),
    ],
    ['timeout', (route) => route.abort('timedout')],
    ['network', (route) => route.abort('internetdisconnected')],
  ];
  const main = page.getByRole('main');
  for (const [kind, fail] of failures) {
    await page.route('**/v1/me/collect', fail);
    await page.goto('/dashboard/withdraw');
    await expect(
      main.getByText('We couldn’t load your balance'),
      kind,
    ).toBeVisible({ timeout: 20_000 });
    await expect(main.getByTestId('withdraw-total'), kind).toHaveCount(0);
    await expect(main.getByLabel('Amount (NGN)'), kind).toHaveCount(0);
    await page.unroute('**/v1/me/collect');
    await main.getByRole('button', { name: 'Try again' }).click();
    await expect(bankForm(page).getByLabel('First name'), kind).toBeVisible();
  }
});

test('fresh server state wins over the last answer: manual review that is then refused', async ({
  page,
}, testInfo) => {
  const { email, profileId } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);
  await partnerAnswers(profileId, 'destination-pending-review');
  // The add answers manual review, and the page's next read (right after it) already has no bank:
  // our payment partner's team refused it, and a refused bank is never kept.
  await stubCollect(page, () => ({ bank: null }));
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const main = page.getByRole('main');
  // The read wins: the form again, saying so at the account number.
  const number = bankForm(page).getByLabel('Account number');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(number).toHaveAccessibleDescription(
    new RegExp(COPY.mismatch.replace(/[.?]/g, '\\$&')),
  );
  await expect(main.getByText(COPY.manual)).toHaveCount(0);
});

test('fresh server state wins over the last answer: checking, then Check again shows manual review', async ({
  page,
}, testInfo) => {
  const { email } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);
  // The page may read again by itself at any time (its fallback when live updates are off), and
  // each such read still says checking. Only the read Check again makes (asked while that key is
  // busy) has the newer state, so the test proves it is Check again that reads.
  await page.route('**/v1/me/events**', (route) =>
    route.fulfill({ status: 204 }),
  );
  const checkAgain = page
    .getByRole('main')
    .getByRole('button', { name: 'Check again' });
  await page.route('**/v1/me/collect', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const asked =
      (await checkAgain.getAttribute('aria-busy').catch(() => null)) === 'true';
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: {
        data: {
          ...body.data,
          bank: {
            state: asked ? 'manual_review' : 'checking',
            last4: '6789',
            bankName: 'Pretend Guaranty Bank',
          },
        },
      },
    });
  });
  await page.route('**/v1/me/collect/bank', (route) =>
    route.fulfill({ json: { data: { state: 'checking' } } }),
  );
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const main = page.getByRole('main');
  await expect(main.getByText(COPY.checking)).toBeVisible();
  await checkAgain.click();
  await expect(main.getByText(COPY.manual)).toBeVisible();
  await expect(main.getByText(COPY.checking)).toHaveCount(0);
});

// Bank-name check (spec 2026-12-09 §3.1, BC-9): TipMe compares the bank's own name for the account
// with the typed legal name before the partner sees it. No words in common is refused with nothing
// saved; some words wait for staff, who may refuse.

/** Tobi Adeyemi adds a bank the bank holds as TOBI NWOSU: one word in common, so staff check it. */
async function addPartlyMatchingBank(page: Page, email: string) {
  const form = bankForm(page);
  await enterDetails(page, form, freshNumber(), TOBI, 'TOBI NWOSU');
  await confirmAndEnterCode(page, form, email, 'TOBI NWOSU');
  await form.getByRole('button', { name: 'Add bank account' }).click();
}

/** This page's open bank-name review, as staff see it in their queue. */
async function openReviewOf(profileId: string): Promise<string[]> {
  const db = await database();
  try {
    const { rows } = await db.pool.query<{ id: string }>(
      `SELECT id FROM collect_bank_name_reviews
        WHERE profile_id = $1 AND status = 'open'`,
      [profileId],
    );
    return rows.map((row) => row.id);
  } finally {
    await db.close();
  }
}

test('a bank in someone else’s name is refused at the account number', async ({
  page,
}, testInfo) => {
  const { email, profileId } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form, freshNumber(), TOBI, 'GRACE NWOSU');
  await confirmAndEnterCode(page, form, email, 'GRACE NWOSU');
  await form.getByRole('button', { name: 'Add bank account' }).click();

  // At the account number, tied to it, and nothing else said.
  const number = form.getByLabel('Account number');
  await expect(number).toHaveAttribute('aria-invalid', 'true');
  await expect(number).toHaveAccessibleDescription(
    new RegExp(COPY.mismatch.replace(/[.?]/g, '\\$&')),
  );
  await expect(shownTo(form, COPY.mismatch)).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByText(COPY.manual)).toHaveCount(0);
  await expect(main.getByText(COPY.verified)).toHaveCount(0);

  // No bank: none saved, none shown, and no review for staff.
  const status = await page.request.get(`${API_ORIGIN}/v1/me/collect`);
  expect(status.ok()).toBe(true);
  expect((await status.json()).data.bank).toBeNull();
  expect(await openReviewOf(profileId)).toEqual([]);
  await page.reload();
  await expect(bankForm(page).getByLabel('Account number')).toHaveValue('');
  await expect(main.getByText(/Pretend Guaranty Bank ••/)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/bachs/i);
});

test('a partly matching bank waits for staff', async ({ page }, testInfo) => {
  const { email, profileId } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  await addPartlyMatchingBank(page, email);

  const main = page.getByRole('main');
  await expect(main.getByText(COPY.manual)).toBeVisible();
  await page.reload();
  await expect(main.getByText(COPY.manual)).toBeVisible();
  // Nothing can be withdrawn while staff check it.
  await expect(main.getByRole('button', { name: /^Withdraw/ })).toHaveCount(0);
  await expect(page.getByLabel('Amount (NGN)')).toHaveCount(0);
  await expect(main.getByText(COPY.verified)).toHaveCount(0);
  expect(await openReviewOf(profileId)).toHaveLength(1);
  // The bank's name is for staff only, and the partner is never named.
  await expect(page.locator('body')).not.toContainText('TOBI NWOSU');
  await expect(page.locator('body')).not.toContainText(/bachs/i);
  expect(await fitsViewport(page)).toBe(true);
});

test('a refused review tells the person', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { email, profileId } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  await addPartlyMatchingBank(page, email);
  await expect(page.getByRole('main').getByText(COPY.manual)).toBeVisible();
  const [reviewId] = await openReviewOf(profileId);
  expect(reviewId).toBeTruthy();

  // Staff refuse it through the ops API, with a reason and the code they have just entered.
  const staff = await secondOwner(browser, testInfo);
  try {
    const refused = await staff.page.request.post(
      `${API_ORIGIN}/v1/ops/collect/bank-names/${reviewId}/refuse`,
      {
        headers: { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' },
        data: { reason: 'The bank account is in another person’s name.' },
      },
    );
    expect(refused.status()).toBe(200);
  } finally {
    await staff.context.close();
  }

  await page.goto('/dashboard');
  await page.getByRole('button', { name: /^Notifications, [1-9]/ }).click();
  const panel = page.locator('#notification-list');
  const notice = panel
    .getByRole('listitem')
    .filter({ hasText: 'Add a bank account in your name' });
  await expect(notice).toContainText(
    'We couldn’t match this bank account to your name, so we removed it. Add an account in your name to withdraw.',
  );
  await expect(
    notice.getByRole('link', { name: 'Add bank account' }),
  ).toHaveAttribute('href', '/dashboard/withdraw');
  await expect(panel).not.toContainText(/TOBI NWOSU|bachs/i);
  await expectAccessible(page);

  // The refused bank is gone: Withdraw asks for one in their name again.
  await page.goto('/dashboard/withdraw');
  await expect(bankForm(page).getByLabel('First name')).toBeVisible();
  await expect(page.getByRole('main').getByText(COPY.manual)).toHaveCount(0);
});

test('the add form: the server’s words for an account it can’t check again, a wrong code, a dropped connection, and one request per tap', async ({
  page,
}, testInfo) => {
  const { email } = await collectRecipient(page, testInfo);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/v1\/me\/(collect|payout-destination)/.test(request.url())
    )
      posts.push(new URL(request.url()).pathname);
  });
  const count = (path: string) => posts.filter((p) => p === path).length;
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await form.getByLabel('First name').fill('Ada');
  await form.getByLabel('Last name').fill('Okafor');
  await pickBank(page, form);
  const own = freshNumber();
  await bankNameIs(own, asBankHasIt(ADA));
  await form.getByLabel('Account number').fill(own);

  // A double tap on each key sends one request.
  await form.getByRole('button', { name: 'Continue' }).dblclick();
  await expect(form.getByText('Is this you? ADA OKAFOR')).toBeVisible();
  expect(count('/v1/me/collect/bank/lookup')).toBe(1);
  await form.getByRole('button', { name: 'Confirm' }).dblclick();
  const code = form.getByLabel('6-digit code');
  await expect(code).toBeVisible();
  expect(count('/v1/me/payout-destination/code')).toBe(1);

  // A wrong code: the code step stays, the field says so and has focus.
  await code.fill('000000');
  await form.getByRole('button', { name: 'Add bank account' }).click();
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(code).toHaveAccessibleDescription(/That code isn’t right/);
  await expect(code).toBeFocused();

  // The server's own words when it can't check this account again.
  const recheck =
    'We can’t check this account again right now. Use another account, or contact support@usetipme.xyz.';
  await page.route('**/v1/me/collect/bank', (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'BANK_RECHECK_LATER', message: recheck } },
    }),
  );
  const used = [await bankCode(page, email)];
  await code.fill(used[0]!);
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const slip = form.getByRole('alert').filter({ hasText: 'Not added' });
  await expect(slip).toHaveText(new RegExp(recheck.replace(/[.?]/g, '\\$&')));
  await page.unroute('**/v1/me/collect/bank');

  // A dropped connection on the add: the form stays usable and the page reads where it stands.
  let reads = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'GET' &&
      new URL(request.url()).pathname === '/v1/me/collect'
    )
      reads += 1;
  });
  await form.getByRole('button', { name: 'Continue' }).click();
  await form.getByRole('button', { name: 'Confirm' }).click();
  await expect(code).toBeVisible();
  used.push(await bankCode(page, email, used));
  await code.fill(used[1]!);
  await page.route('**/v1/me/collect/bank', (route) =>
    route.abort('internetdisconnected'),
  );
  await form.getByRole('button', { name: 'Add bank account' }).click();
  await expect(
    form.getByRole('alert').filter({ hasText: 'Not added' }),
  ).toBeVisible();
  await expect(form.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await expect.poll(() => reads).toBeGreaterThan(0);
  await page.unroute('**/v1/me/collect/bank');

  // And the real add, double tapped: one request, all set.
  await form.getByRole('button', { name: 'Continue' }).click();
  await form.getByRole('button', { name: 'Confirm' }).click();
  await expect(code).toBeVisible();
  await code.fill(await bankCode(page, email, used));
  const before = count('/v1/me/collect/bank');
  await form.getByRole('button', { name: 'Add bank account' }).dblclick();
  await expect(page.getByRole('main').getByText(COPY.verified)).toBeVisible();
  expect(count('/v1/me/collect/bank') - before).toBe(1);
});

test('the add form never shows the server’s engineer words when the partner’s answer is still awaited', async ({
  page,
}, testInfo) => {
  // Fix round 4 (R3-M3): plain words, never the partner's name, never a call to try again.
  const { email } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);
  await page.route('**/v1/me/collect/bank', (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: 'PROVIDER_OUTCOME_UNKNOWN',
          message:
            'The provider may have accepted the request. Do not retry; contact support.',
        },
      },
    }),
  );
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const waiting = form.getByRole('alert').filter({ hasText: 'Still waiting' });
  await expect(waiting).toContainText(
    'We’re still waiting to hear back. Check again in a few minutes.',
  );
  await expect(form).not.toContainText('Not added');
  await expect(form).not.toContainText(/provider|retry|try again|new code/i);
  await expect(form).not.toContainText(/bachs/i);
  // For the PR: the line as a recipient sees it, on a desktop and a phone.
  for (const [name, size] of [
    ['desktop', { width: 1440, height: 900 }],
    ['phone', { width: 390, height: 844 }],
  ] as const) {
    await page.setViewportSize(size);
    await waiting.scrollIntoViewIfNeeded();
    await testInfo.attach(`${name}-29-form-still-waiting`, {
      body: await page.screenshot({
        path: testInfo.outputPath(`${name}-29-form-still-waiting.png`),
      }),
      contentType: 'image/png',
    });
  }
});

test('a payment being questioned: Home says how much is held while it is, and nothing once settled', async ({
  page,
  browser,
}, testInfo) => {
  // Task 9 holds a share that has already moved into the balance: a verified recipient whose
  // tip's share our payment partner has paid. Long-standing, so no new-recipient delay (§8).
  const { email, handle, profileId } = await collectRecipient(page, testInfo);
  const db = await database();
  let disputeId = '';
  try {
    await db.pool.query(
      `UPDATE profiles SET created_at = now() - interval '60 days' WHERE id = $1`,
      [profileId],
    );
    await page.goto('/dashboard/withdraw');
    const form = bankForm(page);
    // An account number of its own: one another recipient already used would hold this recipient's
    // transfers for review (a shared bank account, Task 13).
    const own = `5${String(Date.now()).slice(-8)}${testInfo.workerIndex % 10}`;
    await enterDetails(
      page,
      form,
      own.endsWith('0000') ? `${own.slice(0, 9)}1` : own,
    );
    await confirmAndEnterCode(page, form, email);
    await form.getByRole('button', { name: 'Add bank account' }).click();
    await expect(page.getByRole('main').getByText(COPY.verified)).toBeVisible();
    await tipAsVisitor(browser, handle);

    // The worker's sweep, run now rather than on its 2-minute timer: release, send, paid.
    const share = async () =>
      (
        await db.pool.query<{ tip: string; amount: string; status: string }>(
          `SELECT t.tip_id AS tip, t.amount_minor::text AS amount, t.status
             FROM collect_transfers t JOIN tips p ON p.id = t.tip_id
            WHERE p.profile_id = $1 AND t.kind = 'share'`,
          [profileId],
        )
      ).rows[0];
    await expect
      .poll(async () => (await share())?.status ?? 'none', { timeout: 20_000 })
      .not.toBe('none');
    await sweepTransfers(db);
    await expect
      .poll(
        async () => {
          if ((await share())?.status !== 'paid') await sweepTransfers(db);
          return (await share())?.status;
        },
        { timeout: 30_000 },
      )
      .toBe('paid');
    const moved = (await share())!;
    // The partner opens a dispute; Task 9 holds the moved share from the balance.
    disputeId = crypto.randomUUID();
    await db.pool.query(
      `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency,
         status, held_minor, share_step, last_event_at)
       SELECT $1, 'mock', $2, p.id, p.gross_minor, 'NGN', 'open', $3, 'balance', now()
         FROM tips p WHERE p.id = $4`,
      [disputeId, `dp_${disputeId.slice(0, 8)}`, moved.amount, moved.tip],
    );
    await page.goto('/dashboard');
    const main = page.getByRole('main');
    const amount = new Intl.NumberFormat('en').format(
      Number(moved.amount) / 100,
    );
    await expect(
      main.getByText(
        `A payment to you is being questioned. We’ve held ₦${amount} until it’s settled.`,
      ),
    ).toBeVisible();
    // A real state: nothing kept or arriving, and the balance is not below zero. The held money
    // is still theirs, so it is in the one total (fix round 1, I4), and none of it is ready.
    await expect(main.getByTestId('kept')).toHaveCount(0);
    await expect(main).not.toContainText('Arriving');
    await expect(main.getByTestId('balance')).toHaveText(`₦${amount}`);
    await expect(main.getByTestId('ready-line')).toHaveText(COPY.nothingReady);

    await db.pool.query(
      `UPDATE disputes SET status = 'won', held_minor = 0, settled_at = now(), decided_at = now()
        WHERE id = $1`,
      [disputeId],
    );
    await page.reload();
    await expect(main.getByTestId('balance')).toHaveText(`₦${amount}`);
    await expect(page.getByText(/is being questioned/)).toHaveCount(0);
  } finally {
    await db.close();
  }
});

/** One run of the worker's collect-transfers sweep against the pretend partner. */
async function sweepTransfers(db: { db: unknown }) {
  // The worker's build has no type declarations: its two exports, typed here.
  const workerModule = '../../apps/worker/dist/handlers/collect-transfers.js';
  const { handleCollectTransfers, collectTransferProviders } = (await import(
    workerModule
  )) as {
    handleCollectTransfers: (deps: {
      db: never;
      providers: unknown;
      log: (entry: unknown) => void;
    }) => Promise<unknown>;
    collectTransferProviders: (providers: never[]) => unknown;
  };
  const { createMockProvider } =
    await import('../../packages/payments/dist/index.js');
  const { Redis } = createRequire(
    join(__dirname, '../../packages/payments/package.json'),
  )('ioredis') as { Redis: new (url: string) => { disconnect(): void } };
  const redis = new Redis(E2E_REDIS_URL);
  try {
    const provider = createMockProvider({
      redis: redis as never,
      secret: stackEnv.MOCK_PROVIDER_WEBHOOK_SECRET,
      prefix: LANE.queuePrefix,
    });
    await handleCollectTransfers({
      db: db.db as never,
      providers: collectTransferProviders([provider as never]),
      log: (entry: unknown) => console.log('sweep', JSON.stringify(entry)),
    });
  } finally {
    redis.disconnect();
  }
}

test('an undecided recipient who goes on You collect stops seeing set-up notices at the next page, with no reload', async ({
  page,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  expect(await collectionModeOf(handle)).toBeNull();
  await livePartner(page, () => ({
    ...LIVE_PARTNER,
    status: null,
    chargesEnabled: false,
  }));
  await page.goto('/dashboard');
  const notice = page
    .getByRole('region', { name: 'Needs your attention' })
    .getByText('Set up your payment account');
  await expect(notice).toBeVisible();
  // Their first quote with the switch on decides `collect` (decideCollectionMode); here, the lane's
  // database stands in for it. Then a click in the app, never a reload.
  await putOnCollect(handle);
  const marker = await page.evaluate(() => {
    (window as unknown as { stayed: boolean }).stayed = true;
    return true;
  });
  expect(marker).toBe(true);
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Tips', exact: true })
    .first()
    .click();
  await page.waitForURL(/\/dashboard\/tips$/);
  await expect(notice).toHaveCount(0);
  // Visible only: the app keeps the page it left (Home, with its own steps) hidden for going back.
  await expect(
    page.getByText(/^Set up payments/).filter({ visible: true }),
  ).toHaveCount(0);
  // The same document: nothing reloaded it.
  expect(
    await page.evaluate(
      () => (window as unknown as { stayed?: boolean }).stayed === true,
    ),
  ).toBe(true);
});

test('a status read answered while the add is on its way never says the account isn’t in their name', async ({
  page,
  browser,
}, testInfo) => {
  const { email, handle } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);

  // Watch for the mismatch words or an invalid field at any moment, not only at the end.
  await page.evaluate((words) => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    new MutationObserver(() => {
      const main = document.querySelector('main');
      if (main?.textContent?.includes(words)) seen.push('words');
      if (main?.querySelector('[aria-invalid="true"]')) seen.push('invalid');
      if (main?.querySelector('[role="alert"]')) seen.push('alert');
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }, COPY.mismatch);

  // The add is held. Meanwhile a tip arrives (tips.changed), and the page reads the status again:
  // still no bank, as the add has not answered yet.
  let answered = false;
  let readsDuringAdd = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/v1/me/collect', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    if (!answered) readsDuringAdd += 1;
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: {
        data: {
          ...body.data,
          bank: answered
            ? { state: 'checking', last4: '6789', bankName: BANK }
            : null,
        },
      },
    });
  });
  await page.route('**/v1/me/collect/bank', async (route) => {
    await held;
    answered = true;
    await route.fulfill({ json: { data: { state: 'checking' } } });
  });
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const main = page.getByRole('main');
  await expect(main.getByText(COPY.checking)).toBeVisible();
  const before = readsDuringAdd;
  await tipAsVisitor(browser, handle);
  await expect
    .poll(() => readsDuringAdd, { timeout: 20_000 })
    .toBeGreaterThan(before);
  release();

  await expect(main.getByText(COPY.checking)).toBeVisible();
  await expect(main.getByRole('button', { name: 'Check again' })).toBeVisible();
  // Give any late render a moment to show itself, then check nothing ever did.
  await page.waitForTimeout(500);
  expect(
    await page.evaluate(() => (window as unknown as { seen: string[] }).seen),
  ).toEqual([]);
  await expect(main.getByText(COPY.mismatch)).toHaveCount(0);
  const focused = await page.evaluate(
    () => document.activeElement?.getAttribute('inputmode') ?? '',
  );
  expect(focused).not.toBe('numeric');
});

test('a status read answered in the same instant as the add never says the account isn’t in their name', async ({
  page,
  browser,
}, testInfo) => {
  const { email, handle } = await collectRecipient(page, testInfo);
  await page.goto('/dashboard/withdraw');
  const form = bankForm(page);
  await enterDetails(page, form);
  await confirmAndEnterCode(page, form, email);

  // Both answers are held in the page. Let go, the older read is answered first and the add right
  // behind it, before the page has drawn the read: no route can be that exact.
  await page.evaluate((bankName) => {
    const real = window.fetch.bind(window);
    const answer = (data: unknown) =>
      Object.assign(new Response(null, { status: 200 }), {
        json: async () => ({ data }),
        text: async () => JSON.stringify({ data }),
      });
    let status: Record<string, unknown> = {};
    let letReadGo: (() => void) | null = null;
    let letAddGo: (() => void) | null = null;
    let added = false;
    window.fetch = async (input, init) => {
      const { pathname } = new URL(
        input instanceof Request ? input.url : String(input),
        location.href,
      );
      if (pathname.endsWith('/v1/me/collect/bank')) {
        await new Promise<void>((resolve) => (letAddGo = resolve));
        added = true;
        return answer({ state: 'checking' });
      }
      if (!pathname.endsWith('/v1/me/collect')) return real(input, init);
      status = (await (await real(input, init)).json()).data;
      if (added)
        return answer({
          ...status,
          bank: { state: 'checking', last4: '6789', bankName },
        });
      await new Promise<void>((resolve) => (letReadGo = resolve));
      return answer({ ...status, bank: null });
    };
    const hooks = window as unknown as {
      bothHeld: () => boolean;
      letGo: () => Promise<void>;
    };
    hooks.bothHeld = () => letReadGo !== null && letAddGo !== null;
    hooks.letGo = async () => {
      letReadGo?.();
      for (let turn = 0; turn < 50; turn += 1) await null;
      letAddGo?.();
    };
  }, BANK);
  await form.getByRole('button', { name: 'Add bank account' }).click();
  const main = page.getByRole('main');
  await expect(main.getByText(COPY.checking)).toBeVisible();
  await tipAsVisitor(browser, handle);
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          (window as unknown as { bothHeld: () => boolean }).bothHeld(),
        ),
      { timeout: 20_000 },
    )
    .toBe(true);

  const said = await page.evaluate(async (words) => {
    let seen = false;
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent?.includes(words))
        seen = true;
    }).observe(document.body, { subtree: true, childList: true });
    await (window as unknown as { letGo: () => Promise<void> }).letGo();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return seen;
  }, COPY.mismatch);
  expect(said).toBe(false);
  await expect(main.getByText(COPY.checking)).toBeVisible();
  await expect(main.getByRole('button', { name: 'Check again' })).toBeVisible();
});

test('with the switch on, an undecided recipient whose first tip would go to TipMe is shown You collect at once, and nothing is written @alone', async ({
  page,
}, testInfo) => {
  // Two switch changes, each up to 15 s to reach the API's cache.
  test.setTimeout(150_000);
  // Signed up with the switch off: undecided, no payment account.
  const { handle } = await signUpRecipient(page, testInfo);
  expect(await collectionModeOf(handle)).toBeNull();
  await livePartner(page, () => ({
    ...LIVE_PARTNER,
    status: null,
    chargesEnabled: false,
  }));
  const main = page.getByRole('main');
  const notice = page
    .getByRole('region', { name: 'Needs your attention' })
    .getByText('Set up your payment account');
  await page.goto('/dashboard');
  await expect(notice).toBeVisible();
  await expect(main.getByText(COPY.noBank)).toHaveCount(0);
  await expect(main.getByText(COPY.todo, { exact: true })).toHaveCount(0);

  const db = await database();
  try {
    // Staff turn the switch on (written directly). The API reads switches within 15 seconds.
    await db.pool.query(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('you_collect', true, 'staff', now(), 'e2e: the mode preview')
       ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
    );
    // Their next quote would put them on You collect (no account of their own), so the screens say
    // so now: no set-up notice, and "You can take tips now". The two come from separate reads
    // (the shell's payment account, Home's You collect status), each asking the API's 15-second
    // switch cache on its own, so one page load can straddle the switch reaching it: both are
    // checked on the same load, and a load that caught only one is read again.
    await expect(async () => {
      await page.goto('/dashboard');
      await expect(main.getByText(COPY.todo, { exact: true })).toBeVisible({
        timeout: 2000,
      });
      await expect(notice).toHaveCount(0, { timeout: 2000 });
    }).toPass({ timeout: 40_000, intervals: [2000] });
    // Read-only: still undecided. The first quote (or adding a bank account) fixes it.
    expect(await collectionModeOf(handle)).toBeNull();
  } finally {
    // Back to the lane's seed: off.
    await db.pool.query(
      `DELETE FROM feature_switches WHERE key = 'you_collect'`,
    );
    await db.close();
    // Whatever happened above, wait until the API reads the switch as off (an undecided recipient
    // is direct again: no You collect status), so a failure here never leaks into the next test.
    await expect
      .poll(
        async () =>
          (await page.request.get(`${API_ORIGIN}/v1/me/collect`)).status(),
        { timeout: 40_000, intervals: [2000] },
      )
      .toBe(404);
  }
  // Off again: undecided reads as direct, as before (both reads, on the same load).
  await expect(async () => {
    await page.goto('/dashboard');
    await expect(notice).toBeVisible({ timeout: 2000 });
    await expect(main.getByText(COPY.noBank)).toHaveCount(0, {
      timeout: 2000,
    });
    await expect(main.getByText(COPY.todo, { exact: true })).toHaveCount(0, {
      timeout: 2000,
    });
  }).toPass({ timeout: 40_000, intervals: [2000] });
  expect(await collectionModeOf(handle)).toBeNull();
});

// Task 15 fix round 2: support changed a verified recipient's name. Their tips wait, and Withdraw
// asks for their bank account again (Settings links to it; the name lock and the partner's check
// still apply); a passing check under the new name releases what waited, through the usual sweep.
test('after a name change the recipient adds their bank again, and their held tip then moves', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { email, handle, profileId } = await collectRecipient(page, testInfo);
  const db = await database();
  try {
    // Long-standing, so no new-recipient delay (§8): only the name check holds the tip.
    await db.pool.query(
      `UPDATE profiles SET created_at = now() - interval '60 days' WHERE id = $1`,
      [profileId],
    );
    await page.goto('/dashboard/withdraw');
    const form = bankForm(page);
    const own = `6${String(Date.now()).slice(-8)}${testInfo.workerIndex % 10}`;
    await enterDetails(page, form, own);
    await confirmAndEnterCode(page, form, email);
    const firstCode = await form.getByLabel('6-digit code').inputValue();
    await form.getByRole('button', { name: 'Add bank account' }).click();
    await expect(page.getByRole('main').getByText(COPY.verified)).toBeVisible();

    // Support changes the verified name (the serious action's work, run here directly).
    const ops = (await import('../../packages/database/dist/index.js')) as {
      changeCollectLegalName: (tx: unknown, input: unknown) => Promise<unknown>;
    };
    const { rows } = await db.pool.query<{ id: string }>(
      `INSERT INTO users (id) VALUES (gen_random_uuid()) RETURNING id`,
    );
    await (
      db.db as {
        transaction: (
          work: (tx: unknown) => Promise<unknown>,
        ) => Promise<unknown>;
      }
    ).transaction((tx) =>
      ops.changeCollectLegalName(tx, {
        profileId,
        legalName: { first: 'Ada', last: 'Bello' },
        staffUserId: rows[0]!.id,
        reason: 'Married name, checked with her on a call',
        now: new Date(),
      }),
    );
    await tipAsVisitor(browser, handle);
    const share = async () =>
      (
        await db.pool.query<{ status: string }>(
          `SELECT t.status FROM collect_transfers t JOIN tips p ON p.id = t.tip_id
            WHERE p.profile_id = $1 AND t.kind = 'share'`,
          [profileId],
        )
      ).rows[0]?.status ?? 'none';
    await expect.poll(share, { timeout: 20_000 }).not.toBe('none');
    // Waiting: nothing moves to them before the new name is checked.
    await sweepTransfers(db);
    expect(await share()).toBe('waiting');

    // The Bank account card in Settings says it too, and links to Withdraw: no second form.
    await page.goto('/dashboard/settings#get-paid');
    const card = page.locator('#get-paid');
    await expect(card.getByTestId('name-recheck-line')).toHaveText(
      'Your name was updated. Add your bank account again so we can check it.',
    );
    await expect(
      card.getByRole('link', { name: 'Add bank account' }),
    ).toHaveAttribute('href', '/dashboard/withdraw');
    await expect(card.getByLabel('First name')).toHaveCount(0);

    // So does Withdraw.
    await page.goto('/dashboard/withdraw');
    const main = page.getByRole('main');
    await expect(main.getByTestId('name-recheck-line')).toHaveText(
      'Your name was updated. Add your bank account again so we can check it.',
    );
    await expect(main.getByText(COPY.checking)).toHaveCount(0);
    await expect(form.getByLabel('First name')).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    for (const [label, viewport] of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.screenshot({
        path: testInfo.outputPath(`${label}-40-name-recheck.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });

    // Under the new name: the partner checks it, and the held tip moves on.
    await form.getByLabel('First name').fill('Ada');
    await form.getByLabel('Last name').fill('Bello');
    await pickBank(page, form);
    // The bank holds the new name too.
    await bankNameIs(own, 'ADA BELLO');
    await form.getByLabel('Account number').fill(own);
    await form.getByRole('button', { name: 'Continue' }).click();
    await form.getByRole('button', { name: 'Confirm' }).click();
    await form
      .getByLabel('6-digit code')
      .fill(await bankCode(page, email, [firstCode]));
    await form.getByRole('button', { name: 'Add bank account' }).click();
    await expect(main.getByText(COPY.verified)).toBeVisible();
    await expect(main.getByTestId('name-recheck-line')).toHaveCount(0);
    await expect
      .poll(
        async () => {
          if ((await share()) !== 'paid') await sweepTransfers(db);
          return share();
        },
        { timeout: 30_000 },
      )
      .toBe('paid');
  } finally {
    await db.close();
  }
});
