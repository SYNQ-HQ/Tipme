import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import type {
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '../../packages/contracts/src/index';
import { standInBanks } from './bank-fixtures';
import { accountOf } from './business-fixtures';
import { seedOrganisation, seedOrganisationBank } from './giving-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// Giving's Money, its withdrawal and its bank in the redesign (batch 9, approved 27 Dec 2026). The
// organisation, the role and the saved bank are real; the totals, the withdrawals, the quote, the
// codes and every request that would move money are answered here in the API's shapes, so nothing
// reaches a bank or a payment partner. The real flow end to end stays in giving-settlement.spec.ts.

type Role = 'owner' | 'hq_admin' | 'finance' | 'branch_admin';
const main = (page: Page) => page.locator('main.dr');
const money = (page: Page) =>
  main(page).getByRole('region', { name: 'Money', exact: true });
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};

/** How well the words of one element stand out from what is painted behind them. */
const contrast = (locator: Locator) =>
  locator.evaluate((node) => {
    const paint = document.createElement('canvas').getContext('2d', {
      willReadFrequently: true,
    })!;
    const rgba = (colour: string) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = colour;
      paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const light = ([r, g, b]: number[]) => {
      const part = (value: number) => {
        const s = value / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * part(r!) + 0.7152 * part(g!) + 0.0722 * part(b!);
    };
    let behind = [255, 255, 255];
    for (let up: Element | null = node; up; up = up.parentElement) {
      const under = rgba(getComputedStyle(up).backgroundColor);
      if (under[3]! < 255) continue;
      behind = under;
      break;
    }
    const [a, b] = [light(rgba(getComputedStyle(node).color)), light(behind)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });

async function at(
  page: Page,
  testInfo: TestInfo,
  role: Role = 'owner',
  extra: Partial<Parameters<typeof seedOrganisation>[0]> = {},
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    name: 'Bright Steps',
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'yaba', name: 'Yaba' }],
    ...extra,
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? seeded.branches.yaba : null,
      ],
    );
  await redesignOn(page);
  return seeded;
}

type Totals = Extract<OrganisationSettlement, { scope: 'organisation' }>;
const TOTALS: Totals = {
  scope: 'organisation',
  totals: {
    givenMinor: '218400000',
    giftFeesMinor: '5460000',
    withdrawalFeesMinor: '40000',
    paidOutMinor: '185000000',
    pending: {
      heldMinor: '6050000',
      inAccountMinor: '9850000',
      inWithdrawalMinor: '12000000',
    },
  },
  differences: [],
};
const NOTHING: Totals = {
  ...TOTALS,
  totals: {
    givenMinor: '0',
    giftFeesMinor: '0',
    withdrawalFeesMinor: '0',
    paidOutMinor: '0',
    pending: { heldMinor: '0', inAccountMinor: '0', inWithdrawalMinor: '0' },
  },
};
const row = (
  n: number,
  status: OrganisationWithdrawalRow['status'],
  amounts: [string, 'processing' | 'paid' | 'failed'][],
): OrganisationWithdrawalRow => ({
  groupId: `00000000-0000-7000-8000-00000000a00${n}`,
  reference: `TMW-0000-A00${n}`,
  createdAt: `2026-12-${20 - n}T09:00:00Z`,
  amountMinor: amounts
    .reduce((sum, [minor]) => sum + BigInt(minor), BigInt(0))
    .toString(),
  feeMinor: '5000',
  parts: amounts.map(([amountMinor, state]) => ({
    amountMinor,
    status: state,
  })),
  status,
});
const ROWS = [
  row(1, 'on_the_way', [['12000000', 'processing']]),
  row(2, 'paid', [['30000000', 'paid']]),
  row(3, 'part_paid', [
    ['20000000', 'paid'],
    ['5000000', 'failed'],
  ]),
  row(4, 'failed', [['18000000', 'failed']]),
];
const READY: WithdrawalQuoteResponse = {
  state: 'ready',
  withdrawableMinor: '9850000',
  ledgerMinor: '9850000',
  providerMinor: '9850000',
  feeMinor: '5000',
  capsMinor: ['9850000'],
  partial: false,
  bankDetailsNeeded: false,
  heldElsewhere: false,
  feePaidBy: 'user',
  ordinalToday: 1,
  freePerDay: 0,
  destination: { bankName: 'Guaranty Trust Bank', last4: '6789' },
  inReview: false,
};

