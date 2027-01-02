import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import type {
  OpsTransactionKind,
  OpsTransactionsPage,
} from '../../packages/contracts/src';
import { payAtBusiness } from './business-fixtures';
import { ok, refuse } from './developer-stubs';
import { expectAccessible, signUpRecipient } from './helpers';
import { fits } from './ops-fits';
import { enrolOwner, saveBank, sql, takeGrantedOwners } from './ops-helpers';
import {
  DETAILS,
  LISTS,
  LONG_TIPS,
  NO_TIPS,
  PEOPLE,
  WHO,
} from './ops-money-samples';
import { posterOn } from './poster-preview';
import { WEB_ORIGIN } from './stack';

// Transactions and one person's money in the admin (board batch 54, approved 2 Jan 2027). Reading
// only. One test reads real rows made through the API; the others answer with the board's made-up
// people (ops-money-samples.ts) so every state can be opened, in the admin's three looks.

// A test's own owners go when it ends, so nobody else's approvals mail them (ops-staff.spec.ts).
test.beforeEach(() => {
  takeGrantedOwners();
});
test.afterEach(async () => {
  const emails = takeGrantedOwners();
  if (emails.length === 0) return;
  await sql(
    `UPDATE staff s SET revoked_at = now() FROM users u
      WHERE u.id = s.user_id AND s.revoked_at IS NULL
        AND lower(u.email) = ANY($1::text[])`,
    [emails.map((email) => email.toLowerCase())],
  );
});

type Look = 'redesign' | 'poster' | 'plain';
const MAIN: Record<Look, string> = {
  redesign: 'main.opr',
  poster: 'main.dps.ops-dps',
  plain: '.ops-frame__content',
};
/** One of the admin's looks, in this browser only (never the lane's shared switch). */
async function wear(page: Page, look: Look) {
  if (look === 'poster') await posterOn(page);
  if (look === 'redesign')
    await page.context().addCookies([
      // OPS_REDESIGN_COOKIE in apps/web/src/lib/ops-redesign.ts.
      { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
    ]);
}

/** Photos for the review only when GIVE_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string, fullPage = true) {
  const dir = process.env.GIVE_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      fullPage,
      caret: 'hide',
    });
  }
}

const LIST = /\/v1\/ops\/transactions(\?|$)/;
const ONE = /\/v1\/ops\/transactions\/(\w+)\/[\w-]+$/;
const kindOf = (route: Route) =>
  new URL(route.request().url()).searchParams.get('kind') as OpsTransactionKind;

/** Every list and every sheet, as the board's. */
async function boardLists(page: Page) {
  await page.route(LIST, (route) => ok(route, LISTS[kindOf(route)]));
  await page.route(ONE, (route) =>
    ok(
      route,
      DETAILS[ONE.exec(route.request().url())![1] as OpsTransactionKind],
    ),
  );
}
const MONEY = /\/v1\/ops\/(users|businesses)\/[\w-]+\/money$/;
const PARTNER = /\/v1\/ops\/(users|businesses)\/[\w-]+\/money\/partner$/;
async function boardPerson(page: Page, state: keyof typeof PEOPLE) {
  await page.unroute(MONEY);
  await page.unroute(PARTNER);
  await page.route(MONEY, (route) => ok(route, PEOPLE[state].money));
  await page.route(PARTNER, (route) => ok(route, PEOPLE[state].partner));
}
/** The signed-in member of staff, holding only these. */
const holding = (page: Page, permissions: string[]) =>
  page.route('**/v1/ops/me', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { data: { ...body.data, role: 'r', permissions } },
    });
  });

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, level: 1 });
const sheet = (page: Page, testId = 'transaction-sheet') =>
  page.getByTestId(testId);
const PERSON = `/ops/users/${randomUUID()}/money`;
const BUSINESS = `/ops/businesses/${randomUUID()}/money`;

