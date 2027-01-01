import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { enrolOwner, sql, withDatabase } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// A tip from abroad, end to end on the pretend partner (ADR-0018): the real tip page, quote, payment
// page, webhook, books, receipt, the creator's Tips and the staff refund panel. What each state looks
// like is in the other abroad-*.spec.ts. The switches are for everyone, so nothing may run beside these: @alone.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['own_checkout', 'public_redesign', 'dollar_tips']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );

let handle = '';
let creator: Page;
let staff: Page;
let tipId = '';
const errors: string[] = [];

test.beforeAll(async ({ browser }, testInfo) => {
  type Transacts = {
    transaction: (run: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
  };
  await withDatabase((db, ops) =>
    (db as Transacts).transaction((tx) =>
      ops.setDollarTips(tx, {
        cardRateBps: 650,
        cardFixedMinor: '43',
        minMinor: '500',
        cushionBps: 100,
        actorId: null,
        approvedBy: null,
        reason: 'Set by the e2e test',
      }),
    ),
  );
  // Both sign in before the switches turn on: the redesign has its own sign-in page.
  staff = await (await browser.newContext()).newPage();
  await enrolOwner(staff, testInfo);
  creator = await (await browser.newContext()).newPage();
  ({ handle } = await signUpRecipient(creator, testInfo));
  handle = handle.toLowerCase();
  const rows = await sql(
    `UPDATE profiles SET collection_mode = 'collect' WHERE handle_lower = $1 RETURNING id`,
    [handle],
  );
  expect(rows).toHaveLength(1);
  await setSwitches(true);
  // The API keeps switches for up to 15 seconds.
  await expect
    .poll(
      async () => {
        const answer = await fetch(`${API_ORIGIN}/v1/profiles/${handle}`);
        const body = (await answer.json()) as {
          data?: { dollars?: { minMinor: string } };
        };
        return body.data?.dollars?.minMinor;
      },
      { timeout: 40_000, intervals: [2000] },
    )
    .toBe('500');
});
test.afterAll(async () => {
  await setSwitches(false);
  await creator?.context().close();
  await staff?.context().close();
});

test('a supporter pays $10 by card, and the receipt says what the card paid @alone', async ({
  page,
}) => {
  page.on('pageerror', (error) => errors.push(error.message));
  await redesignOn(page);
  await page.goto(`/@${handle}`);
  await page.getByRole('button', { name: /Pay in dollars/ }).click();
  await page.getByRole('radio', { name: '$10' }).check({ force: true });
  await page.getByRole('button', { name: 'Tip $10' }).click();
  await page.waitForURL(/\/pay\/[^/?#]+/);
  tipId = new URL(page.url()).pathname.split('/')[2]!;
  await expect(page.locator('[data-pay="form"]')).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    page.getByText('Your $10 tip, plus a $1.16 card fee'),
  ).toBeVisible();
  await expect(page.locator('main')).not.toContainText('₦');
  await page.getByLabel('Email for this payment').fill('ngozi@example.com');
  const card = page.frameLocator('iframe[title="Card"]');
  await card.getByLabel('Card number').fill('4242424242424242');
  await card.getByLabel('Expiry date').fill('12 / 30');
  await card.getByLabel('Security code').fill('123');
  await page.getByRole('button', { name: 'Pay $11.16' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: /has your tip$/ }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('main')).toContainText('$11.16');
  await expect(page.locator('main')).not.toContainText('₦');
  expect(errors).toEqual([]);

  // The books: dollars in USD, naira in NGN, each balanced, and nothing scheduled for the creator yet.
  const lines = await sql<{ currency: string; code: string; minor: string }>(
    `SELECT l.currency, a.code, sum(CASE e.side WHEN 'debit' THEN e.amount_minor ELSE -e.amount_minor END)::text AS minor
       FROM ledger_transactions l JOIN ledger_entries e ON e.transaction_id = l.id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE l.tip_id = $1 GROUP BY 1, 2`,
    [tipId],
  );
  for (const currency of ['USD', 'NGN'])
    expect(
      lines
        .filter((l) => l.currency === currency)
        .reduce((sum, l) => sum + Number(l.minor), 0),
      currency,
    ).toBe(0);
  const of = (currency: string, code: string) =>
    lines.find((l) => l.currency === currency && l.code === code)?.minor;
  expect(of('USD', 'currency_exchange')).toBe('-1000');
  const [quoted] = await sql<{ net: string }>(
    `SELECT q.recipient_net_minor::text AS net FROM tips t
       JOIN payment_intents i ON i.id = t.intent_id JOIN tip_quotes q ON q.id = i.quote_id
      WHERE t.id = $1`,
    [tipId],
  );
  expect(of('NGN', 'awaiting_exchange')).toBe(quoted!.net);
  expect(of('NGN', 'recipient_payable')).toBe(`-${quoted!.net}`);
  expect(
    await sql(`SELECT id FROM collect_transfers WHERE tip_id = $1`, [tipId]),
  ).toHaveLength(0);
});

test('the creator sees naira, and that it came from abroad @alone', async () => {
  await redesignOn(creator);
  await creator.goto(`${WEB_ORIGIN}/dashboard/tips`);
  await creator.getByRole('button', { name: /^From abroad 1/ }).click();
  await expect(creator.locator('.dr-row')).toHaveCount(1);
  await creator.locator('.dr-row').first().click();
  const sheet = creator.getByTestId('tip-sheet');
  await expect(sheet).toContainText('Your page, abroad');
  await expect(sheet).toContainText('₦');
  await expect(creator.locator('body')).not.toContainText('$');
});

test('staff see the dollars a refund gives back @alone', async () => {
  const page = staff;
  await page.goto(`${WEB_ORIGIN}/ops/search`);
  await page.getByLabel('Search').fill(tipId);
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page
    .getByRole('heading', { name: 'Tips' })
    .locator('..')
    .getByRole('listitem')
    .filter({ hasText: tipId });
  await row.getByRole('button', { name: 'Refund tip…' }).click();
  await expect(row.getByTestId('tip-refund')).toContainText(
    'The supporter gets back $9.50. TipMe’s fee and the card fee are kept.',
  );
});

test('staff read the settings in force, and the rate read for the tip @alone', async () => {
  const page = staff;
  await page.goto(`${WEB_ORIGIN}/ops/plan-fees/dollar-tips`);
  await expect(
    page
      .getByText('Card cost 6.5% + $0.43, smallest tip $5, 1% off the rate')
      .first(),
  ).toBeVisible();
  await expect(page.getByText('₦1,485 for $1', { exact: true })).toBeVisible();
});
