import { mkdirSync } from 'node:fs';
import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import type {
  AppEarningsView,
  AppFeeLine,
  OAuthAppView,
} from '../../packages/contracts/src';
import {
  expectDevelopersAccessible,
  NOW,
  ok,
  overview,
  refuse,
  signedIn,
  stub,
  type Api,
} from './developer-stubs';
import { fitsViewport } from './helpers';
import { posterOn } from './poster-preview';

// App fees on an app's page (public API step 9, boards F2–F4): App earnings in each state, the
// Withdraw sheet (F3; owner, 21 Dec 2026: "move app fees like tip shares" — a normal payout from
// the owner's own account) and fees tip by tip. The developer routes are answered by the test in
// the server's shapes; the real ones are proven in tests/integration/app-fee-transfers.test.mjs
// and oauth-app-api.test.mjs. No money moves here.

const CLIENT = 'app_abcdefghijklmnopqrstuvwx';
const EARNINGS = `/dashboard/developers/apps/${CLIENT}?tab=earnings`;

function app(over: Partial<OAuthAppView> = {}): OAuthAppView {
  return {
    clientId: CLIENT,
    name: 'Example Books',
    logoUploadId: null,
    kind: 'server',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: ['https://books.example.com/oauth/tipme'],
    returnUrls: [],
    scopes: ['pages:read', 'tips:read'],
    description: '',
    reviewState: 'reviewed',
    reviewNote: null,
    reviewSentAt: null,
    reviewReason: null,
    reviewedAt: NOW,
    suspendedAt: null,
    pendingRevision: null,
    rejectedRevision: null,
    secretLast4: 'abcd',
    secretMadeAt: NOW,
    previousSecretUntil: null,
    webhooks: { test: null, live: null },
    connections: { live: 3, test: 2 },
    createdAt: NOW,
    ...over,
  } as OAuthAppView;
}

const line = (over: Partial<AppFeeLine> = {}): AppFeeLine => ({
  tip: 'tip_01JX0000000000000000000001',
  handle: 'kemi',
  tipMinor: '500000',
  feeMinor: '25000',
  processingMinor: '500',
  netMinor: '24500',
  state: 'ready',
  at: NOW,
  changedAt: null,
  ...over,
});

function view(over: Partial<AppEarningsView> = {}): AppEarningsView {
  return {
    open: true,
    readyMinor: '3140000',
    waitingMinor: '385000',
    heldMinor: '0',
    balanceMinor: '3525000',
    belowZero: false,
    currency: 'NGN',
    minimumMinor: '200000',
    withdrawalFeeMinor: '5000',
    payout: {
      ready: true,
      setupNeeded: false,
      bank: { name: 'Example Bank', last4: '4821', accountName: 'Ada Obi' },
    },
    latest: [line(), line({ tip: 'tip_2', handle: 'tobi', state: 'waiting' })],
    belowZeroCause: null,
    returned: null,
    held: null,
    ...over,
  };
}

async function open(
  page: Page,
  testInfo: Parameters<typeof signedIn>[1],
  api: Api,
) {
  await stub(page, {
    overview: overview({}, true, true),
    ...api,
    on: {
      [`GET /apps/${CLIENT}`]: (route) => ok(route, app()),
      ...api.on,
    },
  });
  await signedIn(page, testInfo);
  await page.goto(EARNINGS);
}

const sheet = (page: Page) => page.getByTestId('dpa-withdraw-sheet');