test('a real tip and a failed withdrawal: found by username, opened, and then all of that person’s money', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const theirs = await browser.newContext();
  const who = await signUpRecipient(await theirs.newPage(), testInfo);
  await theirs.close();
  const { tipId } = await payAtBusiness(request, {
    handle: who.handle,
    amountMinor: '500000',
  });
  await saveBank(who.handle, 'GTBank', '4821');
  const [profile] = await sql<{ id: string; user_id: string }>(
    'SELECT id, user_id FROM profiles WHERE handle = $1',
    [who.handle],
  );
  await sql(
    `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
            idempotency_key, request_fingerprint)
     VALUES (gen_random_uuid(), $1, 'NGN', 200000, 'FAILED', 'mock',
             gen_random_uuid()::text, 'e2e-transactions')`,
    [profile!.id],
  );
  await expect(async () => {
    const [tip] = await sql<{ status: string }>(
      'SELECT status FROM tips WHERE id = $1',
      [tipId],
    );
    expect(tip?.status).toBe('SUCCEEDED');
  }).toPass({ timeout: 15_000 });

  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  const { email } = await enrolOwner(page, testInfo);
  await page.goto('/ops/transactions');
  await expect(heading(page, 'Transactions')).toBeVisible();
  await page
    .getByRole('searchbox', { name: 'Search transactions' })
    .fill(`@${who.handle}`);
  const table = page.getByRole('table', { name: 'Transactions' });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table).toContainText('₦5,000');
  await expect(table).toContainText('Paid');

  // The same search on the next tab, and the address holds both.
  await page.getByRole('button', { name: 'Withdrawals' }).click();
  await expect(table).toContainText('Failed');
  await expect(table).toContainText('₦2,000');
  await expect(page).toHaveURL(/kind=withdrawals/);
  await page.reload();
  await expect(table).toContainText('Failed');
  await page.goBack();
  await expect(table).toContainText('₦5,000');

  await table.getByRole('button', { name: new RegExp(who.handle) }).click();
  await expect(sheet(page)).toContainText(`@${who.handle}`);
  await expect(sheet(page)).toContainText('What happened');
  await sheet(page).getByRole('link', { name: 'Open their money' }).click();
  await expect(page).toHaveURL(`/ops/users/${profile!.user_id}/money`);
  const went = page.getByRole('region', { name: 'Where their money went' });
  await expect(went).toContainText('Tips paid to them₦5,000');
  await expect(page.getByText('GTBank ••4821').first()).toBeVisible();
  // Whoever reads someone's money is on the record, and so is the list.
  const actions = await sql<{ action: string }>(
    `SELECT DISTINCT e.action FROM audit_events e JOIN users u ON u.id = e.staff_user_id
      WHERE e.action IN ('transactions.listed', 'transaction.viewed', 'money.viewed')
        AND lower(u.email) = lower($1)`,
    [email],
  );
  expect(actions.map((one) => one.action).sort()).toEqual([
    'money.viewed',
    'transaction.viewed',
    'transactions.listed',
  ]);
});

