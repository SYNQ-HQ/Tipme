import {
  expect,
  test,
  type Browser,
  type Page,
  type Request,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { fitsViewport, signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { WITHDRAWALS_SPREAD_MS } from '../../apps/web/src/lib/live-timing';
import { setPosterSwitch } from './poster-switch';

const TOO_SMALL =
  'Too small. The smallest withdrawal is ₦2,000, or your whole balance if it’s less.';

/** A new recipient with one ₦2,000 tip (₦1,900 to withdraw), on the poster Withdraw. */
async function withOneTip(page: Page, browser: Browser, testInfo: TestInfo) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
  await page.goto('/dashboard/withdraw');
  await expect(page.locator('.dpw').getByLabel('How much?')).toBeVisible();
  return handle;
}

/** "All of it", Continue, and a full hold on the confirm sheet's bar (Space held 1.5 s). */
async function withdrawEverything(page: Page) {
  const poster = page.locator('.dpw');
  await poster.getByRole('button', { name: 'All of it' }).click();
  await poster.getByRole('button', { name: 'Continue' }).click();
  await page
    .getByRole('button', { name: 'Press and hold to withdraw ₦1,900' })
    .focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(1500);
  await page.keyboard.up(' ');
}

/** The withdrawal list as the API sends it, with every row's state set to `state` (and `extra`). */
async function listSays(
  page: Page,
  state: string,
  extra: (
    item: Record<string, unknown>,
  ) => Record<string, unknown> = () => ({}),
) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route('**/v1/me/withdrawals*', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: {
        data: {
          ...body.data,
          items: body.data.items.map((item: Record<string, unknown>) => ({
            ...item,
            state,
            ...extra(item),
          })),
        },
      },
    });
  });
}

/** Every withdrawal request the page sends, as it is sent. */
function recordPosts(page: Page): Request[] {
  const posts: Request[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/v1/me/withdrawals'
    )
      posts.push(request);
  });
  return posts;
}

// The poster Withdraw behind the dashboard_poster switch (plan 2026-12-12-dashboard-withdraw-
// fidelity): /dashboard/withdraw picks it on the server while the switch is on, and today's
// Withdraw otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots. No
// real money: the test stack's pretend provider pays, and states it can't reach are answered with
// page.route at the API boundary.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (withdraw*.spec.ts expects today's Withdraw). The file runs in order in one worker:
// the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