type Answer = { status: number; json: unknown };
const ok = (data: unknown): Answer => ({ status: 200, json: { data } });
const refused = (status: number, code: string, message = code): Answer => ({
  status,
  json: { error: { code, message, reference: 'r' } },
});

/** Every call about the organisation's money, answered from what the test sets. */
async function answers(page: Page) {
  const state = {
    totals: ok(TOTALS),
    rows: ok({ rows: ROWS, next: ROWS[3]!.groupId }),
    more: ok({ rows: [row(5, 'paid', [['4000000', 'paid']])], next: null }),
    quote: ok(READY),
    code: ok({ sent: true }),
    asked: ok({ parts: [] }),
    /** Null: the bank's own calls are the server's. */
    bank: null as Answer | null,
    saved: ok(null),
    sent: [] as { body: unknown; key: string | null }[],
    codes: 0,
    quotes: 0,
    lists: 0,
    /** Set: a withdrawal's answer waits for it. */
    hold: null as Promise<void> | null,
  };
  await standInBanks(page);
  await page.route(
    (url) =>
      /\/v1\/giving\/organisations\/[^/]+\/settlement/.test(url.pathname),
    async (route: Route) => {
      const request = route.request();
      const url = new URL(request.url());
      const tail = url.pathname.replace(/^.*\/settlement/, '');
      const get = request.method() === 'GET';
      if (tail === '/bank/resolve')
        return route.fulfill(
          ok({ resolved: true, accountName: 'BRIGHT STEPS FOUNDATION' }),
        );
      if (tail === '/bank/code') return route.fulfill(state.code);
      if (tail === '/bank' && !get) return route.fulfill(state.saved);
      if (tail === '/bank')
        return state.bank ? route.fulfill(state.bank) : route.continue();
      if (tail === '/quote') {
        state.quotes += 1;
        return route.fulfill(state.quote);
      }
      if (tail === '/withdrawals/code') {
        state.codes += 1;
        return route.fulfill(state.code);
      }
      if (tail === '/withdrawals' && get) {
        state.lists += 1;
        return route.fulfill(
          url.searchParams.has('cursor') ? state.more : state.rows,
        );
      }
      if (tail === '/withdrawals') {
        state.sent.push({
          body: request.postDataJSON(),
          key: request.headers()['idempotency-key'] ?? null,
        });
        await state.hold;
        return route.fulfill(state.asked);
      }
      return route.fulfill(state.totals);
    },
  );
  return state;
}

test('money: what is ready, each withdrawal, and how it adds up @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  await seedOrganisationBank(organisationId);
  const state = await answers(page);
  // The old address leads here.
  await page.goto(`/dashboard/giving/settlement?org=${organisationId}`);
  await expect(page).toHaveURL(/\/dashboard\/giving\?org=.*#money$/);
  const part = money(page);
  await expect(part.getByText('Ready to withdraw')).toBeVisible();
  for (const line of [
    /Ready to withdraw.*₦98,500/,
    /On its way.*₦120,000/,
    /Not ready yet.*₦60,500/,
    /Bank account.*Guaranty Trust Bank ••6789/,
    /Given.*₦2,184,000/,
    /TipMe’s fees on gifts.*₦54,600/,
    /Withdrawal fees.*₦400/,
    /Paid to your bank.*₦1,850,000/,
    /Still to come.*₦279,000/,
  ])
    await expect(part).toContainText(line);
  await reads(page);

  const rows = part
    .getByRole('region', { name: 'Withdrawals' })
    .getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await rows.nth(2).getByRole('button').click();
  const sheet = page.getByRole('dialog', { name: 'Part of it came back' });
  for (const line of [
    /₦250,000/,
    /Payment 1, paid.*₦200,000/,
    /Payment 2, came back.*₦50,000/,
    /Bank transfer fee.*₦50/,
    /TMW-0000-A003/,
  ])
    await expect(sheet).toContainText(line);
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(rows.nth(2).getByRole('button')).toBeFocused();
  await part.getByRole('button', { name: 'Show more' }).click();
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(4).getByRole('button')).toBeFocused();

  state.rows = refused(500, 'INTERNAL_ERROR');
  await page.reload();
  await expect(part.getByText('They didn’t load.')).toBeVisible();
  state.rows = ok({ rows: [], next: null });
  await part.getByRole('button', { name: 'Try again' }).click();
  await expect(part.getByText('None yet.')).toBeVisible();
  state.totals = ok({
    ...TOTALS,
    differences: [{ kind: 'x', openedAt: '2026-12-20T09:00:00Z' }],
  });
  await page.reload();
  await expect(
    part.getByText('We’re checking a difference in our records.'),
  ).toBeVisible();
  state.totals = refused(500, 'INTERNAL_ERROR');
  await page.reload();
  await expect(part.getByText('That didn’t load.')).toBeVisible();
  await reads(page);
});

