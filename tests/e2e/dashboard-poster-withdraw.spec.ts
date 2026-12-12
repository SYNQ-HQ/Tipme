import {
  expect,
  test,
  type Browser,
  type Page,
  type Request,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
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

/** The withdrawal list as the API sends it, with every row's state set to `state`. */
async function listSays(page: Page, state: string) {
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
    await expect(row('To')).toHaveText(/••\d{4}/);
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