test("@alone with the switch off, Withdraw is today's page", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
  await page.goto('/dashboard/withdraw');
  await expect(page.getByTestId('withdraw-available')).toHaveText('₦1,900');
  await expect(page.locator('.withdraw__meter')).toBeVisible();
  await expect(page.locator('.dpw')).toHaveCount(0);
  await expect(page.getByLabel('Amount (NGN)')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Withdraw again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the purple Withdraw', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/withdraw');
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    await expect(page.locator('.dpw h1')).toHaveText('Send it home.');
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Withdraw' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.locator('.withdraw__meter')).toHaveCount(0);
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    // The quote is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/withdrawal-quote', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.getByText('Send it home.')).toBeVisible();
    await expect(poster.getByText('How much?')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your balance')).toHaveCount(0);
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(poster.getByLabel('How much?')).toBeVisible();
    await expect(page.getByLabel('Loading your balance')).toHaveCount(0);
  });

  test('@alone amount: typing, the chips and the hint', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const poster = page.locator('.dpw');
    const field = poster.getByLabel('How much?');
    await expect(poster.locator('.dpw-hint')).toHaveText('Available: ₦1,900');
    const chips = poster.getByRole('group', { name: 'Quick amounts' });
    await expect(chips.getByRole('button')).toHaveText(['All of it']);
    await chips.getByRole('button', { name: 'All of it' }).click();
    await expect(field).toHaveValue('1,900');
    await expect(
      chips.getByRole('button', { name: 'All of it' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // The fee is said before any sheet or hold (DESIGN §12).
    await expect(
      poster.getByText(
        'Transfer fee: ₦50, charged by our payment partner. It comes off the amount you withdraw.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('@alone amount: over the balance is refused and nothing is sent', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const posts = recordPosts(page);
    const poster = page.locator('.dpw');
    await poster.getByLabel('How much?').fill('999999');
    await poster.getByRole('button', { name: 'Continue' }).click();
    await expect(poster.locator('.dpw-hint')).toHaveText(
      'That’s more than your balance of ₦1,900.',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts).toHaveLength(0);
  });

  test('@alone amount: under the minimum says Too small', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/withdrawal-quote', (route) =>
      route.fulfill({
        json: {
          data: {
            inReview: false,
            state: 'ready',
            withdrawableMinor: '540000',
            ledgerMinor: '540000',
            providerMinor: '540000',
            feeMinor: '5000',
            feePaidBy: 'user',
            destination: { bankName: 'GTBank', last4: '1234' },
          },
        },
      }),
    );
    await page.route('**/v1/me/dashboard', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: { data: { ...body.data, availableMinor: '540000' } },
      });
    });
    const posts = recordPosts(page);
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await poster.getByLabel('How much?').fill('1000');
    await poster.getByRole('button', { name: 'Continue' }).click();
    await expect(poster.locator('.dpw-hint')).toHaveText(TOO_SMALL);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts).toHaveLength(0);
  });

  test('@alone circle: holding with Space fills an amount; a tap with none asks to hold', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const poster = page.locator('.dpw');
    const circle = poster.getByRole('button', {
      name: 'Press and hold to choose how much to withdraw. Let go at the amount you want.',
    });
    await circle.focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(1200);
    await page.keyboard.up(' ');
    await expect(circle).toHaveText('Send');
    const value = await poster.getByLabel('How much?').inputValue();
    const minor = Number(value.replace(/,/g, ''));
    expect(minor).toBeGreaterThan(0);
    expect(minor).toBeLessThanOrEqual(1900);

    await page.reload();
    await expect(circle).toBeVisible();
    await circle.focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(60);
    await page.keyboard.up(' ');
    await expect(poster.locator('.dpw-hchint')).toHaveText(
      'Hold to fill it up. Let go at the amount you want.',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('@alone confirm: the sheet says where, what arrives and what is left', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const poster = page.locator('.dpw');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check and confirm' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.dpw-sum-amt')).toHaveText('₦1,900');
    const row = (label: string) =>
      sheet.locator('.dpw-kv-row').filter({ hasText: label }).locator('dd');
    // The bank alone: the label says "To" itself (review I1).
    await expect(row('To')).toHaveText(/^(?!to )\S[^•]* ••\d{4}$/);
    await expect(row('Transfer fee')).toHaveText('₦50');
    await expect(row('You’ll receive')).toHaveText('₦1,850');
    await expect(row('Left in your balance')).toHaveText('₦0');
  });

  test('@alone confirm: a full hold sends exactly one request with a key; a short press sends none', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const posts = recordPosts(page);
    const poster = page.locator('.dpw');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    const hold = page.getByRole('button', {
      name: 'Press and hold to withdraw ₦1,900',
    });
    await hold.focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(300);
    await page.keyboard.up(' ');
    await page.waitForTimeout(500);
    expect(posts).toHaveLength(0);
    await page.keyboard.down(' ');
    await page.waitForTimeout(1500);
    await page.keyboard.up(' ');
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]?.headers()['idempotency-key']).toBeTruthy();
    await page.waitForTimeout(3000);
    expect(posts).toHaveLength(1);
  });

  test('@alone confirm: Not confirmed, then the same key again', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const posts = recordPosts(page);
    let first = true;
    await page.route('**/v1/me/withdrawals', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      if (first) {
        first = false;
        return route.fulfill({ status: 500 });
      }
      return route.continue();
    });
    const poster = page.locator('.dpw');
    const holdToSend = async () => {
      await poster.getByRole('button', { name: 'All of it' }).click();
      await poster.getByRole('button', { name: 'Continue' }).click();
      const hold = page.getByRole('button', {
        name: 'Press and hold to withdraw ₦1,900',
      });
      await hold.focus();
      await page.keyboard.down(' ');
      await page.waitForTimeout(1500);
      await page.keyboard.up(' ');
    };
    await holdToSend();
    const unsure = poster.locator('.dpw-unsure');
    await expect(unsure).toBeVisible();
    await expect(unsure).toContainText('Not confirmed');
    await expect(unsure).not.toHaveText(/money|balance|paid|safe/i);
    await holdToSend();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]?.headers()['idempotency-key']).toBe(
      posts[0]?.headers()['idempotency-key'],
    );
  });

  test('@alone confirm: a changed fee is said in the sheet', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    await page.route('**/v1/me/withdrawals', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 409,
            json: { error: { code: 'WITHDRAWAL_FEE_CHANGED', message: 'x' } },
          })
        : route.continue(),
    );
    const poster = page.locator('.dpw');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check and confirm' });
    const hold = sheet.getByRole('button', {
      name: 'Press and hold to withdraw ₦1,900',
    });
    await hold.focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(1500);
    await page.keyboard.up(' ');
    await expect(sheet.getByRole('alert')).toHaveText(
      'The transfer fee changed. Check the new amount and confirm again.',
    );
    await expect(sheet).toBeVisible();
  });

  test('@alone act: a pretend payout plays Leaving TipMe, then Landed. only once it is paid', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
    await withOneTip(page, browser, testInfo);
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'Leaving TipMe',
    );
    // The pretend partner pays within seconds; the list re-reads on withdrawals.changed.
    await expect(act.getByRole('heading', { level: 2 })).toHaveText('Landed.', {
      timeout: WITHDRAWALS_SPREAD_MS + 30_000,
    });
    await expect(act.locator('.dpw-slip')).toContainText('Landed');
    await act.getByRole('button', { name: 'Done' }).click();
    await expect(act).toHaveCount(0);
    await expect(
      page.locator('.dpw').getByRole('region', { name: 'Your withdrawals' }),
    ).toContainText('₦1,850');
  });

  test('@alone act: Landed says the receipt was emailed to an account with a verified email', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
    await withOneTip(page, browser, testInfo);
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText('Landed.', {
      timeout: WITHDRAWALS_SPREAD_MS + 30_000,
    });
    await expect(act.locator('.dpw-lsay')).toHaveText(
      '₦1,850 is in your bank. We’ve emailed you the receipt.',
    );
  });

  test('@alone act: Landed leaves the receipt line out when no email will be sent', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    // Phone-only in effect: no verified email, which is when the paid email is not sent.
    await sql(
      `UPDATE users SET email_verified_at = NULL
        WHERE id = (SELECT user_id FROM profiles WHERE handle = $1)`,
      [handle],
    );
    await page.goto('/dashboard/withdraw');
    await expect(page.locator('.dpw').getByLabel('How much?')).toBeVisible();
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText('Landed.', {
      timeout: WITHDRAWALS_SPREAD_MS + 30_000,
    });
    await expect(act.locator('.dpw-lsay')).toHaveText(
      '₦1,850 is in your bank.',
    );
  });

  test('@alone act: a withdrawal still on its way never says Landed.', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    await listSays(page, 'processing');
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'On its way',
      { timeout: 10_000 },
    );
    await page.waitForTimeout(8000);
    await expect(act.getByText('Landed.')).toHaveCount(0);
    await expect(act.locator('.dpw-stampx')).toHaveCount(0);
  });

  test('@alone act: a failed withdrawal says it didn’t go through', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    await listSays(page, 'failed');
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'That didn’t go through.',
      { timeout: 10_000 },
    );
    await expect(
      act.getByText('Your money is back in your balance.'),
    ).toBeVisible();
    await expect(act.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(act.getByRole('link', { name: 'Get help' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
    await expect(act.getByText('Landed.')).toHaveCount(0);
    // "On its way" is no longer true: the requested banner goes (review I6).
    await act.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.dpw .dpw-done')).toHaveCount(0);
  });

  test('@alone act: a reversed withdrawal never shows the money back in the balance', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    await listSays(page, 'reversed');
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'That didn’t go through.',
      { timeout: 10_000 },
    );
    await expect(act.getByText(/back in your balance/i)).toHaveCount(0);
    // The balance node keeps what left it (₦1,900 − ₦1,900): never reset to before.
    await expect(act.locator('.dpw-node:not(.dpw-slip) b')).toHaveText('₦0', {
      timeout: 5000,
    });
  });

  test('@alone act: a split request with a failed part is partly sent, never Landed.', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    await listSays(page, 'sent', (item) => ({
      parts: [
        { amountMinor: item.amountMinor, state: 'sent' },
        { amountMinor: '100000', state: 'failed' },
      ],
    }));
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'Partly sent',
      { timeout: 10_000 },
    );
    await expect(act.getByText('Landed.')).toHaveCount(0);
    await expect(act.locator('.dpw-stampx')).toHaveCount(0);
  });

  test('@alone act: a modal: Tab never reaches the page behind, Done gives focus back', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('button', { name: 'Done' })).toBeFocused();
    // A native modal: the page behind is inert, so Tab moves only inside the act (or out to the
    // browser itself, where the document has no focused element).
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      expect(
        await page.evaluate(() => {
          const el = document.activeElement;
          return !el || el === document.body || el.closest('.dpw-act') !== null;
        }),
      ).toBe(true);
    }
    await act.getByRole('button', { name: 'Done' }).click();
    await expect(act).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.activeElement?.closest('.dpw') !== null,
      ),
    ).toBe(true);
  });

  test('@alone confirm: switching windows mid-hold drops it and sends nothing', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const posts = recordPosts(page);
    const poster = page.locator('.dpw');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    await page
      .getByRole('button', { name: 'Press and hold to withdraw ₦1,900' })
      .focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(1500);
    expect(posts).toHaveLength(0);
    await page.keyboard.up(' ');
    await page.waitForTimeout(300);
    expect(posts).toHaveLength(0);
  });

  test('@alone act: closing early, then landing, shows a toast', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
    await withOneTip(page, browser, testInfo);
    await withdrawEverything(page);
    const act = page.locator('.dpw-act');
    await expect(act.getByRole('heading', { level: 2 })).toHaveText(
      'Leaving TipMe',
    );
    await act.getByRole('button', { name: 'Close' }).click();
    await expect(act).toHaveCount(0);
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '₦1,850 landed in your bank' }),
    ).toBeVisible({ timeout: WITHDRAWALS_SPREAD_MS + 30_000 });
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ status: 500 }),
    );
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(
      poster.getByRole('heading', { name: 'That didn’t load.' }),
    ).toBeVisible();
    await expect(
      poster.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await expect(poster.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
  });
});