test('Transactions in the redesign: the four lists, their sheets, and every state', async ({
  page,
}, testInfo) => {
  test.slow();
  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  await enrolOwner(page, testInfo);
  await boardLists(page);

  const TABS: [OpsTransactionKind, string, string, string][] = [
    ['tips', 'Tips', 'Adaeze Okon', 'Tip'],
    ['withdrawals', 'Withdrawals', 'Chidi Okafor', 'Withdrawal'],
    ['refunds', 'Refunds', 'Adaeze Okon', 'Refund'],
    ['pro', 'Pro payments', 'Kemi Lawal', 'Pro payment'],
  ];
  await page.goto('/ops/transactions');
  const table = page.getByRole('table', { name: 'Transactions' });
  for (const [kind, tab, first, title] of TABS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: tab, exact: true }).click();
    await expect(
      page.getByRole('button', { name: tab, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(table.locator('tbody tr')).toHaveCount(
      LISTS[kind].items.length,
    );
    await photo(page, `tx-${kind}`);
    await fits(page, `tx-${kind}`);
    await expectAccessible(page);

    await page.setViewportSize({ width: 1280, height: 900 });
    await table.getByRole('button', { name: new RegExp(first) }).click();
    await expect(
      sheet(page).getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    await expect(sheet(page)).toContainText('Reference');
    await photo(page, `sheet-${kind}`, false);
    await fits(page, `sheet-${kind}`, 'dialog[open]');
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
  }

  await page.unroute(LIST);
  let answer: OpsTransactionsPage | 'refused' = LONG_TIPS;
  await page.route(LIST, (route) =>
    answer === 'refused'
      ? refuse(route, 500, { code: 'INTERNAL', message: 'x' })
      : ok(route, answer),
  );
  await page.goto('/ops/transactions');
  await expect(table.locator('tbody tr')).toHaveCount(6);
  await photo(page, 'tx-long');
  await fits(page, 'tx-long');

  answer = NO_TIPS;
  await page.goto('/ops/transactions');
  await expect(page.getByText('No tips yet.')).toBeVisible();
  await photo(page, 'tx-empty');
  await fits(page, 'tx-empty');
  await page.goto('/ops/transactions?status=failed');
  await expect(page.getByText('No tips match.')).toBeVisible();
  await photo(page, 'tx-none');
  await fits(page, 'tx-none');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/ops\/transactions$/);

  answer = 'refused';
  await page.goto('/ops/transactions?status=paid');
  await expect(page.getByText('We couldn’t load the list')).toBeVisible();
  await photo(page, 'tx-error');
  await fits(page, 'tx-error');
  answer = LISTS.tips;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(table.locator('tbody tr')).toHaveCount(6);
  // The filter was kept.
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue(
    'paid',
  );
});

test('one person’s money in the redesign: whether they can withdraw and why, in every state', async ({
  page,
}, testInfo) => {
  test.slow();
  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  await enrolOwner(page, testInfo);
  await boardLists(page);

  const STATES: [keyof typeof PEOPLE, string, string][] = [
    ['fine', 'Adaeze Okon', 'Can they withdraw? Yes'],
    ['cant', 'Chidi Okafor', 'Can they withdraw? No'],
    ['nobank', 'Halima Sani', 'Can they withdraw? No'],
    ['never', 'Ngozi Eze', 'Can they withdraw? No'],
    ['mismatch', 'Adaeze Okon', 'Can they withdraw? Yes'],
    ['silent', 'Adaeze Okon', 'Can they withdraw? Probably'],
    ['stopped', 'Adaeze Okon', 'Can they withdraw? No'],
    ['business', 'The Yellow Chilli', 'Can they withdraw? Yes'],
  ];
  for (const [state, name, title] of STATES) {
    await boardPerson(page, state);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(state === 'business' ? BUSINESS : PERSON);
    await expect(heading(page, name)).toBeVisible();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await photo(page, `person-${state}`);
    await fits(page, `person-${state}`);
    await expectAccessible(page);
  }

  // Their latest opens the same sheet, which doesn't offer the page it is already on.
  await boardPerson(page, 'cant');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(PERSON);
  await page.getByRole('button', { name: /^Withdrawal to Opay/ }).click();
  await expect(sheet(page)).toContainText('wouldn’t correct it');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Stop…' }).click();
  await expect(sheet(page, 'stop-sheet')).toBeVisible();
  await photo(page, 'person-stop-sheet', false);
  await fits(page, 'person-stop-sheet', 'dialog[open]');
  await page.keyboard.press('Escape');

  // TipMe's own records show while the payment partner is still being asked.
  await page.unroute(PARTNER);
  let say: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => (say = resolve));
  await page.route(PARTNER, async (route) => {
    await asked;
    await ok(route, PEOPLE.cant.partner);
  });
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Where their money went' }),
  ).toContainText('₦40,000');
  await expect(
    page.getByRole('region', { name: 'Can they withdraw?' }),
  ).toContainText('Checking…');
  say();
  await expect(
    page.getByRole('heading', { name: 'Can they withdraw? No' }),
  ).toBeVisible();

  for (const [status, words] of [
    [500, 'We couldn’t load their money'],
    [404, 'Nobody here'],
  ] as const) {
    await page.unroute(MONEY);
    await page.route(MONEY, (route) =>
      refuse(route, status, { code: 'X', message: 'x' }),
    );
    await page.goto(PERSON);
    await expect(page.getByText(words)).toBeVisible();
    await photo(page, `person-${status}`);
    await fits(page, `person-${status}`);
  }
});

