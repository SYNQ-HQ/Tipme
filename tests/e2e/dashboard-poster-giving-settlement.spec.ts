import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import type {
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '../../packages/contracts/src/index';
import { GIVING_SETTLEMENT_COPY } from '../../packages/contracts/src/giving-settlement-copy';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Settlement behind the dashboard_poster switch (the Giving board's G6, approved 15 Dec
// 2026, on the purple scene; Withdraw a sheet on the theme's colours): /dashboard/giving/settlement
// picks it on the server while the switch is on, and today's page otherwise. Every read, role check,
// money rule and withdrawal step is today's (useGivingOrganisation, use-giving-settlement.ts).
//
// The organisation and the signed-in person's role are real (seeded); Settlement's own answers
// (totals, withdrawals, the quote, the code and the request) are the API's shapes, answered here, so
// every state on the board is reached and no withdrawal is ever made: nothing reaches a payment
// partner. The real flow end to end stays in giving-settlement.spec.ts. Behaviour only: how it looks
// is checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const COPY = GIVING_SETTLEMENT_COPY;
const S = COPY.settlement;
const W = COPY.withdraw;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/** The frame's theme, as its button sets it (the saved choice), without reloading the page. */
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
  await expect(page.locator('main.dps')).toHaveAttribute('data-theme', theme);
}

/** No sideways scroll at this width. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpgs, or the open sheet, when TIPME_UI_CHECKS=enforce.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const sheetOpen = await page.locator('dialog.dpgs-sheet[open]').count();
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include(sheetOpen ? 'dialog.dpgs-sheet' : '.dpgs')
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations (UI checks only), and a photo when GIVING_POSTER_SCREENS names a folder (never a
 * baseline, never in CI). A sheet is photographed as it shows (the screen); a page in full. Ends on
 * the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  const sheet = (await page.locator('dialog.dpgs-sheet[open]').count()) > 0;
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      // The sheet slides in over 0.45 s: photographed once it has landed.
      if (sheet) await page.waitForTimeout(600);
      await page.screenshot({
        style:
          viewport === PHONE
            ? '.dps-tabbar, .skip-link { visibility: hidden; }'
            : '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: !sheet,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}

type Role = 'owner' | 'hq_admin' | 'finance' | 'branch_admin' | 'viewer';

/** A signed-in person with a role at a fresh verified Giving Pro organisation with a branch. */
async function personAt(page: Page, testInfo: TestInfo, role: Role = 'owner') {
  // The live-events stream answers at once (its long poll holds pages).
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    plan: 'pro',
    name: 'Grace Assembly',
    branchesOn: true,
    branches: [{ slug: `north-${Date.now()}`, name: 'North branch' }],
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? Object.values(seeded.branches)[0] : null,
      ],
    );
  return { who, ...seeded };
}

const settlementUrl = (organisationId: string) =>
  `/dashboard/giving/settlement?org=${organisationId}`;

// ---- Settlement's answers (the API's shapes; example amounts in kobo) ----