// Task 5 (Builder B): every blocked state, the add-bank sheet and the You collect views. States the
// pretend provider can't reach are answered at the API boundary, as withdraw.spec.ts does.
test.describe('states', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  const fakeQuote = (page: Page, quote: Record<string, unknown>) =>
    page.route('**/v1/me/withdrawal-quote', (route) =>
      route.fulfill({ json: { data: { inReview: false, ...quote } } }),
    );
  /** The dashboard's real answer, with `patch` over it (no tips needed). */
  const fakeSummary = (page: Page, patch: Record<string, unknown>) =>
    page.route('**/v1/me/dashboard', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({
        response,
        json: { data: { ...body.data, ...patch } },
      });
    });
  const withBalance = { availableMinor: '190000', withdrawalsAvailable: true };
  /** Puts this handle's page on You collect, as a sign-up with the switch on does. */
  const putOnCollect = async (handle: string) => {
    const rows = await sql(
      `UPDATE profiles SET collection_mode = 'collect'
        WHERE handle_lower = $1 RETURNING id`,
      [handle.toLowerCase()],
    );
    expect(rows).toHaveLength(1);
  };

  test('@alone states: no bank on a direct page links to Get paid', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await fakeSummary(page, withBalance);
    await fakeQuote(page, { state: 'no_destination' });
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.locator('.dp-banner')).toContainText(
      'Add your bank account',
    );
    await expect(
      poster.getByRole('link', { name: 'Add a bank account' }),
    ).toHaveAttribute('href', '/dashboard/settings#get-paid');
    await expect(poster.getByTestId('withdraw-available')).toHaveText('₦1,900');
    await expect(poster.getByLabel('How much?')).toHaveCount(0);
  });

  test('@alone states: the identity check goes to our payment partner’s page', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await fakeSummary(page, withBalance);
    await fakeQuote(page, {
      state: 'setup_needed',
      requirementsDue: [],
      onboardingUrl: 'https://example.test/verify',
    });
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.locator('.dp-banner')).toContainText(
      'Confirm who you are',
    );
    await expect(
      poster.getByRole('link', { name: 'Continue to verify' }),
    ).toHaveAttribute('href', 'https://example.test/verify');
  });

  test('@alone states: a bank being checked shows Checking', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await fakeSummary(page, withBalance);
    await fakeQuote(page, { state: 'destination_pending' });
    await page.goto('/dashboard/withdraw');
    const banner = page.locator('.dpw .dp-banner');
    await expect(banner).toContainText('Your bank account is being checked');
    await expect(banner.locator('.dpw-tag')).toHaveText('Checking');
  });

  test('@alone states: nothing to withdraw offers the link', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(
      poster.getByText('Nothing to withdraw right now'),
    ).toBeVisible();
    await expect(
      poster.getByText('You have nothing to withdraw yet.'),
    ).toBeVisible();
    await expect(
      poster.getByRole('button', { name: 'Share my link' }),
    ).toBeVisible();
    await expect(poster.getByTestId('withdraw-available')).toHaveCount(0);
  });

  test('@alone states: paused says so and offers no amount', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await fakeSummary(page, withBalance);
    await fakeQuote(page, { state: 'paused', reason: 'switched_off' });
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.locator('.dp-banner').first()).toContainText(
      'Withdrawals are paused',
    );
    await expect(poster.getByLabel('How much?')).toHaveCount(0);
  });

  test('@alone states: You collect adds the bank in the sheet', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await putOnCollect(handle);
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(poster.locator('.dp-banner')).toContainText(
      'Add bank details to withdraw',
    );
    const pill = poster.getByRole('button', { name: 'Add a bank account' });
    await pill.click();
    const sheet = page.getByRole('dialog', { name: 'Add a bank account' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('First name')).toBeVisible();
    await expect(sheet.getByLabel('Last name')).toBeVisible();
    // A desktop's bank picker is a combobox (a phone's, a button opening its own list).
    await expect(sheet.getByRole('combobox', { name: /^Bank/ })).toBeVisible();
    await expect(sheet.getByLabel('Account number')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(pill).toBeFocused();
  });

  /** A verified You collect recipient with money on its way, their bank as the read gives it. */
  async function collectOnItsWay(page: Page, bank: Record<string, unknown>) {
    await page.route('**/v1/me/events**', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/collect', (route) =>
      route.fulfill({
        json: {
          data: {
            mode: 'collect',
            verified: true,
            heldMinor: '0',
            keptMinor: '0',
            onItsWayMinor: '500000',
            refundHeldMinor: '0',
            firstWaitingAt: null,
            paused: false,
            pausedReason: null,
            pauseOn: null,
            firstWithdrawalCapMinor: null,
            dailyLimitMinor: null,
            newAccountDelay: null,
            allowanceMinor: '0',
            allowanceLeftMinor: '0',
            bank,
            readdBank: false,
            disputeHeldMinor: '0',
          },
        },
      }),
    );
    await fakeSummary(page, { availableMinor: '0' });
    await page.goto('/dashboard/withdraw');
  }

  test('@alone states: You collect, money on its way', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await collectOnItsWay(page, {
      state: 'verified',
      bankName: 'Opay',
      last4: '5629',
    });
    const poster = page.locator('.dpw');
    await expect(
      poster.getByRole('heading', { name: 'On its way to you' }),
    ).toBeVisible();
    await expect(poster.getByTestId('withdraw-collect-figure')).toHaveText(
      '₦5,000',
    );
    await expect(
      poster.getByText('You can withdraw it once it arrives.', { exact: true }),
    ).toBeVisible();
    await expect(
      poster.getByText('Withdrawals go to Opay ••5629'),
    ).toBeVisible();
    // No name stored: the row is as it was, with no second line.
    await expect(poster.locator('.dpw-bank-name')).toHaveCount(0);
  });

  test('@alone states: You collect, the bank row shows the account holder when the read has one', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await collectOnItsWay(page, {
      state: 'verified',
      bankName: 'Opay',
      last4: '5629',
      accountName: 'Chidi Okeke',
    });
    const bank = page.locator('.dpw .dpw-bank');
    await expect(bank.locator('.dpw-bank-line')).toHaveText(
      'Withdrawals go to Opay ••5629',
    );
    await expect(bank.locator('.dpw-bank-name')).toHaveText('Chidi Okeke');
  });

  /** The owner's bank as GET /v1/me/payout-destination answers it. */
  async function payoutDestinationSays(page: Page, accountName?: string) {
    await page.route('**/v1/me/payout-destination', (route) =>
      route.request().method() !== 'GET'
        ? route.continue()
        : route.fulfill({
            json: {
              data: {
                destination: {
                  status: 'usable',
                  bankName: 'GTBank',
                  last4: '4821',
                  ...(accountName ? { accountName } : {}),
                },
                bankChangesFrom: null,
              },
            },
          }),
    );
  }

  test('@alone bank row: the amount screen shows the account holder under the bank when one is stored', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    await payoutDestinationSays(page, 'Chidi Okeke');
    await page.goto('/dashboard/withdraw');
    const bank = page.locator('.dpw .dpw-bank');
    await expect(bank.locator('.dpw-bank-name')).toHaveText('Chidi Okeke');
    await expect(bank.locator('.dpw-bank-line')).toHaveText(/ ••\d{4}$/);
    // The confirm sheet says it too, as the reference's "Name on account" row under "To".
    const poster = page.locator('.dpw');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check and confirm' });
    await expect(sheet.locator('.dpw-kv-row dt')).toHaveText([
      'To',
      'Name on account',
      'Arrives',
      'Transfer fee',
      'You’ll receive',
      'Left in your balance',
    ]);
    await expect(
      sheet
        .locator('.dpw-kv-row')
        .filter({ hasText: 'Name on account' })
        .locator('dd'),
    ).toHaveText('Chidi Okeke');
  });

  test('@alone bank row: with no name stored the amount screen row is as it was', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    await payoutDestinationSays(page);
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    const bank = poster.locator('.dpw-bank');
    await expect(bank.locator('.dpw-bank-line')).toHaveText(/ ••\d{4}$/);
    await expect(bank.locator('.dpw-bank-name')).toHaveCount(0);
    await expect(bank).toHaveText(/^\S.* ••\d{4}Change$/);
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).click();
    const sheet = page.getByRole('dialog', { name: 'Check and confirm' });
    await expect(sheet.locator('.dpw-kv-row dt')).toHaveText([
      'To',
      'Arrives',
      'Transfer fee',
      'You’ll receive',
      'Left in your balance',
    ]);
  });
});