for (const look of ['poster', 'plain'] as const)
  test(`both screens in the ${look} look`, async ({ page }, testInfo) => {
    test.slow();
    await wear(page, look);
    await page.setViewportSize({ width: 1280, height: 900 });
    await enrolOwner(page, testInfo);
    await boardLists(page);
    await boardPerson(page, 'cant');
    const main = page.locator(MAIN[look]);

    await page.goto('/ops/transactions?kind=withdrawals');
    await expect(main).toBeVisible();
    await expect(heading(page, 'Transactions')).toBeVisible();
    await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(6);
    await photo(page, `${look}-tx`);
    // The poster's tables slide inside their card, as every one of its lists does.
    await fits(page, `${look}-tx`, '.ops-tx', { tables: look === 'poster' });
    await expectAccessible(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: /Chidi Okafor/ }).click();
    await expect(sheet(page)).toContainText('2F90BE');
    await photo(page, `${look}-sheet`, false);
    await fits(page, `${look}-sheet`, 'dialog[open]');
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(PERSON);
    await expect(heading(page, 'Chidi Okafor')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Can they withdraw? No' }),
    ).toBeVisible();
    await photo(page, `${look}-person`);
    await fits(page, `${look}-person`, '.ops-tx', {
      tables: look === 'poster',
    });
    await expectAccessible(page);
  });

test('each screen asks for its own permission, and reads nothing without it', async ({
  page,
}, testInfo) => {
  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  await enrolOwner(page, testInfo);
  const read: string[] = [];
  page.on('request', (one) => {
    if (LIST.test(one.url()) || MONEY.test(one.url())) read.push(one.url());
  });

  await holding(page, ['private.view']);
  await page.goto('/ops/transactions');
  await expect(page.getByText('Not part of your role')).toBeVisible();
  await expect(page.getByText(/“search.view” permission/)).toBeVisible();
  await photo(page, 'tx-role');

  await page.unroute('**/v1/ops/me');
  await holding(page, ['search.view']);
  await page.goto(PERSON);
  await expect(page.getByText(/“private.view” permission/)).toBeVisible();
  await photo(page, 'person-role');
  expect(read).toEqual([]);

  // With the lists but not people's money, a transaction opens and offers neither money nor a refund.
  await boardLists(page);
  await page.goto('/ops/transactions');
  await page.getByRole('button', { name: /Adaeze Okon/ }).click();
  await expect(sheet(page)).toContainText('8C41D7');
  await expect(sheet(page).getByRole('link')).toHaveCount(0);
  await expect(sheet(page).getByRole('button', { name: /Refund/ })).toHaveCount(
    0,
  );
});

test('a Pro month is refunded through the page card’s own request, with a reason', async ({
  page,
}, testInfo) => {
  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  await enrolOwner(page, testInfo);
  await boardLists(page);
  const asked: unknown[] = [];
  await page.route(/\/v1\/ops\/pro\/purchases\/[\w-]+\/refund$/, (route) => {
    if (route.request().method() === 'POST')
      asked.push(route.request().postDataJSON());
    return ok(route, { refundId: randomUUID() });
  });
  await page.goto('/ops/transactions?kind=pro');
  await page.getByRole('button', { name: new RegExp(WHO.kemi.name) }).click();
  await sheet(page).getByRole('button', { name: 'Refund…' }).click();
  await sheet(page)
    .getByLabel('What did the member ask, and how?')
    .fill('Asked by email within a day of paying');
  await sheet(page).getByRole('button', { name: 'Ask for the refund' }).click();
  await expect(sheet(page)).toContainText('Refund of ₦5,000 asked');
  expect(asked).toEqual([{ reason: 'Asked by email within a day of paying' }]);
});

test('from People, a member of staff opens that person’s money', async ({
  page,
}, testInfo) => {
  await wear(page, 'redesign');
  await page.setViewportSize({ width: 1280, height: 900 });
  await enrolOwner(page, testInfo);
  await page.goto('/ops/users?q=ada');
  await page.getByRole('button', { name: 'Ada Okafor' }).click();
  await page.getByRole('link', { name: 'See their money' }).click();
  await expect(page).toHaveURL(/\/ops\/users\/[\w-]+\/money$/);
  await page.getByRole('link', { name: '‹ People' }).click();
  await expect(page).toHaveURL(/\/ops\/users$/);
});