test('withdrawing: the amount, the emailed code, and on its way @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  await seedOrganisationBank(organisationId);
  const state = await answers(page);
  await page.goto('/dashboard/giving#money');
  const opener = money(page).getByRole('button', { name: 'Withdraw' });
  await opener.click();
  const sheet = page.getByRole('dialog');
  const amount = sheet.getByRole('textbox', {
    name: 'Amount to withdraw, in naira',
  });
  // All of it, until another amount is typed.
  await expect(amount).toHaveValue('98,500');
  await expect(sheet).toContainText(/You get.*₦98,450/);
  await expect(sheet).toContainText(/Bank transfer fee.*₦50/);
  await amount.fill('150000');
  await expect(sheet.getByText('You have ₦98,500 ready.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await amount.fill('40');
  await expect(
    sheet.getByText('That isn’t more than the ₦50 bank transfer fee.'),
  ).toBeVisible();
  await amount.fill('');
  await sheet.getByRole('button', { name: 'Continue' }).click();
  await expect(sheet.getByText(/^Enter an amount/)).toBeVisible();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: /^Everything/ }).click();
  await expect(amount).toHaveValue('98,500');

  // The code can't be sent: nothing was asked for, so it never says to check withdrawals.
  state.code = refused(500, 'INTERNAL_ERROR');
  await sheet.getByRole('button', { name: 'Continue' }).click();
  await expect(sheet.getByText(/^We couldn’t send your code/)).toBeVisible();
  state.code = ok({ sent: true });
  await sheet.getByRole('button', { name: 'Continue' }).click();
  await expect(
    sheet.getByRole('heading', { name: 'Check your email' }),
  ).toBeVisible();
  const code = sheet.getByRole('textbox', { name: '6-digit code' });
  await expect(code).toBeFocused();
  await expectAccessible(page);

  state.asked = refused(400, 'CODE_INVALID');
  await code.fill('111111');
  await sheet.getByRole('button', { name: 'Withdraw ₦98,500' }).click();
  await expect(sheet.getByText(/^That code isn’t right/)).toBeVisible();
  await sheet.getByRole('button', { name: 'New code' }).click();
  await expect(sheet.getByText('We’ve sent a new code.')).toBeVisible();

  // A limit only the server knows: back to the amount, with its words.
  state.asked = refused(
    409,
    'WITHDRAWAL_FIRST_CAP',
    'The first withdrawal can be up to ₦50,000',
  );
  await code.fill('222222');
  await sheet.getByRole('button', { name: 'Withdraw ₦98,500' }).click();
  await expect(
    sheet.getByText(/first withdrawal can be up to ₦50,000/),
  ).toBeVisible();
  await amount.fill('50000');
  await sheet.getByRole('button', { name: 'Continue' }).click();
  state.asked = ok({
    parts: [
      { amountMinor: '3000000', state: 'requested' },
      { amountMinor: '1995000', state: 'requested' },
    ],
  });
  await code.fill('333333');
  await sheet.getByRole('button', { name: 'Withdraw ₦50,000' }).click();
  await expect(
    sheet.getByRole('heading', { name: 'On its way' }),
  ).toBeVisible();
  await expect(sheet).toContainText('₦49,950');
  await expect(sheet).toContainText('To Guaranty Trust Bank ••6789.');
  await expect(sheet).toContainText('2 payments');
  await expectAccessible(page);
  expect(state.sent.at(-1)!.body).toEqual({
    amountMinor: '5000000',
    feePaidBy: 'user',
    emailCode: '333333',
  });
  // A new amount is a new request.
  expect(state.sent.at(-1)!.key).not.toBe(state.sent[0]!.key);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});