// Task 6 (Builder B): the lower half — Your withdrawals, the journey, why money is held, the tape.
test.describe('lower', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  const withdrawal = (over: Record<string, unknown>) => ({
    payoutId: 'w',
    requestedAt: '2026-10-24T09:00:00.000000Z',
    paidAt: null,
    currency: 'NGN',
    amountMinor: '1000000',
    state: 'requested',
    bank: null,
    parts: null,
    ...over,
  });
  /** Answers the list (GET) with `page(url)`; a request (POST) goes through. */
  const fakeWithdrawals = async (
    page: Page,
    answer: (url: string) => { items: unknown[]; nextCursor: string | null },
  ) => {
    await page.route('**/v1/me/events**', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/withdrawals*', (route) =>
      route.request().method() !== 'GET'
        ? route.continue()
        : route.fulfill({ json: { data: answer(route.request().url()) } }),
    );
  };

  test('@alone lower: a sent row says how long it took, and plain Sent with no paid time', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const ago = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000).toISOString();
    const sent = (
      id: string,
      amountMinor: string,
      requested: number,
      took: number | null,
    ) =>
      withdrawal({
        payoutId: id,
        requestedAt: ago(requested),
        paidAt: took === null ? null : ago(requested - took),
        amountMinor,
        state: 'sent',
        bank: { bankName: 'GTBank', last4: '4821' },
      });
    await fakeWithdrawals(page, () => ({
      nextCursor: null,
      items: [
        sent('a', '1100000', 9000, 120),
        sent('b', '1200000', 9000, 3 * 24 * 60 + 30),
        sent('c', '1300000', 9000, null),
      ],
    }));
    await page.goto('/dashboard/withdraw');
    const history = page
      .locator('.dpw')
      .getByRole('region', { name: 'Your withdrawals' });
    const tag = (amount: string) =>
      history
        .getByRole('listitem')
        .filter({ hasText: amount })
        .first()
        .locator('.dpw-tag');
    await expect(tag('₦11,000')).toHaveText('Sent in 2 h');
    await expect(tag('₦12,000')).toHaveText('Sent in 3 days');
    await expect(tag('₦13,000')).toHaveText('Sent');
    await expect(page.locator('.dpw .dp-tape')).toContainText('landed in 2 h');
  });

  test('@alone lower: rows say what the API says', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const ago = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000).toISOString();
    await fakeWithdrawals(page, () => ({
      nextCursor: null,
      items: [
        withdrawal({
          payoutId: 'w1',
          requestedAt: ago(60),
          paidAt: ago(39),
          amountMinor: '4000000',
          state: 'sent',
          bank: { bankName: 'GTBank', last4: '4821' },
        }),
        withdrawal({
          payoutId: 'w2',
          requestedAt: ago(30),
          amountMinor: '2000000',
          state: 'processing',
        }),
        withdrawal({
          payoutId: 'w3',
          requestedAt: ago(20),
          amountMinor: '1500000',
          state: 'in_review',
        }),
        withdrawal({
          payoutId: 'w4',
          requestedAt: ago(10),
          amountMinor: '1250000',
          state: 'failed',
        }),
      ],
    }));
    await page.goto('/dashboard/withdraw');
    const history = page
      .locator('.dpw')
      .getByRole('region', { name: 'Your withdrawals' });
    const item = (amount: string) =>
      history.getByRole('listitem').filter({ hasText: amount }).first();
    await expect(item('₦40,000')).toContainText('Sent in 21 min');
    await expect(item('₦40,000')).toContainText('GTBank ••4821');
    await expect(item('₦20,000')).toContainText('On its way');
    await expect(item('₦15,000')).toContainText('Being checked');
    await expect(item('₦12,500')).toContainText('Failed');
    await expect(item('₦12,500')).toContainText(
      'Back in your balance: ₦12,500',
    );
    await expect(history.getByText(/Back in your balance/)).toHaveCount(1);
    const tape = page.locator('.dpw .dp-tape');
    await expect(tape).toHaveAttribute('aria-hidden', 'true');
    await expect(tape).toContainText('landed in 21 min');
    await expect(tape).not.toContainText('₦12,500');
  });

  test('@alone lower: a new account sees the empty list and the share tape', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/withdraw');
    const poster = page.locator('.dpw');
    await expect(
      poster.getByText('Withdrawals you make will be listed here.'),
    ).toBeVisible();
    await expect(poster.locator('.dp-tape')).toContainText('Share your link');
    await expect(
      poster.getByText('Usually there in about 30 minutes'),
    ).toBeVisible();
    await expect(poster.getByText('Why money is sometimes held')).toBeVisible();
    // Motion allowed (the lane's default is reduced): the journey's dot runs.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(poster.locator('.dpw-journey animateMotion')).toHaveCount(1);
  });

  test('@alone lower: Show more loads the next page', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await fakeWithdrawals(page, (url) =>
      url.includes('cursor=')
        ? {
            nextCursor: null,
            items: [
              withdrawal({
                payoutId: 'w9',
                amountMinor: '900000',
                state: 'sent',
              }),
            ],
          }
        : {
            nextCursor: 'c1',
            items: [withdrawal({ payoutId: 'w1', state: 'processing' })],
          },
    );
    await page.goto('/dashboard/withdraw');
    const history = page
      .locator('.dpw')
      .getByRole('region', { name: 'Your withdrawals' });
    await expect(history.getByRole('listitem')).toHaveCount(1);
    await history.getByRole('button', { name: 'Show more' }).click();
    await expect(
      history.getByRole('listitem').filter({ hasText: '₦9,000' }),
    ).toBeVisible();
    await expect(
      history.getByRole('button', { name: 'Show more' }),
    ).toHaveCount(0);
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('@alone lower: reduced motion stops the journey dot', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard/withdraw');
      const poster = page.locator('.dpw');
      await expect(poster.locator('.dpw-journey')).toBeVisible();
      await expect(poster.locator('.dpw-journey animateMotion')).toHaveCount(0);
      const track = poster.locator('.dp-tape-track');
      await expect(track).toHaveCount(1);
      expect(
        await track.evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('none');
    });
  });
});