/** Phone and desktop photos for the PR when APP_FEES_SCREENS names a folder (round 4). */
async function photos(
  page: Page,
  name: string,
  fullPage = false,
  focus?: Locator,
) {
  const dir = process.env.APP_FEES_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [width, height, label] of [
    [390, 844, 'phone'],
    [1440, 900, 'desktop'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    if (focus) await focus.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${dir}/${name}-${label}.png`,
      fullPage,
      animations: 'disabled',
      caret: 'hide',
    });
  }
}

/** Press and hold the sheet's Hold to withdraw until it fills (useHold, 900 ms). */
async function holdToWithdraw(page: Page) {
  const hold = sheet(page).getByRole('button', {
    name: /Press and hold to withdraw/,
  });
  await expect(hold).toBeEnabled();
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

test.describe('developers → app fees', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('F2: closed says Not yet., with what happens then', async ({
    page,
  }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(
            route,
            view({
              open: false,
              latest: [],
              balanceMinor: '0',
              readyMinor: '0',
              waitingMinor: '0',
            }),
          ),
      },
    });
    await expect(page.getByText('Not yet.')).toBeVisible();
    await expect(page.getByText('What happens then')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
    await expectDevelopersAccessible(page);
  });

  test('F2: empty says how fees start', async ({ page }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(
            route,
            view({
              latest: [],
              balanceMinor: '0',
              readyMinor: '0',
              waitingMinor: '0',
            }),
          ),
      },
    });
    await expect(page.getByText('Not getting fees?')).toBeVisible();
    await expectDevelopersAccessible(page);
  });

  test('F2: no account or check yet: fees keep coming and wait for Check who I am', async ({
    page,
  }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(
            route,
            view({ payout: { ready: false, setupNeeded: true, bank: null } }),
          ),
      },
    });
    await expect(
      page.getByRole('link', { name: 'Check who I am' }),
    ).toHaveAttribute('href', '/dashboard/withdraw');
    await expect(
      page.getByText('One check before the first withdrawal'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
    await expectDevelopersAccessible(page);
  });

  test('F2: a held fee says why', async ({ page }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(
            route,
            view({
              heldMinor: '25000',
              held: { feeMinor: '25000', handle: 'kemi' },
            }),
          ),
      },
    });
    await expect(page.getByText(/Held:.*from a tip to @kemi/)).toBeVisible();
    await expectDevelopersAccessible(page);
  });

  test('F3: amount, what arrives, over Ready and under ₦2,000; hold sends once, then On its way', async ({
    page,
  }, testInfo) => {
    const posts: { body: unknown; key: string | undefined }[] = [];
    let reads = 0;
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) => {
          reads += 1;
          return ok(route, view());
        },
        [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route, body) => {
          posts.push({
            body,
            key: route.request().headers()['idempotency-key'],
          });
          return ok(route, {
            payoutId: '0193f000-0000-7000-8000-00000000a1b2',
            reference: 'X2D9Q4AB',
            amountMinor: '2000000',
            feeMinor: '5000',
            arrivesMinor: '1995000',
            bank: { name: 'Example Bank', last4: '4821' },
          });
        },
      },
    });
    await page.getByRole('button', { name: 'Withdraw' }).click();
    const s = sheet(page);
    await expect(
      s.getByRole('heading', { name: 'Withdraw App earnings' }),
    ).toBeVisible();
    await expect(
      s.getByText('Ready: ₦31,400. Smallest withdrawal ₦2,000.'),
    ).toBeVisible();
    await expect(s.getByText('Example Bank ••••4821')).toBeVisible();
    await expect(
      s.getByText('Ada Obi · the bank on your TipMe account'),
    ).toBeVisible();
    const amount = s.getByLabel('Amount');

    await amount.fill('40000');
    await expect(
      s.getByText('That’s more than is ready (₦31,400).'),
    ).toBeVisible();
    await expect(
      s.getByRole('button', { name: /Press and hold to withdraw/ }),
    ).toBeDisabled();

    await amount.fill('1500');
    await expect(
      s.getByText('The smallest withdrawal is ₦2,000.'),
    ).toBeVisible();
    await expect(
      s.getByRole('button', { name: /Press and hold to withdraw/ }),
    ).toBeDisabled();

    await amount.fill('20000');
    await expect(s.locator('.dpa-exrow.tot')).toContainText('₦19,950');
    await expect(s.locator('.dpa-exrow').first()).toContainText('₦20,000');
    await expectDevelopersAccessible(page);

    await holdToWithdraw(page);
    await expect(s.getByRole('heading', { name: 'On its way' })).toBeVisible();
    await expect(s.getByText('SENT')).toBeVisible();
    await expect(
      s.getByText('₦19,950 is on its way to Example Bank ••••4821.'),
    ).toBeVisible();
    await expect(s.getByText('po_X2D9Q4AB')).toBeVisible();
    await expect(s.getByText('App earnings, Example Books')).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ amountMinor: '2000000' });
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);
    const before = reads;
    await s.getByRole('button', { name: 'Done' }).click();
    await expect(s).toBeHidden();
    await expect.poll(() => reads).toBeGreaterThan(before);
  });

  test('F3: a refusal says why in the sheet, and a new hold is a new key', async ({
    page,
  }, testInfo) => {
    const keys: (string | undefined)[] = [];
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) => ok(route, view()),
        [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route) => {
          keys.push(route.request().headers()['idempotency-key']);
          return refuse(route, 409, {
            code: 'PAYOUT_DESTINATION_NEEDED',
            message: 'Check the bank.',
          });
        },
      },
    });
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await sheet(page).getByLabel('Amount').fill('20000');
    await holdToWithdraw(page);
    await expect(
      sheet(page).getByText(
        'Your bank needs a check before money can go to it.',
      ),
    ).toBeVisible();
    await holdToWithdraw(page);
    await expect.poll(() => keys.length).toBe(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  test('F3: another amount after a lost answer is never "nothing left", and only a new amount after that is a new withdrawal', async ({
    page,
  }, testInfo) => {
    const tries: { amount: string; key?: string }[] = [];
    const answers: ((route: Route) => Promise<void>)[] = [
      (route) => route.abort(),
      (route) => refuse(route, 429, { code: 'RATE_LIMITED', message: 'No' }),
      (route) => refuse(route, 401, { code: 'UNAUTHENTICATED', message: 'No' }),
      (route) =>
        refuse(route, 409, { code: 'IDEMPOTENCY_CONFLICT', message: 'No' }),
    ];
    let reads = 0;
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) => {
          reads += 1;
          return ok(route, view());
        },
        [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route, body) => {
          tries.push({
            amount: (body as { amountMinor: string }).amountMinor,
            key: route.request().headers()['idempotency-key'],
          });
          const answer = answers[tries.length - 1];
          if (answer) return answer(route);
          return ok(route, {
            payoutId: '0193f000-0000-7000-8000-00000000a1b2',
            reference: 'X2D9Q4AB',
            amountMinor: '600000',
            feeMinor: '5000',
            arrivesMinor: '595000',
            bank: { name: 'Example Bank', last4: '4821' },
          });
        },
      },
    });
    const s = sheet(page);
    const unsure = 'We couldn’t confirm your withdrawal. Check your balance';
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await s.getByLabel('Amount').fill('5000');
    for (let n = 1; n <= 3; n++) {
      await holdToWithdraw(page);
      await expect.poll(() => tries.length).toBe(n);
      await expect(s).toContainText(unsure);
    }
    // Closed and opened again: the figures are read again, and it is still the same withdrawal.
    const before = reads;
    await page.keyboard.press('Escape');
    await expect(s).toBeHidden();
    await expect.poll(() => reads).toBeGreaterThan(before);
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await s.getByLabel('Amount').fill('6000');
    await holdToWithdraw(page);
    await expect(s).toContainText(
      'This withdrawal may already be on its way. Check your balance before asking again.',
    );
    await expect(s).not.toContainText('Nothing left');
    expect(new Set(tries.map((one) => one.key)).size).toBe(1);
    // Told, they choose an amount again: that is a new withdrawal.
    await s.getByLabel('Amount').fill('600');
    await s.getByLabel('Amount').fill('6000');
    await holdToWithdraw(page);
    await expect(s.getByRole('heading', { name: 'On its way' })).toBeVisible();
    expect(tries.map((one) => one.amount)).toEqual([
      '500000',
      '500000',
      '500000',
      '600000',
      '600000',
    ]);
    expect(tries[4]!.key).not.toBe(tries[0]!.key);
  });

  test('F2/F3: below zero, Withdraw opens the refusal and sends nothing', async ({
    page,
  }, testInfo) => {
    const posts: unknown[] = [];
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(
            route,
            view({
              readyMinor: '0',
              balanceMinor: '-125000',
              belowZero: true,
              belowZeroCause: {
                tipAmountMinor: '500000',
                handle: 'kemi',
                feeMinor: '25000',
                at: NOW,
              },
            }),
          ),
        [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route) => {
          posts.push(1);
          return ok(route, {});
        },
      },
    });
    await expect(page.getByText('Below zero by')).toBeVisible();
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await expect(
      sheet(page).getByText(
        'Withdrawals wait while App earnings are below zero',
      ),
    ).toBeVisible();
    await expectDevelopersAccessible(page);
    await sheet(page).getByRole('button', { name: 'OK' }).click();
    await expect(sheet(page)).toBeHidden();
    expect(posts).toHaveLength(0);
  });

  test('F4: every fee tip by tip, a refund keeps the fee, a chargeback takes it back', async ({
    page,
  }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings/fees`]: (route) =>
          ok(route, {
            lines: [
              line(),
              line({ tip: 'tip_r', handle: 'tobi', state: 'refunded' }),
              line({
                tip: 'tip_c',
                handle: 'sade',
                state: 'charged_back',
                netMinor: '-24500',
              }),
            ],
            nextCursor: null,
          }),
      },
    });
    await page.goto(`${EARNINGS}&view=fees`);
    await expect(page.getByText('Refunded · fee kept')).toBeVisible();
    await expect(page.getByText('Chargeback · fee taken back')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Download as CSV' }),
    ).toBeVisible();
    await expectDevelopersAccessible(page);
  });

  test('a phone: App earnings and the Withdraw sheet fit, and a hold sends @mobile', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) => ok(route, view()),
        [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route) =>
          ok(route, {
            payoutId: '0193f000-0000-7000-8000-00000000a1b2',
            reference: 'X2D9Q4AB',
            amountMinor: '2000000',
            feeMinor: '5000',
            arrivesMinor: '1995000',
            bank: { name: 'Example Bank', last4: '4821' },
          }),
      },
    });
    await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await sheet(page).getByLabel('Amount').fill('20000');
    await expect(sheet(page).locator('.dpa-exrow.tot')).toContainText(
      '₦19,950',
    );
    expect(await fitsViewport(page)).toBe(true);
    // The bottom sheet keeps the button where the finger is for the whole hold (nothing appears
    // under it mid-hold), so the hold finishes.
    await holdToWithdraw(page);
    await expect(sheet(page).getByText('SENT')).toBeVisible();
  });

  test('F3 (round 4): a withdrawal that came back opens “It came back”; Try again goes to the amount', async ({
    page,
  }, testInfo) => {
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}/earnings`]: (route) =>
          ok(route, view({ returned: { amountMinor: '2000000', at: NOW } })),
      },
    });
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await expect(
      sheet(page).getByRole('heading', { name: 'It came back' }),
    ).toBeVisible();
    await expect(sheet(page)).toContainText('Your bank sent the ₦20,000 back');
    await expect(sheet(page)).toContainText(
      'It’s in App earnings again, and the ₦50 fee was returned.',
    );
    await expect(
      sheet(page).getByRole('link', { name: 'Check my bank' }),
    ).toHaveAttribute('href', '/dashboard/settings#get-paid');
    await expectDevelopersAccessible(page);
    await photos(page, 'f3-came-back');
    await sheet(page).getByRole('button', { name: 'Try again' }).click();
    await expect(sheet(page).getByLabel('Amount')).toBeVisible();
  });

  test('F1 (round 4): a percent above the cap is marked with the board’s words; the cap is never shown', async ({
    page,
  }, testInfo) => {
    const patches: unknown[] = [];
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}`]: (route) =>
          ok(
            route,
            app({ fee: { kind: 'percent', bps: 500 }, feesOpen: true }),
          ),
        [`PATCH /apps/${CLIENT}`]: (route, body) => {
          patches.push(body);
          return refuse(route, 422, {
            code: 'APP_FEE_TOO_HIGH',
            message:
              'That’s above the cap TipMe sets. Lower it to the cap or under.',
          });
        },
      },
    });
    await page.goto(`/dashboard/developers/apps/${CLIENT}`);
    await page.getByRole('textbox', { name: 'Percent' }).fill('15');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Check the field marked below.')).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Percent' }),
    ).toHaveAttribute('aria-invalid', 'true');
    await expect(
      page.getByText(
        'That’s above the cap TipMe sets. Lower it to the cap or under.',
      ),
    ).toBeVisible();
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ fee: { kind: 'percent', bps: 1500 } });
    // The cap's number never shows: only "set in Ops".
    await expect(page.locator('.dpa-fee')).not.toContainText(
      /\d+(\.\d+)?%\s*cap/,
    );
    await expect(page.locator('.dpa-fee')).toContainText('set in Ops');
    await expectDevelopersAccessible(page);
    await page
      .getByRole('textbox', { name: 'Percent' })
      .scrollIntoViewIfNeeded();
    await photos(page, 'f1-above-cap');
  });

  test('N-3 (round 5): a deleted app with App earnings is listed as Deleted app and opens its App earnings only', async ({
    page,
  }, testInfo) => {
    const gone = app({ deletedAt: NOW, connections: { live: 0, test: 0 } });
    await stub(page, {
      overview: overview({}, true, true),
      on: {
        'GET /apps': (route) =>
          ok(route, {
            apps: [],
            deleted: [gone],
            plan: 'free',
            limit: 2,
          }),
        [`GET /apps/${CLIENT}`]: (route) => ok(route, gone),
        [`GET /apps/${CLIENT}/earnings`]: (route) => ok(route, view()),
      },
    });
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/apps');
    const earnings = page.getByTestId('dpa-deleted-apps');
    await expect(
      earnings.getByRole('link', { name: 'Open Example Books' }),
    ).toBeVisible();
    await expect(earnings.getByText('Deleted app')).toBeVisible();
    // Not counted against the plan.
    await expect(page.getByText('0 of 2')).toBeVisible();
    await expectDevelopersAccessible(page);
    await photos(page, 'n3-deleted-list', true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await earnings.getByRole('link', { name: /Open/ }).click();
    await expect(page).toHaveURL(/tab=earnings/);
    const appPage = page.getByTestId('developers-app');
    await expect(appPage.getByText('Ready to withdraw:')).toBeVisible();
    await expect(appPage.getByText('Deleted app')).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Example Books' });
    await expect(tabs.getByRole('link')).toHaveText(['App earnings']);
    await expect(page.getByRole('button', { name: 'Withdraw' })).toBeVisible();
    await expectDevelopersAccessible(page);
    await photos(page, 'n3-deleted-earnings');
  });

  test('I-3 (round 6): an owner not on You collect sees the fee field off, how to move, and Save sends no fee', async ({
    page,
  }, testInfo) => {
    const patches: unknown[] = [];
    await open(page, testInfo, {
      on: {
        [`GET /apps/${CLIENT}`]: (route) =>
          ok(
            route,
            app({
              fee: { kind: 'none' },
              feesOpen: true,
              ownerOnCollect: false,
            }),
          ),
        [`PATCH /apps/${CLIENT}`]: (route, body) => {
          patches.push(body);
          return ok(
            route,
            app({
              name: 'Example Books 2',
              fee: { kind: 'none' },
              feesOpen: true,
              ownerOnCollect: false,
            }),
          );
        },
      },
    });
    await page.goto(`/dashboard/developers/apps/${CLIENT}`);
    const note = page.getByTestId('dpa-fee-move');
    await expect(note).toHaveText(
      'Move to You collect to add a fee. Ask us from Get help and we’ll move your account.',
    );
    await expect(note.getByRole('link', { name: 'Get help' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
    for (const label of ['No fee', 'A percent of the tip', 'A fixed amount'])
      await expect(page.getByRole('radio', { name: label })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Percent' })).toHaveCount(0);
    await expectDevelopersAccessible(page);
    await photos(page, 'i3-move-to-collect', false, note);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Other edits still save, with no fee in the body.
    await page
      .getByRole('textbox', { name: 'App name' })
      .fill('Example Books 2');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0]).not.toHaveProperty('fee');
  });
});