test('withdrawing: an answer that never came, no longer allowed, and why nothing can go', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  await seedOrganisationBank(organisationId);
  const state = await answers(page);
  await page.goto('/dashboard/giving#money');
  const opener = money(page).getByRole('button', { name: 'Withdraw' });
  const sheet = page.getByRole('dialog');
  await opener.click();
  await sheet.getByRole('button', { name: 'Continue' }).click();
  state.asked = refused(500, 'INTERNAL_ERROR');
  await sheet.getByRole('textbox', { name: '6-digit code' }).fill('123456');
  await sheet.getByRole('button', { name: 'Withdraw ₦98,500' }).click();
  await expect(
    sheet.getByRole('heading', { name: 'We’re not sure it went through' }),
  ).toBeVisible();
  await expect(sheet.getByRole('textbox')).toHaveCount(0);
  await expectAccessible(page);
  // To the withdrawals, read again. The list hasn't it: asked again, it is the same request.
  const before = state.lists;
  await sheet.getByRole('button', { name: 'See withdrawals' }).click();
  await expect(sheet).toBeHidden();
  await expect(
    money(page).getByRole('heading', { name: 'Withdrawals' }),
  ).toBeFocused();
  await expect.poll(() => state.lists).toBeGreaterThan(before);
  const again = async () => {
    await opener.click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await sheet.getByRole('textbox', { name: '6-digit code' }).fill('123456');
    await sheet.getByRole('button', { name: 'Withdraw ₦98,500' }).click();
    await sheet.getByRole('button', { name: 'See withdrawals' }).click();
    await expect(sheet).toBeHidden();
  };
  await again();
  expect(state.sent[1]!.key).toBe(state.sent[0]!.key);
  // The list has it now: the next is a new one.
  state.rows = ok({
    rows: [
      {
        ...row(1, 'on_the_way', [['9850000', 'processing']]),
        groupId: '00000000-0000-7000-8000-00000000b001',
      },
      ...ROWS,
    ],
    next: null,
  });
  await page.goto('/dashboard/giving#gifts');
  await page.goto('/dashboard/giving#money');
  await expect(
    money(page)
      .getByRole('region', { name: 'Withdrawals' })
      .getByRole('listitem'),
  ).toHaveCount(5);
  await again();
  expect(state.sent[2]!.key).not.toBe(state.sent[0]!.key);

  state.code = refused(403, 'GIVING_WITHDRAW_NOT_ALLOWED');
  await opener.click();
  await sheet.getByRole('button', { name: 'Continue' }).click();
  await expect(sheet).toContainText('Only the owner, and HQ admins');
  await expect(sheet.getByRole('textbox')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).click();

  for (const [quote, title] of [
    [
      { ...READY, withdrawableMinor: '0', ledgerMinor: '0' },
      'Nothing to withdraw yet',
    ],
    [{ ...READY, withdrawableMinor: '0' }, 'It can’t go right now'],
    [
      { ...READY, withdrawableMinor: '4000', ledgerMinor: '4000' },
      'Not enough to withdraw yet',
    ],
    [
      { state: 'paused', reason: 'switched_off', inReview: false },
      'Withdrawals are paused for now',
    ],
    [
      { state: 'provider_unavailable', inReview: false },
      'We can’t check your balance right now',
    ],
  ] as const) {
    state.quote = ok(quote);
    await opener.click();
    await expect(sheet.getByRole('heading', { name: title })).toBeVisible();
    await expect(sheet.getByRole('textbox')).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Done' }).click();
    await expect(sheet).toBeHidden();
  }
  // TipMe pays the fee.
  state.quote = ok({ ...READY, feeMinor: '0', feePaidBy: 'tipme' });
  await opener.click();
  await expect(sheet).toContainText('TipMe pays it');
  await expect(sheet).toContainText(/You get.*₦98,500/);
});