// Task 7: offline, reduced motion, lite, keyboard and 44px targets.
test.describe('access', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone offline: money actions are disabled and say why', async ({
    page,
    browser,
    context,
  }, testInfo) => {
    // No live stream: a re-read that fails while offline would (rightly, as today) turn the quote
    // into "can't withdraw"; this test is about the actions on the data already shown.
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await withOneTip(page, browser, testInfo);
    const poster = page.locator('.dpw');
    await context.setOffline(true);
    await expect(poster.getByTestId('offline')).toHaveText(
      'You’re offline. Showing what we last had.',
    );
    const go = poster.getByRole('button', { name: /^Continue/ });
    await expect(go).toBeDisabled();
    await expect(go).toHaveAccessibleName(
      /^Continue ?\. Withdraw when you’re back online$/,
    );
    await expect(poster.locator('.dpw-hcirc')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    // The last data stays.
    await expect(poster.getByLabel('How much?')).toBeVisible();
    await context.setOffline(false);
    await expect(poster.getByTestId('offline')).toHaveCount(0);
    await expect(go).toBeEnabled();
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('@alone motion: reduced motion lands without flight', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
      await withOneTip(page, browser, testInfo);
      await withdrawEverything(page);
      const act = page.locator('.dpw-act');
      await expect(act.getByRole('heading', { level: 2 })).toHaveText(
        'Landed.',
        { timeout: WITHDRAWALS_SPREAD_MS + 30_000 },
      );
      expect(await page.locator('.dpw-mc').count()).toBe(0);
      await expect(act.locator('.dpw-stampx')).toBeVisible();
      const running = await act.evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running').length,
      );
      expect(running).toBe(0);
    });
  });

  test('@alone lite: no coins and no burst', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(WITHDRAWALS_SPREAD_MS + 120_000);
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Thanks' });
    await page.goto('/dashboard/withdraw?lite=1');
    await expect(page.locator('.dpw').getByLabel('How much?')).toBeVisible();
    let coins = 0;
    await page.exposeFunction('countCoins', (n: number) => {
      coins = Math.max(coins, n);
    });
    await page.evaluate(() => {
      new MutationObserver(() =>
        (window as unknown as { countCoins(n: number): void }).countCoins(
          document.querySelectorAll('.dpw-mc').length,
        ),
      ).observe(document.body, { childList: true, subtree: true });
    });
    await withdrawEverything(page);
    await expect(
      page.locator('.dpw-act').getByRole('heading', { level: 2 }),
    ).toHaveText('Landed.', { timeout: WITHDRAWALS_SPREAD_MS + 30_000 });
    expect(coins).toBe(0);
  });

  test('@alone keyboard: every Withdraw action is reachable and the hold works with keys', async ({
    page,
    browser,
  }, testInfo) => {
    await withOneTip(page, browser, testInfo);
    const posts = recordPosts(page);
    const poster = page.locator('.dpw');
    await poster.getByLabel('How much?').focus();
    const order: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el?.closest('.dpw')) return '';
        const ring = getComputedStyle(el).outlineStyle;
        return `${el.getAttribute('aria-label') ?? el.textContent?.trim()}|${ring}`;
      });
      order.push(name);
    }
    const names = order.map((n) => n.split('|')[0]);
    // ₦1,900 to withdraw: 25% and 50% are under the smallest withdrawal, so only All of it.
    for (const want of ['All of it', 'Press and hold', 'Change', 'Continue'])
      expect(
        names.some((n) => n?.startsWith(want)),
        `${want} in ${names.join(', ')}`,
      ).toBe(true);
    expect(
      names.findIndex((n) => n?.startsWith('Press and hold')),
    ).toBeGreaterThan(names.indexOf('All of it'));
    for (const n of order.filter((x) => x.includes('|')))
      expect(n.split('|')[1]).not.toBe('none');
    await poster.getByRole('button', { name: 'All of it' }).click();
    await poster.getByRole('button', { name: 'Continue' }).focus();
    await page.keyboard.press('Enter');
    const hold = page.getByRole('button', {
      name: 'Press and hold to withdraw ₦1,900',
    });
    await expect(hold).toBeVisible();
    await hold.focus();
    await page.keyboard.down(' ');
    await page.waitForTimeout(1500);
    await page.keyboard.up(' ');
    await expect.poll(() => posts.length).toBe(1);
  });

  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ])
    test(`@alone targets: every control is at least 44px; no sideways scroll at ${size.width}`, async ({
      page,
      browser,
    }, testInfo) => {
      await page.setViewportSize(size);
      await withOneTip(page, browser, testInfo);
      const small = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '.dpw a, .dpw button, .dpw input, .dpw [role=button]',
          ),
        ]
          .filter((el) => el.offsetParent !== null && !el.closest('.dp-sr'))
          .filter((el) => {
            const big = (x: Element) => {
              const r = x.getBoundingClientRect();
              return r.width >= 44 && r.height >= 44;
            };
            return !big(el) && !(el.parentElement && big(el.parentElement));
          })
          .map((el) => el.outerHTML.slice(0, 80)),
      );
      expect(small).toEqual([]);
      if (size.width === 390) {
        expect(await fitsViewport(page)).toBe(true);
        const go = page.locator('.dpw-continue');
        await go.scrollIntoViewIfNeeded();
        const box = await go.boundingBox();
        const bar = await page.locator('.dps-tabbar').boundingBox();
        expect(box && bar && box.y + box.height <= bar.y).toBe(true);
      }
    });
});