const TOTALS: Extract<OrganisationSettlement, { scope: 'organisation' }> = {
  scope: 'organisation',
  totals: {
    givenMinor: '124000000',
    giftFeesMinor: '3720000',
    withdrawalFeesMinor: '15000',
    paidOutMinor: '90000000',
    pending: {
      heldMinor: '12000000',
      inAccountMinor: '13265000',
      inWithdrawalMinor: '5000000',
    },
  },
  differences: [],
};
const BRANCH: OrganisationSettlement = {
  scope: 'branch',
  givenMinor: '41200000',
  giftFeesMinor: '1236000',
};
const ROWS: OrganisationWithdrawalRow[] = [
  {
    groupId: '00000000-0000-7000-8000-00000000a001',
    reference: 'TMW-5R2K',
    createdAt: '2026-12-15T09:00:00Z',
    amountMinor: '5000000',
    feeMinor: '5000',
    parts: [{ amountMinor: '5000000', status: 'processing' }],
    status: 'on_the_way',
  },
  {
    groupId: '00000000-0000-7000-8000-00000000a002',
    reference: 'TMW-9P4D',
    createdAt: '2026-12-08T09:00:00Z',
    amountMinor: '40000000',
    feeMinor: '5000',
    parts: [
      { amountMinor: '25000000', status: 'paid' },
      { amountMinor: '15000000', status: 'paid' },
    ],
    status: 'paid',
  },
  {
    groupId: '00000000-0000-7000-8000-00000000a003',
    reference: 'TMW-3C7H',
    createdAt: '2026-12-01T09:00:00Z',
    amountMinor: '30000000',
    feeMinor: '5000',
    parts: [
      { amountMinor: '20000000', status: 'paid' },
      { amountMinor: '10000000', status: 'failed' },
    ],
    status: 'part_paid',
  },
  {
    groupId: '00000000-0000-7000-8000-00000000a004',
    reference: 'TMW-1A8M',
    createdAt: '2026-11-24T09:00:00Z',
    amountMinor: '20000000',
    feeMinor: '5000',
    parts: [{ amountMinor: '20000000', status: 'failed' }],
    status: 'failed',
  },
];
const LATER: OrganisationWithdrawalRow = {
  groupId: '00000000-0000-7000-8000-00000000a005',
  reference: 'TMW-7Q1Z',
  createdAt: '2026-11-10T09:00:00Z',
  amountMinor: '10000000',
  feeMinor: '5000',
  parts: [{ amountMinor: '10000000', status: 'paid' }],
  status: 'paid',
};

const READY: WithdrawalQuoteResponse = {
  state: 'ready',
  withdrawableMinor: '13265000',
  ledgerMinor: '13265000',
  providerMinor: '13265000',
  feeMinor: '5000',
  capsMinor: ['13265000'],
  partial: false,
  bankDetailsNeeded: false,
  heldElsewhere: false,
  feePaidBy: 'user',
  ordinalToday: 1,
  freePerDay: 0,
  destination: { bankName: 'Example Bank', last4: '1234' },
  inReview: false,
};
const QUOTES = {
  ready: READY,
  waiver: { ...READY, feeMinor: '0', feePaidBy: 'tipme' },
  inreview: { ...READY, inReview: true },
  nothing: { ...READY, withdrawableMinor: '0' },
  belowfee: { ...READY, withdrawableMinor: '4000' },
  nobank: { state: 'no_destination', inReview: false },
  bankcheck: { state: 'destination_pending', inReview: false },
  setup: { state: 'setup_needed', requirementsDue: [], inReview: false },
  paused: { state: 'paused', reason: 'switched_off', inReview: false },
  review: { state: 'paused', reason: 'review', inReview: false },
  nocheck: { state: 'provider_unavailable', inReview: false },
} satisfies Record<string, WithdrawalQuoteResponse>;

type Answer = { status: number; body?: unknown } | 'hold';

/**
 * Settlement's endpoints, answered from what the test sets: the totals, the withdrawals (a cursor
 * reads LATER), the quote, the code and the request. `hold` waits until `release()`. Every request
 * the page sends for a withdrawal is kept, so its body and key can be checked.
 */