test('who sees what: Finance and HQ admins, a branch admin, and a paused organisation', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo, 'finance');
  await seedOrganisationBank(organisationId);
  const state = await answers(page);
  await page.goto('/dashboard/giving#money');
  const part = money(page);
  await expect(part).toContainText(
    'Only the owner, and HQ admins they choose, can withdraw.',
  );
  await expect(part.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
  await expect(part).toContainText('Guaranty Trust Bank ••6789');
  await expect(part.getByRole('button', { name: /^Bank account/ })).toHaveCount(
    0,
  );
  expect(state.quotes).toBe(0);
  await reads(page);

  const role = (to: string) =>
    sql(`UPDATE giving_admins SET role = $2 WHERE organisation_id = $1`, [
      organisationId,
      to,
    ]);
  await role('hq_admin');
  state.quote = refused(403, 'GIVING_WITHDRAW_NOT_ALLOWED');
  await page.reload();
  await expect(part).toContainText(
    'Only the owner can withdraw. They can let you do it too.',
  );
  state.quote = ok(READY);
  await page.reload();
  await expect(part.getByRole('button', { name: 'Withdraw' })).toBeVisible();

  await sql(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Checking a report.' WHERE id = $1`,
    [organisationId],
  );
  await page.reload();
  await expect(part).toContainText(
    'TipMe paused this organisation, so you can’t withdraw for now.',
  );
  await expect(part.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
  await reads(page);
});

test('a branch admin sees their branch’s given and fees, and nothing else', async ({
  page,
}, testInfo) => {
  await at(page, testInfo, 'branch_admin');
  const state = await answers(page);
  state.totals = ok({
    scope: 'branch',
    givenMinor: '41200000',
    giftFeesMinor: '1236000',
  });
  await page.goto('/dashboard/giving#money');
  const part = money(page);
  await expect(part).toContainText(/since the start.*₦412,000/);
  await expect(part).toContainText(/TipMe’s fees.*₦12,360/);
  await expect(part).toContainText(
    'Withdrawals are for the owner, HQ admins and Finance.',
  );
  await expect(part.getByText('Ready to withdraw')).toHaveCount(0);
  await reads(page);
});

test('Back mid-withdrawal leaves nothing behind, and asks for the same one again @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  await seedOrganisationBank(organisationId);
  const state = await answers(page);
  await page.goto('/dashboard/giving');
  const list = main(page).getByRole('navigation', { name: 'Giving' });
  const enter = () =>
    list.getByRole('link', { name: /^Money/ }).click({ timeout: 5000 });
  const sheet = page.getByRole('dialog');
  const send = async () => {
    await enter();
    await money(page).getByRole('button', { name: 'Withdraw' }).click();
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await sheet.getByRole('textbox', { name: '6-digit code' }).fill('123456');
    await sheet.getByRole('button', { name: 'Withdraw ₦98,500' }).click();
  };
  let answer = () => {};
  state.hold = new Promise((resolve) => (answer = resolve));
  await send();
  await expect.poll(() => state.sent.length).toBe(1);
  await page.goBack();
  await expect(sheet).toBeHidden();
  await enter();
  await expect(sheet).toBeHidden();
  await page.goBack();
  // It never says whether it arrived: the next try is the same request.
  state.asked = refused(500, 'INTERNAL_ERROR');
  answer();
  state.hold = null;
  await send();
  await expect.poll(() => state.sent.length).toBe(2);
  expect(state.sent[1]!.key).toBe(state.sent[0]!.key);
});