// Fix batch B (owner, 14 Dec 2026; gap audit D #20): a withdrawal held for a check plays "On hold"
// → "Released" when the check passes, then "Landed." when it is sent (reference holdAct).
test.describe('held, then released', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone a held withdrawal that is released plays On hold, Released, then Landed', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Motion on (the lane reduces it), so each beat is seen; lite keeps the coins away.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const { handle } = await signUpRecipient(page, testInfo);
    let state = 'in_review';
    await page.route('**/v1/me/withdrawals*', (route) =>
      route.request().method() !== 'GET'
        ? route.continue()
        : route.fulfill({
            json: {
              data: {
                nextCursor: null,
                items: [
                  {
                    payoutId: 'held-1',
                    requestedAt: new Date(Date.now() - 600_000).toISOString(),
                    paidAt: state === 'sent' ? new Date().toISOString() : null,
                    currency: 'NGN',
                    amountMinor: '1500000',
                    state,
                    bank: { bankName: 'GTBank', last4: '4821' },
                    parts: null,
                  },
                ],
              },
            },
          }),
    );
    await page.goto('/dashboard/withdraw');
    const history = page
      .locator('.dpw')
      .getByRole('region', { name: 'Your withdrawals' });
    await expect(history.getByRole('listitem').first()).toContainText(
      'Being checked',
    );
    // Seen held: nothing plays yet.
    await expect(page.locator('.dpw-act[open]')).toHaveCount(0);
    // The list re-reads on a live signal only (never on a resync): a real tip sends tips.changed,
    // which it listens to as well.
    const reread = () => tipAsVisitor(browser, handle, { name: 'Ada M.' });
    state = 'processing';
    await reread();
    const act = page.locator('.dpw-act[open]');
    await expect(act).toContainText('On hold', { timeout: 20_000 });
    await expect(act).toContainText('Your money is safe.');
    await expect(act).toContainText('Released', { timeout: 15_000 });
    await expect(act).toContainText('Check passed.');
    state = 'sent';
    await reread();
    await expect(act).toContainText('Landed.', { timeout: 20_000 });
    await expect(act.locator('.dpw-stampx')).toHaveText('LANDED');
    await expect(act).toContainText('₦15,000 is in your bank.');
  });
});