async function answerSettlement(page: Page) {
  const state: {
    settlement: Answer;
    withdrawals: Answer;
    more: Answer;
    quote: Answer;
    code: Answer;
    request: Answer;
    /** Hold the withdrawal request's (mocked) answer until `release()`. */
    holdRequest: boolean;
    reads: number;
    requests: { body: unknown; key: string | null }[];
    codes: number;
  } = {
    settlement: { status: 200, body: { data: TOTALS } },
    withdrawals: {
      status: 200,
      body: { data: { rows: ROWS, next: ROWS[3]!.groupId } },
    },
    more: { status: 200, body: { data: { rows: [LATER], next: null } } },
    quote: { status: 200, body: { data: READY } },
    code: { status: 200, body: { data: { sent: true } } },
    request: { status: 500, body: { error: { code: 'INTERNAL_ERROR' } } },
    holdRequest: false,
    reads: 0,
    requests: [],
    codes: 0,
  };
  let release: () => void = () => {};
  let held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const answer = async (route: Route, with_: Answer) => {
    if (with_ === 'hold') {
      await held;
      return route.continue();
    }
    return route.fulfill({
      status: with_.status,
      contentType: 'application/json',
      body: JSON.stringify(with_.body ?? {}),
    });
  };
  const base = /\/v1\/giving\/organisations\/[^/]+\/settlement/;
  await page.route(
    (url) => base.test(url.pathname),
    async (route) => {
      const url = new URL(route.request().url());
      const tail = url.pathname.replace(/^.*\/settlement/, '');
      const method = route.request().method();
      if (tail === '' || tail === '/') {
        state.reads += 1;
        return answer(route, state.settlement);
      }
      if (tail === '/withdrawals' && method === 'GET')
        return answer(
          route,
          url.searchParams.has('cursor') ? state.more : state.withdrawals,
        );
      if (tail === '/quote') return answer(route, state.quote);
      if (tail === '/withdrawals/code') {
        state.codes += 1;
        return answer(route, state.code);
      }
      if (tail === '/withdrawals' && method === 'POST') {
        state.requests.push({
          body: route.request().postDataJSON(),
          key: route.request().headers()['idempotency-key'] ?? null,
        });
        if (state.holdRequest) await held;
        return answer(route, state.request);
      }
      // Anything else (the bank, Paid out) is never this page's: refused, so nothing real runs.
      return route.fulfill({ status: 404, body: '{}' });
    },
  );
  return {
    state,
    release: () => {
      release();
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
  };
}

const refusal = (status: number, code: string, message?: string) => ({
  status,
  body: { error: { code, ...(message ? { message } : {}) } },
});

test("@alone with the switch off, Settlement is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await personAt(page, testInfo);
  await answerSettlement(page);
  await page.goto(settlementUrl(organisationId));
  await expect(
    page.getByRole('heading', { level: 1, name: S.title }),
  ).toBeVisible();
  await expect(page.getByTestId('settlement-totals')).toContainText(
    '₦1,240,000',
  );
  await expect(
    page.getByTestId('settlement-withdrawals').getByRole('row'),
  ).toHaveCount(5);
  await expect(page.locator('.giving-settlement')).toBeVisible();
  // Today's Withdraw opens inline under the header, as a region, not the poster's sheet.
  await page.getByTestId('giving-withdraw-open').click();
  await expect(page.getByRole('region', { name: W.title })).toBeVisible();
  await expect(page.locator('dialog.dpgs-sheet')).toHaveCount(0);
  await expect(page.locator('.dpgs')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
  await expect(page.locator('main[data-scene], main[data-theme]')).toHaveCount(
    0,
  );
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Settlement again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner: the purple poster, Given big, stamps, tape, totals and every withdrawal’s slip', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state } = await answerSettlement(page);
    await page.goto(settlementUrl(organisationId));
    await expect(page.locator('main.dps')).toHaveAttribute(
      'data-scene',
      'purple',
    );
    const head = page.getByRole('region', { name: S.title });
    await expect(
      head.getByRole('link', { name: 'Back to Giving' }),
    ).toHaveAttribute('href', `/dashboard/giving?org=${organisationId}`);
    await expect(head.getByText('Grace Assembly')).toBeVisible();
    await expect(page.getByTestId('settlement-given')).toHaveText(
      /₦\s*1,240,000/,
    );
    await expect(head.getByText(S.lead)).toBeVisible();
    await expect(head.locator('em')).toHaveText('Given less fees');
    await expect(head.getByRole('button', { name: S.withdraw })).toBeVisible();
    const stamps = head.locator('.dp-stamp');
    await expect(stamps.nth(0)).toContainText('Paid out');
    await expect(stamps.nth(0)).toContainText('₦900,000');
    await expect(stamps.nth(1)).toContainText(S.rows.inAccount);
    await expect(stamps.nth(1)).toContainText('₦132,650');
    // The tape: the two newest withdrawals, then Paid out (hidden from screen readers: said above).
    const tape = page.locator('.dpgs-tapegap .dp-tape');
    await expect(tape).toHaveAttribute('aria-hidden', 'true');
    await expect(tape).toContainText('On its way ₦50,000');
    await expect(tape).toContainText('Paid ₦400,000');
    await expect(tape).toContainText('Paid out ₦900,000');

    // The totals: today's rows, the web adds nothing up.
    const totals = page.getByTestId('settlement-totals');
    const line = (row: string) => totals.locator(`[data-row="${row}"] dd`);
    await expect(line('given')).toHaveText('₦1,240,000');
    await expect(line('giftFees')).toHaveText('₦37,200');
    await expect(line('withdrawalFees')).toHaveText('₦150');
    await expect(line('paidOut')).toHaveText('₦900,000');
    await expect(line('held')).toHaveText('₦120,000');
    await expect(line('inAccount')).toHaveText('₦132,650');
    await expect(line('inWithdrawal')).toHaveText('₦50,000');
    await expect(totals.locator('[data-row="fees"] dt')).toHaveText('Fees');
    await expect(totals.locator('[data-row="pending"] dt')).toHaveText(
      'Pending',
    );

    // Each withdrawal a slip: reference, date, amount, fee, its status tag, and its parts.
    const list = page.getByTestId('settlement-withdrawals');
    const slips = list.locator('.dpgs-paper');
    await expect(slips).toHaveCount(4);
    const slip = (ref: string) => slips.filter({ hasText: ref });
    await expect(slip('TMW-5R2K')).toContainText('15 Dec');
    await expect(slip('TMW-5R2K')).toContainText('₦50,000');
    await expect(slip('TMW-5R2K')).toContainText('Fee ₦50');
    await expect(slip('TMW-5R2K').locator('.dpgs-tag-warn')).toHaveText(
      'On its way',
    );
    await expect(slip('TMW-9P4D').locator('.dpgs-tag-ok')).toHaveText('Paid');
    await expect(slip('TMW-9P4D').locator('.dpgs-parts li')).toHaveText([
      'Part 1 ₦250,000 · Paid',
      'Part 2 ₦150,000 · Paid',
    ]);
    await expect(slip('TMW-3C7H').locator('.dpgs-tag-warn')).toHaveText(
      COPY.withdrawals.status.part_paid,
    );
    await expect(slip('TMW-3C7H').locator('.dpgs-parts li').nth(1)).toHaveText(
      `Part 2 ₦100,000 · ${COPY.withdrawals.partStatus.failed}`,
    );
    await expect(slip('TMW-1A8M').locator('.dpgs-tag-bad')).toHaveText(
      COPY.withdrawals.status.failed,
    );
    // A single payment lists no parts.
    await expect(slip('TMW-5R2K').locator('.dpgs-parts')).toHaveCount(0);
    await atBothWidths(page, 'g6-1-owner');

    // The dark theme: the purple page is the same; the frame offers the switch back.
    await setTheme(page, 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await setTheme(page, 'light');

    // Show more: a page that fails says so in white and stays; the next try adds it.
    state.more = { status: 500, body: {} };
    const more = list.getByRole('button', { name: COPY.withdrawals.more });
    await more.click();
    await expect(
      list.getByRole('alert').filter({ hasText: COPY.withdrawals.loadFailed }),
    ).toBeVisible();
    await atBothWidths(page, 'g6-1b-more-failed');
    state.more = { status: 200, body: { data: { rows: [LATER], next: null } } };
    await more.click();
    await expect(slips).toHaveCount(5);
    await expect(more).toHaveCount(0);
  });

  test('@alone a difference being checked shows its slip under the stamps', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state } = await answerSettlement(page);
    state.settlement = {
      status: 200,
      body: {
        data: {
          ...TOTALS,
          differences: [
            { kind: 'giving_balance', openedAt: '2026-12-14T10:00:00Z' },
          ],
        },
      },
    };
    await page.goto(settlementUrl(organisationId));
    const head = page.getByRole('region', { name: S.title });
    const slip = head
      .getByRole('status')
      .filter({ hasText: S.differencesTitle });
    await expect(slip).toContainText(S.differences);
    await atBothWidths(page, 'g6-2-difference');
  });

  test('@alone Finance: the totals and withdrawals, no Withdraw, and no quote asked for', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, 'finance');
    let quotes = 0;
    page.on('request', (request) => {
      if (request.url().includes('/settlement/quote')) quotes += 1;
    });
    await answerSettlement(page);
    await page.goto(settlementUrl(organisationId));
    await expect(page.getByTestId('settlement-totals')).toBeVisible();
    await expect(
      page.getByTestId('settlement-withdrawals').locator('.dpgs-paper'),
    ).toHaveCount(4);
    await expect(page.getByRole('button', { name: S.withdraw })).toHaveCount(0);
    expect(quotes).toBe(0);
    await atBothWidths(page, 'g6-3-finance');
  });

  test('@alone HQ admin: Withdraw only when the quote lets them (the owner’s Can withdraw)', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, 'hq_admin');
    const { state } = await answerSettlement(page);
    state.quote = refusal(403, 'GIVING_WITHDRAW_NOT_ALLOWED');
    await page.goto(settlementUrl(organisationId));
    await expect(page.getByTestId('settlement-totals')).toBeVisible();
    await expect(page.getByRole('button', { name: S.withdraw })).toHaveCount(0);
    state.quote = { status: 200, body: { data: READY } };
    await page.reload();
    await expect(page.getByRole('button', { name: S.withdraw })).toBeVisible();
  });

  test('@alone branch admin: their branch’s given and gift fees, said big, and nothing else', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, 'branch_admin');
    const { state } = await answerSettlement(page);
    state.settlement = { status: 200, body: { data: BRANCH } };
    await page.goto(settlementUrl(organisationId));
    await expect(page.getByTestId('settlement-given')).toHaveText(
      /₦\s*412,000/,
    );
    const head = page.getByRole('region', { name: S.title });
    await expect(head.getByText(S.branchLead)).toBeVisible();
    await expect(head.locator('em')).toHaveText('Payouts to the bank');
    const totals = page.getByTestId('settlement-totals');
    await expect(totals.locator('[data-row="given"] dd')).toHaveText(
      '₦412,000',
    );
    await expect(totals.locator('[data-row="giftFees"] dd')).toHaveText(
      '₦12,360',
    );
    await expect(totals.locator('[data-row="paidOut"]')).toHaveCount(0);
    await expect(page.getByTestId('settlement-withdrawals')).toHaveCount(0);
    await expect(page.getByRole('button', { name: S.withdraw })).toHaveCount(0);
    await atBothWidths(page, 'g6-4-branch');
  });

  test('@alone viewer: refused in today’s words, on a slip', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, 'viewer');
    const { state } = await answerSettlement(page);
    state.settlement = refusal(403, 'GIVING_SETTLEMENT_NOT_ALLOWED');
    await page.goto(settlementUrl(organisationId));
    const head = page.getByRole('region', { name: S.title });
    await expect(head.getByText(S.notAllowed)).toBeVisible();
    await expect(page.getByTestId('settlement-totals')).toHaveCount(0);
    await atBothWidths(page, 'g6-5-viewer');
  });

  test('@alone no withdrawals yet; then the withdrawals don’t load, and Try again reads them', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state } = await answerSettlement(page);
    state.withdrawals = {
      status: 200,
      body: { data: { rows: [], next: null } },
    };
    await page.goto(settlementUrl(organisationId));
    const list = page.getByTestId('settlement-withdrawals');
    await expect(list.getByText(COPY.withdrawals.empty)).toBeVisible();
    // Before any withdrawal, the tape says Paid out alone.
    await expect(page.locator('.dpgs-tapegap .dp-tape')).toContainText(
      'Paid out ₦900,000',
    );
    await expect(page.locator('.dpgs-tapegap .dp-tape')).not.toContainText(
      'On its way',
    );
    await atBothWidths(page, 'g6-6-no-withdrawals');

    state.withdrawals = { status: 500, body: {} };
    await page.reload();
    await expect(list.getByText(COPY.withdrawals.loadFailed)).toBeVisible();
    await atBothWidths(page, 'g6-7-withdrawals-failed');
    state.withdrawals = {
      status: 200,
      body: { data: { rows: ROWS, next: null } },
    };
    await list.getByRole('button', { name: 'Try again' }).click();
    await expect(list.locator('.dpgs-paper')).toHaveCount(4);
  });

  test('@alone loading, then a failed read with Try again; another organisation is not found', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const answers = await answerSettlement(page);
    answers.state.settlement = 'hold';
    await page.goto(settlementUrl(organisationId));
    await expect(page.getByText(S.loading)).toBeAttached();
    await expect(page.getByTestId('settlement-given')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await atBothWidths(page, 'g6-8-loading');
    answers.state.settlement = { status: 200, body: { data: TOTALS } };
    answers.release();
    await expect(page.getByTestId('settlement-totals')).toBeVisible();

    answers.state.settlement = { status: 500, body: {} };
    await page.reload();
    await expect(page.getByText(S.loadFailed)).toBeVisible();
    await atBothWidths(page, 'g6-9-error');
    answers.state.settlement = { status: 200, body: { data: TOTALS } };
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('settlement-totals')).toBeVisible();

    await page.goto(settlementUrl('00000000-0000-7000-8000-000000000009'));
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
  });

  test('@alone the withdraw sheet: each quote’s words, the amount, the fee, the waiver and the refusals', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state } = await answerSettlement(page);
    await page.goto(settlementUrl(organisationId));
    const opener = page.getByRole('button', { name: S.withdraw });
    const sheet = page.getByRole('dialog', { name: W.title });
    const open = async (quote: WithdrawalQuoteResponse) => {
      state.quote = { status: 200, body: { data: quote } };
      await opener.click();
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText(W.loading)).toHaveCount(0);
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      // Focus goes back to Withdraw.
      await expect(opener).toBeFocused();
    };

    // Ready: today's words, a typed amount with its fee and what reaches the bank.
    await open(QUOTES.ready);
    await expect(sheet.getByText(W.states.readyTitle)).toBeVisible();
    await expect(
      sheet.getByText(W.states.ready('₦132,650', 'Example Bank ••1234')),
    ).toBeVisible();
    const amount = sheet.getByLabel(W.amountLabel);
    await amount.fill('100000');
    const fee = sheet.getByTestId('giving-withdraw-fee');
    await expect(fee).toContainText('Fee ₦50');
    await expect(fee).toContainText('Reaches your bank ₦99,950');
    await expect(
      sheet.getByRole('button', { name: 'Continue · ₦100,000' }),
    ).toBeVisible();
    await expect(sheet.getByText(W.limits)).toBeVisible();
    await expect(sheet.getByText(W.cannotCancel)).toBeVisible();
    // The typing cue: the field's line takes the highlight while it is typed into.
    await expect(sheet.locator('.dpgs-amt')).toHaveCSS(
      'border-bottom-color',
      'rgb(122, 50, 249)',
    );
    // The sheet keeps focus: the page behind is inert, so Tab only ever reaches the sheet's own
    // controls (or, past the last, the browser's own bar, which leaves the document on its body).
    const where: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Tab');
      where.push(
        await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return 'browser';
          return el.closest('dialog.dpgs-sheet') ? 'sheet' : 'page';
        }),
      );
    }
    expect(where).not.toContain('page');
    expect(where).toContain('sheet');
    await atBothWidths(page, 'g6-10-sheet-ready');
    // Everything: the most that can go now.
    await sheet.getByRole('button', { name: W.everything }).click();
    await expect(amount).toHaveValue('132,650');
    await expect(
      sheet.getByRole('button', { name: W.everything }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Too much: today's words, nothing sent.
    await amount.fill('200000');
    await sheet.getByRole('button', { name: /^Continue/ }).click();
    await expect(sheet.getByRole('alert')).toHaveText(
      W.refusals.INSUFFICIENT_BALANCE,
    );
    await expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(state.codes).toBe(0);
    await atBothWidths(page, 'g6-11-sheet-too-much');
    // Nothing typed.
    await amount.fill('');
    await sheet.getByRole('button', { name: /^Continue/ }).click();
    await expect(sheet.getByRole('alert')).toHaveText(W.amountMissing);
    await close();

    // TipMe pays the fee (a waiver): Fee ₦0, the whole amount reaches the bank.
    await open(QUOTES.waiver);
    await sheet.getByLabel(W.amountLabel).fill('100000');
    await expect(sheet.getByTestId('giving-withdraw-fee')).toContainText(
      W.tipmePaysNoFee,
    );
    await expect(sheet.getByTestId('giving-withdraw-fee')).toContainText(
      'Reaches your bank ₦100,000',
    );
    await atBothWidths(page, 'g6-12-sheet-waiver');
    await close();

    // One being checked by the partner: its line beside the form.
    await open(QUOTES.inreview);
    await expect(sheet.getByText(W.inReview)).toBeVisible();
    await atBothWidths(page, 'g6-13-sheet-in-review');
    await close();

    // Every quote that can't withdraw: its words, the field and Continue off.
    const nots: [keyof typeof QUOTES, string, string][] = [
      ['nothing', W.states.nothingTitle, W.states.nothing],
      ['belowfee', W.states.nothingTitle, W.states.belowFee('₦40', '₦50')],
      ['nobank', W.states.noBankTitle, W.states.noBank],
      ['bankcheck', W.states.bankCheckTitle, W.states.bankCheck],
      ['setup', W.states.setUpTitle, W.states.setUp],
      ['paused', W.states.pausedTitle, W.states.paused],
      ['review', W.states.pausedTitle, W.states.pausedReview],
      ['nocheck', W.states.unavailableTitle, W.states.unavailable],
    ];
    for (const [key, title, body] of nots) {
      await open(QUOTES[key]);
      await expect(sheet.getByText(title, { exact: true })).toBeVisible();
      await expect(sheet.getByText(body, { exact: true })).toBeVisible();
      await expect(sheet.getByLabel(W.amountLabel)).toBeDisabled();
      await expect(
        sheet.getByRole('button', { name: W.continue, exact: true }),
      ).toBeDisabled();
      await expect(
        sheet.getByRole('button', { name: W.everything }),
      ).toHaveCount(0);
      if (key === 'nothing' || key === 'nocheck' || key === 'review')
        await atBothWidths(page, `g6-14-sheet-${key}`);
      await close();
    }
  });

  test('@alone withdraw: the code, a wrong code, a new code, a refusal on the amount, then done in two payments', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state } = await answerSettlement(page);
    await page.goto(settlementUrl(organisationId));
    const opener = page.getByRole('button', { name: S.withdraw });
    const sheet = page.getByRole('dialog', { name: W.title });
    await opener.click();
    await sheet.getByLabel(W.amountLabel).fill('100000');
    await sheet.getByRole('button', { name: 'Continue · ₦100,000' }).click();

    // The code step: the field takes focus, the fee line stays.
    const code = sheet.getByLabel(W.codeLabel);
    await expect(code).toBeFocused();
    await expect(sheet.getByText(W.codeSent('₦100,000'))).toBeVisible();
    await expect(sheet.getByTestId('giving-withdraw-fee')).toHaveText(
      'Fee ₦50 · Reaches your bank ₦99,950',
    );
    expect(state.codes).toBe(1);
    await atBothWidths(page, 'g6-15-sheet-code');

    // Too short: nothing is sent.
    await code.fill('12');
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect(sheet.getByRole('alert')).toHaveText(W.codeShort);
    expect(state.requests).toHaveLength(0);
    // A wrong code: today's words under the field; the request carried the amount, who pays and a key.
    state.request = refusal(400, 'CODE_INVALID');
    await code.fill('123456');
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect(sheet.getByRole('alert')).toHaveText(W.refusals.CODE_INVALID);
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    expect(state.requests[0]).toMatchObject({
      body: { amountMinor: '10000000', feePaidBy: 'user', emailCode: '123456' },
    });
    expect(state.requests[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    await atBothWidths(page, 'g6-16-sheet-wrong-code');
    // A new code: said, and asked for once more.
    await sheet.getByRole('button', { name: W.sendNewCode }).click();
    await expect(
      sheet.getByRole('status').filter({ hasText: W.newCode }),
    ).toBeVisible();
    expect(state.codes).toBe(2);

    // The first-withdrawal limit: back to the amount with the limit the API named.
    state.request = refusal(
      422,
      'WITHDRAWAL_FIRST_CAP',
      'An organisation’s first withdrawal can be up to ₦50,000.',
    );
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect(sheet.getByRole('alert')).toHaveText(W.firstCap('₦50,000'));
    await expect(sheet.getByLabel(W.amountLabel)).toBeFocused();
    await atBothWidths(page, 'g6-17-sheet-first-limit');

    // Change the amount works from the code step too.
    await sheet.getByLabel(W.amountLabel).fill('100000');
    await sheet.getByRole('button', { name: 'Continue · ₦100,000' }).click();
    await sheet.getByRole('button', { name: W.back }).click();
    await expect(sheet.getByLabel(W.amountLabel)).toBeFocused();
    await sheet.getByRole('button', { name: 'Continue · ₦100,000' }).click();

    // Done, in two payments: on its way (never "Landed"); the page reads its totals again.
    state.request = {
      status: 201,
      body: {
        data: {
          payoutId: '00000000-0000-7000-8000-00000000b001',
          status: 'PROCESSING',
          groupId: '00000000-0000-7000-8000-00000000b001',
          parts: [
            {
              payoutId: '00000000-0000-7000-8000-00000000b001',
              amountMinor: '6000000',
              status: 'PAID',
            },
            {
              payoutId: '00000000-0000-7000-8000-00000000b002',
              amountMinor: '3995000',
              status: 'PROCESSING',
            },
          ],
        },
      },
    };
    const readsBefore = state.reads;
    await sheet.getByLabel(W.codeLabel).fill('654321');
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect(
      sheet.getByRole('status').filter({ hasText: W.doneTitle }),
    ).toContainText(W.done('₦99,950', 'Example Bank ••1234'));
    await expect(sheet.getByText(W.doneParts('2'))).toBeVisible();
    await expect(
      sheet.getByRole('list', { name: 'Payments' }).getByRole('listitem'),
    ).toHaveCount(2);
    await expect(sheet).not.toContainText('Landed');
    await expect(
      sheet.getByRole('button', { name: W.doneClose }),
    ).toBeFocused();
    await expect.poll(() => state.reads).toBeGreaterThan(readsBefore);
    await atBothWidths(page, 'g6-18-sheet-done');
    await sheet.getByRole('button', { name: W.doneClose }).click();
    await expect(sheet).toBeHidden();
  });

  test('@alone withdraw: not allowed ends the sheet; an unsure answer keeps the key and reads the list again', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    const { state, release } = await answerSettlement(page);
    await page.goto(settlementUrl(organisationId));
    const opener = page.getByRole('button', { name: S.withdraw });
    const sheet = page.getByRole('dialog', { name: W.title });

    // The owner turned Can withdraw off since: the code is refused, the sheet ends with no form.
    state.code = refusal(403, 'GIVING_WITHDRAW_NOT_ALLOWED');
    await opener.click();
    await sheet.getByLabel(W.amountLabel).fill('100000');
    await sheet.getByRole('button', { name: 'Continue · ₦100,000' }).click();
    await expect(
      sheet.getByRole('status').filter({ hasText: W.refusedTitle }),
    ).toContainText(W.refusals.GIVING_WITHDRAW_NOT_ALLOWED);
    await expect(sheet.getByLabel(W.amountLabel)).toHaveCount(0);
    await expect(
      sheet
        .getByRole('button', { name: W.close, exact: true })
        .and(sheet.locator('.dpgs-ghost')),
    ).toBeFocused();
    await atBothWidths(page, 'g6-19-sheet-refused');
    await sheet
      .getByRole('button', { name: W.close, exact: true })
      .and(sheet.locator('.dpgs-ghost'))
      .click();
    await expect(sheet).toBeHidden();

    // A request that may have arrived: the words say to check, and the same key goes again.
    state.code = { status: 200, body: { data: { sent: true } } };
    state.request = {
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR' } },
    };
    await opener.click();
    await sheet.getByLabel(W.amountLabel).fill('100000');
    await sheet.getByRole('button', { name: 'Continue · ₦100,000' }).click();
    await sheet.getByLabel(W.codeLabel).fill('123456');
    const readsBefore = state.reads;
    // Mid-send the sheet holds: Escape doesn't close it, so the request's key isn't lost.
    state.holdRequest = true;
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect(
      sheet.getByRole('button', { name: W.withdrawing }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeVisible();
    state.holdRequest = false;
    release();
    await expect(sheet.getByRole('alert')).toHaveText(W.refusals.fallback);
    await expect.poll(() => state.reads).toBeGreaterThan(readsBefore);
    await sheet.getByRole('button', { name: 'Withdraw ₦100,000' }).click();
    await expect.poll(() => state.requests.length).toBe(2);
    expect(state.requests[1]!.key).toBe(state.requests[0]!.key);
  });
});