const BANK = {
  bankName: 'Guaranty Trust Bank',
  last4: '6789',
  nameCheck: 'matched',
  heldUntil: null,
  settingUp: false,
};
test('the owner adds the bank: its name, the code, refusals, saved @mobile', async ({
  page,
}, testInfo) => {
  await at(page, testInfo);
  const state = await answers(page);
  state.totals = ok(NOTHING);
  state.bank = ok(null);
  // The notice's own link opens the form.
  await page.goto('/dashboard/giving#bank');
  const sheet = page.getByRole('dialog', { name: 'Add bank account' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/#money$/);
  const part = money(page);
  await expect(part).toContainText('Where should gifts go?');
  await reads(page);
  await part.getByRole('button', { name: 'Add bank account' }).click();

  const pick = async () => {
    const small = await page.evaluate(
      () => matchMedia('(max-width: 40rem)').matches,
    );
    if (small) {
      await sheet.getByRole('button', { name: 'Bank' }).click();
      const banks = page.getByRole('dialog', { name: 'Choose your bank' });
      await banks
        .getByRole('combobox', { name: 'Search your bank' })
        .fill('guaranty');
      await banks.getByRole('option', { name: 'Guaranty Trust Bank' }).click();
    } else {
      await sheet.getByRole('combobox', { name: 'Bank' }).fill('guaranty');
      await sheet.getByRole('option', { name: 'Guaranty Trust Bank' }).click();
    }
  };
  await pick();
  const number = sheet.getByRole('textbox', { name: 'Account number' });
  await number.fill('01234');
  await number.blur();
  await expect(
    sheet.getByText('Enter the 10-digit account number.'),
  ).toBeVisible();
  await number.fill('0123456789');
  await expect(sheet).toContainText('BRIGHT STEPS FOUNDATION');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Email me a code' }).click();
  const coding = page.getByRole('dialog', { name: 'Check your email' });
  const code = coding.getByRole('textbox', { name: '6-digit code' });
  await expect(code).toBeFocused();
  await expectAccessible(page);
  state.saved = refused(400, 'CODE_INVALID');
  await code.fill('111111');
  await coding.getByRole('button', { name: 'Save bank account' }).click();
  await expect(coding.getByText(/^That code isn’t right/)).toBeVisible();

  // A name that isn't theirs: back to the account, with nothing kept.
  state.saved = refused(409, 'GIVING_BANK_NAME_MISMATCH');
  await code.fill('222222');
  await coding.getByRole('button', { name: 'Save bank account' }).click();
  await expect(sheet).toContainText('didn’t match your registered name');
  await expect(number).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(part).toContainText('That bank account wasn’t added');
  await reads(page);

  await part.getByRole('button', { name: 'Add bank account' }).click();
  await pick();
  await number.fill('0123456789');
  await sheet.getByRole('button', { name: 'Email me a code' }).click();
  state.saved = ok(BANK);
  await code.fill('333333');
  await coding.getByRole('button', { name: 'Save bank account' }).click();
  const saved = page.getByRole('dialog', { name: 'Bank account saved' });
  await expect(saved).toContainText('Guaranty Trust Bank ••6789');
  await expectAccessible(page);
  await saved.getByRole('button', { name: 'Done' }).click();
  await expect(
    part.getByRole('button', { name: /^Bank account.*6789/ }),
  ).toBeVisible();
});

test('a bank still waiting says so, and there is no Withdraw until it is ready', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  const state = await answers(page);
  const part = money(page);
  for (const [bank, title] of [
    [{ ...BANK, nameCheck: 'review' }, 'We’re checking the name on your bank'],
    [{ ...BANK, settingUp: true }, 'Your bank is being set up'],
    [
      {
        ...BANK,
        heldUntil: new Date(Date.now() + 86_400_000).toISOString(),
      },
      /^Withdrawals start tomorrow, \d\d:\d\d$/,
    ],
  ] as const) {
    state.bank = ok(bank);
    await page.goto(`/dashboard/giving?org=${organisationId}#money`);
    await page.reload();
    await expect(part.getByRole('heading', { name: title })).toBeVisible();
    // Another account can be ready while this one is set up: the server's answer decides.
    await expect(part.getByRole('button', { name: 'Withdraw' })).toHaveCount(
      'settingUp' in bank && bank.settingUp ? 1 : 0,
    );
    await reads(page);
  }
  // Done waiting: said on the way back to Money, with nothing opened again.
  state.bank = ok(BANK);
  await page.goto('/dashboard/giving#gifts');
  await page.goto('/dashboard/giving#money');
  await expect(part.getByRole('button', { name: 'Withdraw' })).toBeVisible();
  await expect(part.getByText(/^Withdrawals start/)).toHaveCount(0);
  // Changing it: the 24 hours are said once it is saved.
  await part.getByRole('button', { name: /^Bank account/ }).click();
  const change = page.getByRole('dialog', { name: 'Change bank account' });
  await expect(change).toBeVisible();
  // In the middle of the screen, as every sheet is on a computer.
  await expect
    .poll(async () => {
      const box = (await change.boundingBox())!;
      const height = page.viewportSize()!.height;
      return Math.abs(box.y - (height - box.height) / 2);
    })
    .toBeLessThan(2);

  // Asked for once: the panel here, not the notice above it as well.
  state.bank = ok(null);
  await page.goto('/dashboard/giving#money');
  await page.reload();
  await expect(part).toContainText('Where should gifts go?');
  await expect(main(page)).not.toContainText('Bright Steps is verified');

  // The dark look: the bank's field and its list can be read.
  await page.evaluate(() => localStorage.setItem('tm-dash-look', 'dark'));
  await page.reload();
  await part.getByRole('button', { name: 'Add bank account' }).click();
  const add = page.getByRole('dialog', { name: 'Add bank account' });
  const field = add.getByRole('combobox', { name: 'Bank' });
  await expect(field).toBeVisible();
  expect(await contrast(field)).toBeGreaterThan(4.5);
  await field.fill('guaranty');
  const option = add.getByRole('option', { name: 'Guaranty Trust Bank' });
  await expect(option).toBeVisible();
  expect(await contrast(option)).toBeGreaterThan(4.5);
  await option.click();
  expect(await contrast(field)).toBeGreaterThan(4.5);
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await part.getByRole('button', { name: 'Add bank account' }).click();
  const trigger = add.getByRole('button', { name: 'Bank' }).locator('span');
  expect(await contrast(trigger)).toBeGreaterThan(4.5);
  await add.getByRole('button', { name: 'Bank' }).click();
  const list = page.getByRole('dialog', { name: 'Choose your bank' });
  await expect(list.getByRole('option').first()).toBeVisible();
  for (const said of [
    list.getByRole('option').first(),
    list.getByRole('heading', { name: 'Choose your bank' }),
    list.getByRole('combobox'),
  ])
    expect(await contrast(said)).toBeGreaterThan(4.5);
  await expectAccessible(page);
});

test('hidden amounts are nowhere in Money or its sheets; a new organisation waits for TipMe', async ({
  page,
}, testInfo) => {
  const { organisationId } = await at(page, testInfo);
  await seedOrganisationBank(organisationId);
  await answers(page);
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto('/dashboard/giving#money');
  const part = money(page);
  await expect(part.getByText('Amount hidden').first()).toBeAttached();
  await expect(part).not.toContainText(/₦\s?\d/);
  await part.getByRole('button', { name: 'Withdraw' }).click();
  const sheet = page.getByRole('dialog');
  const amount = sheet.getByRole('textbox', {
    name: 'Amount to withdraw, in naira',
  });
  await expect(amount).toHaveValue('');
  await amount.fill('150000');
  await expect(
    sheet.getByText('That’s more than you can withdraw now.'),
  ).toBeVisible();
  // Chosen with the button: dots, not digits.
  await sheet.getByRole('button', { name: /^Everything/ }).click();
  await expect(amount).toHaveAttribute('data-masked');
  await expect(sheet).not.toContainText('98,');

  await sql(
    `UPDATE giving_organisations SET status = 'pending' WHERE id = $1`,
    [organisationId],
  );
  await page.reload();
  await expect(part).toContainText('Add your bank after TipMe verifies you');
  await reads(page);
});
