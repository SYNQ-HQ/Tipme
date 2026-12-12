import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { GIVING_SETTLEMENT_COPY } from '../../packages/contracts/src/giving-settlement-copy';
import { chooseBank } from './bank-fixtures';
import { accountOf } from './business-fixtures';
import { giftsOf, seedOrganisation } from './giving-fixtures';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';

// TipMe Giving phase 2, slice 3b (plan Task 17): settlement end to end on the pretend provider. The
// owner adds the organisation's bank (the pretend bank's name matches the registered name, the code
// from the pretend inbox), a giver gives ₦150,000 on You collect, the worker sends the transfer, the
// owner withdraws ₦100,000 with a code, and Settlement adds up while the gift shows Paid out.
// Functional checks only: the words come from the shared copy, nothing here looks at how it looks.

const COPY = GIVING_SETTLEMENT_COPY;
const CHECKOUT_URL = /\/mock-checkout\/platform(:|%3A)mock_collect_/;
/** The pretend partner's default name for any account number it has no scripted name for. */
const PRETEND_NAME = 'Pretend Account Holder';

const hintOf = (email: string) => {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

/** The newest emailed 6-digit code whose email says `subject`, once it has arrived. */
async function emailedCode(page: Page, email: string, subject: string) {
  const inbox = await page.context().newPage();
  try {
    let found = '';
    await expect(async () => {
      await inbox.goto('/dev/inbox');
      await expect(inbox.getByRole('article').first()).toBeVisible();
      const mails = await inbox
        .getByRole('article')
        .filter({ hasText: hintOf(email) })
        .filter({ hasText: subject })
        .allTextContents();
      found = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
      expect(found).not.toBe('');
    }).toPass({ timeout: 20_000 });
    return found;
  } finally {
    await inbox.close();
  }
}

/** The naira written on a screen ("₦145,500" or "₦100,000.50"), as kobo. */
function koboOf(text: string): bigint {
  const match = /₦\s*([\d,]+)(?:\.(\d{1,2}))?/.exec(text);
  if (!match) throw new Error(`no amount in "${text}"`);
  const naira = BigInt(match[1]!.replace(/,/g, ''));
  return naira * 100n + BigInt((match[2] ?? '0').padEnd(2, '0'));
}

/** One of Settlement's totals: the figure on the row's own heading line. */
const total = (list: Locator, row: string) =>
  list
    .locator(`[data-row="${row}"] > .giving-settlement__line--head strong`)
    .first();
const detail = (list: Locator, label: string) =>
  list
    .locator('dl > div')
    .filter({ has: list.page().getByText(label, { exact: true }) })
    .locator('dd');

test('settlement end to end: a bank, a gift, its transfer, a withdrawal, and totals that add up', async ({
  page,
  browser,
}, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 240_000);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const org = await seedOrganisation({
    owner: userId,
    route: 'collect',
    merchantAccount: false,
  });
  // The bank is checked against this registered name, which the pretend bank's name matches.
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, decided_at)
     VALUES ($1, $2, 'approved', $3, now())`,
    [randomUUID(), org.organisationId, PRETEND_NAME],
  );

  // 1. The owner adds the organisation's bank: the account's name is read back, a code is emailed.
  await page.goto(`/dashboard/giving?org=${org.organisationId}`);
  const bank = page.getByTestId('giving-bank');
  await expect(
    bank.getByText(COPY.bank.none.title, { exact: true }),
  ).toBeVisible();
  await chooseBank(bank, 'guaranty', 'Pretend Guaranty Bank');
  await bank.getByLabel(COPY.bank.numberLabel).fill('0123456789');
  await expect(bank.getByLabel(COPY.bank.nameLabel)).toHaveValue(
    PRETEND_NAME.toUpperCase(),
  );
  await bank.getByRole('button', { name: COPY.bank.sendCode }).click();
  await bank
    .getByLabel(COPY.bank.codeLabel)
    .fill(
      await emailedCode(page, who.email, 'Confirm your TipMe bank account'),
    );
  await bank.getByRole('button', { name: COPY.bank.save }).click();
  await expect(bank).toHaveAttribute('data-state', 'ready');
  await expect(bank).toContainText('Pretend Guaranty Bank ••6789');

  // 2. A giver gives ₦150,000 on You collect and pays by card.
  const giverWindow = await browser.newContext();
  const giver = await giverWindow.newPage();
  await giver.goto(`/give/${org.slug}/offering`);
  const main = giver.getByRole('main');
  await main.getByRole('textbox', { name: /other amount/i }).fill('150,000');
  await main.getByRole('button', { name: 'Continue' }).click();
  await main.getByRole('button', { name: 'Continue' }).click();
  await main.getByRole('button', { name: 'Give ₦150,000' }).click();
  await giver.waitForURL(CHECKOUT_URL);
  await giver
    .getByRole('main')
    .getByRole('button', { name: /^Pay by card/ })
    .click();
  const [gift] = await giftsOf(org.organisationId);
  await giver.waitForURL(new RegExp(`/gift/${gift!.giftId}$`));
  await expect(
    giver.getByRole('main').getByText(gift!.reference),
  ).toBeVisible();
  await giverWindow.close();
  expect(gift).toMatchObject({ route: 'collect' });

  // 3. The worker sends the gift's transfer to the organisation's account (inside the no-wait
  // allowance, so nothing waits). Waiting is on the row, not on a clock. The worker's transfer job
  // runs every 2 minutes, so a gift that lands just after a run waits up to that long.
  await expect
    .poll(
      async () =>
        (
          await sql<{ status: string }>(
            `SELECT status FROM collect_transfers WHERE gift_id = $1`,
            [gift!.giftId],
          )
        )[0]?.status,
      { timeout: 150_000, intervals: [1_000, 2_000, 5_000] },
    )
    .toBe('paid');

  // 4. The owner withdraws ₦100,000 with a code emailed to them.
  await page.goto(`/dashboard/giving/settlement?org=${org.organisationId}`);
  await expect(
    page.getByRole('heading', { name: COPY.settlement.title, level: 1 }),
  ).toBeVisible();
  await page.getByTestId('giving-withdraw-open').click();
  const sheet = page.getByRole('region', { name: COPY.withdraw.title });
  await expect(sheet.getByText(COPY.withdraw.states.readyTitle)).toBeVisible();
  await sheet.getByLabel(COPY.withdraw.amountLabel).fill('100000');
  await sheet.getByRole('button', { name: COPY.withdraw.continue }).click();
  await sheet
    .getByLabel(COPY.withdraw.codeLabel)
    .fill(
      await emailedCode(
        page,
        who.email,
        'Confirm your organisation’s withdrawal',
      ),
    );
  await sheet.getByRole('button', { name: /^Withdraw ₦/ }).click();
  await expect(sheet.getByText(COPY.withdraw.doneTitle)).toBeVisible();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: COPY.withdraw.doneClose }).click();

  // 5. Settlement adds up: Given less Fees is Paid out plus Pending, and the withdrawal is listed.
  await page.reload();
  const totals = page.getByTestId('settlement-totals');
  await expect(total(totals, 'given')).toContainText('₦150,000');
  await expect(detail(totals, COPY.settlement.rows.giftFees)).toContainText(
    '₦4,500',
  );
  await expect(
    detail(totals, COPY.settlement.rows.withdrawalFees),
  ).toContainText('₦50');
  // Fees and Pending show only their lines (no figure of their own): sum the lines' figures.
  const linesOf = async (row: string) =>
    (await totals.locator(`[data-row="${row}"] dd`).allTextContents())
      .map(koboOf)
      .reduce((sum, kobo) => sum + kobo, 0n);
  const given = koboOf((await total(totals, 'given').textContent()) ?? '');
  const paidOut = koboOf((await total(totals, 'paidOut').textContent()) ?? '');
  const fees = await linesOf('fees');
  const pending = await linesOf('pending');
  // ₦4,500 gift fee (3% of ₦150,000) and the ₦50 withdrawal fee.
  expect(fees).toBe(455_000n);
  expect(given - fees).toBe(paidOut + pending);
  // The row shows what reaches the bank: the ₦100,000 asked less the ₦50 fee, with the fee apart.
  const withdrawals = page.getByTestId('settlement-withdrawals');
  await expect(withdrawals.getByRole('row')).toHaveCount(2);
  const row = withdrawals.getByRole('row').nth(1);
  await expect(row.locator('td').nth(1)).toHaveText('₦99,950');
  await expect(row.locator('td').nth(2)).toHaveText('₦50');

  // The gift's timeline ends in Paid out, saying where the money went.
  await page.goto(
    `/dashboard/giving/gifts/${gift!.giftId}?org=${org.organisationId}`,
  );
  const step = page.getByTestId('giving-gift-paid-out');
  await expect(step).toContainText(COPY.gift.paidOut);
  await expect(step).toContainText(COPY.gift.paidOutToAccount);
});
