import {
  expect,
  test,
  type Browser,
  type Page,
  type Request,
  type TestInfo,
} from '@playwright/test';
import { codeEmails, signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN } from './stack';

// The redesigned Withdraw and its withdrawal PIN steps behind dashboard_redesign (approved on the
// review board, 24 Dec 2026). Behaviour only: how it looks is checked by eye on the pull request's
// pictures. No real money: the test stack's pretend provider pays. The PIN's rules are the server's
// (its own tests prove them); here its answers are given at the API boundary.

/** One ₦2,000 tip: ₦1,900 to withdraw. */
async function withOneTip(page: Page, browser: Browser, testInfo: TestInfo) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await redesignOn(page);
}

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

const PIN = {
  required: true,
  set: true,
  locked: false,
  triesLeft: 5,
  withdrawalsFrom: null as string | null,
  resetFrom: null as string | null,
};

/** The PIN's state as the server would say it; the returned object can be changed mid-test. */
async function pinSays(page: Page, start: Partial<typeof PIN>) {
  const state = { ...PIN, ...start };
  const saved: unknown[] = [];
  await page.route('**/v1/me/withdrawal-pin', async (route) => {
    if (route.request().method() === 'PUT') {
      saved.push(route.request().postDataJSON());
      if (state.set) state.withdrawalsFrom = '2099-12-25T14:10:00.000Z';
      Object.assign(state, { set: true, locked: false, triesLeft: 5 });
    }
    await route.fulfill({ json: { data: state } });
  });
  await page.route('**/v1/me/withdrawal-pin/code', (route) =>
    route.fulfill({ status: 202, json: { data: { sent: true } } }),
  );
  return { state, saved };
}

const amount = (page: Page) =>
  page.getByRole('textbox', { name: 'Amount to withdraw, in naira' });
const go = (page: Page) =>
  page.getByRole('button', { name: 'Continue', exact: true }).click();

test('Withdraw: opens on everything, says what arrives, and follows it to the bank @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  const posts = recordPosts(page);
  await page.goto('/dashboard/withdraw');
  await expect(amount(page)).toHaveValue('1,900');
  const panel = page.locator('.dr-panel');
  await expect(panel).toContainText('₦1,900 ready to withdraw');
  await expect(panel).toContainText('Transfer fee₦50');
  await expect(panel).toContainText('You’ll receive₦1,850');
  await expect(panel).toContainText('Left in your balance₦0');

  await go(page);
  const confirm = page.getByRole('dialog', { name: 'Check and confirm' });
  await expect(confirm).toContainText('You’ll receive₦1,850');
  await expect(confirm).toContainText(
    'Once sent, a withdrawal can’t be cancelled.',
  );
  // Two quick presses still send one request.
  await confirm.getByRole('button', { name: 'Withdraw ₦1,900' }).dblclick();
  const sheet = page.getByTestId('withdrawal-sheet');
  await expect(sheet).toContainText('Leaving TipMe');
  expect(posts).toHaveLength(1);
  expect(posts[0]!.postDataJSON()).toEqual({
    amountMinor: '190000',
    feePaidBy: 'user',
  });
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.dr-outs')).toContainText('₦1,850');
  await expect(
    page.getByRole('heading', { name: 'Nothing to withdraw yet' }),
  ).toBeVisible();
});

test('Withdraw: an amount that can’t go is refused and nothing is sent', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  const posts = recordPosts(page);
  await page.goto('/dashboard/withdraw');
  await expect(amount(page)).toHaveValue('1,900');
  await amount(page).fill('999999');
  await expect(amount(page)).toHaveValue('999,999');
  await expect(
    page.getByText('That’s more than your balance of ₦1,900.'),
  ).toBeVisible();
  await go(page);
  await amount(page).fill('');
  await go(page);
  await expect(page.getByText('Enter an amount to withdraw.')).toBeVisible();
  await expect(amount(page)).toBeFocused();
  await amount(page).fill('100');
  await go(page);
  await expect(page.getByText(/^Too small\./)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(posts).toHaveLength(0);
});

test('PIN: the first one is set with a code, easy and mistyped ones are refused @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  const { saved } = await pinSays(page, { set: false });
  await page.goto('/dashboard/withdraw');
  await expect(
    page.getByRole('heading', { name: 'Set a withdrawal PIN' }),
  ).toBeVisible();
  await expect(amount(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeFocused();
  await page.getByLabel('6-digit code').fill('123456');
  await go(page);
  await page.getByLabel('New PIN').fill('1234');
  await go(page);
  await expect(page.getByText('That PIN is too easy to guess.')).toBeVisible();
  await page.getByLabel('New PIN').fill('4821');
  await go(page);
  await page.getByLabel('Repeat your PIN').fill('4822');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByText('The two PINs don’t match.')).toBeVisible();
  await page.getByLabel('Repeat your PIN').fill('4821');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByText('PIN saved')).toBeVisible();
  await expect(amount(page)).toBeVisible();
  expect(saved).toEqual([{ emailCode: '123456', pin: '4821' }]);
});

test('PIN: asked before sending, a wrong one says the tries left and the same request goes again', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  await pinSays(page, {});
  const posts = recordPosts(page);
  let tries = 0;
  await page.route('**/v1/me/withdrawals', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    tries += 1;
    if (tries === 1)
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: 'WITHDRAWAL_PIN_WRONG',
            message: 'That PIN isn’t right.',
            triesLeft: 4,
          },
        },
      });
    expect(route.request().postDataJSON().pin).toBe('4821');
    await route.continue();
  });
  await page.goto('/dashboard/withdraw');
  await expect(amount(page)).toHaveValue('1,900');
  await go(page);
  const ask = page.getByRole('dialog', { name: 'Enter your PIN' });
  const field = ask.getByLabel('Withdrawal PIN');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill('12');
  await ask.getByRole('button', { name: 'Withdraw ₦1,900' }).click();
  await expect(ask.getByText('Enter all 4 digits.')).toBeVisible();
  expect(posts).toHaveLength(0);
  await field.fill('9753');
  await ask.getByRole('button', { name: 'Withdraw ₦1,900' }).click();
  await expect(
    ask.getByText('That PIN isn’t right. 4 tries left.'),
  ).toBeVisible();
  await expect(field).toHaveValue('');
  await field.fill('4821');
  await field.press('Enter');
  await expect(page.getByTestId('withdrawal-sheet')).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1]!.headers()['idempotency-key']).toBe(
    posts[0]!.headers()['idempotency-key'],
  );
});

test('PIN: locked, then a new one makes withdrawals wait', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  const { state } = await pinSays(page, {});
  await page.route('**/v1/me/withdrawals', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    state.locked = true;
    await route.fulfill({
      status: 409,
      json: { error: { code: 'WITHDRAWAL_PIN_LOCKED', message: '' } },
    });
  });
  await page.goto('/dashboard/withdraw');
  await expect(amount(page)).toHaveValue('1,900');
  await go(page);
  await page.getByLabel('Withdrawal PIN').fill('9753');
  await page.getByRole('button', { name: 'Withdraw ₦1,900' }).click();
  await expect(
    page.getByRole('heading', { name: 'Withdrawals are locked' }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await go(page);
  await page.getByLabel('New PIN').fill('4821');
  await go(page);
  await page.getByLabel('Repeat your PIN').fill('4821');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(
    page.getByRole('heading', { name: 'Withdrawals open 25 Dec, 15:10' }),
  ).toBeVisible();
  await expect(amount(page)).toHaveCount(0);
});

test('hidden amounts: Withdraw opens empty and shows no figure of theirs', async ({
  page,
  browser,
}, testInfo) => {
  await withOneTip(page, browser, testInfo);
  await page.goto('/dashboard/withdraw');
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await expect(amount(page)).toHaveValue('');
  // The fee is everyone's, not theirs.
  await expect(page.locator('main.dr')).not.toContainText(/₦\s?[1-9],\d{3}/);
});

// Nothing answered here: the real switch, email, PIN and withdrawal. Everyone on the lane feels the
// switch, so it runs @alone and turns it off again.
test('@alone the PIN end to end: set from the emailed code, a wrong one refused, the right one withdraws', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const setPinSwitch = (on: boolean) =>
    sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('withdrawal_pin', $1, 'staff', now(), 'Set by the e2e test')
       ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
      [on],
    );
  const { handle, email } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await redesignOn(page);
  const posts = recordPosts(page);
  await setPinSwitch(true);
  try {
    // The API keeps its switches for up to 15 seconds.
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(`${API_ORIGIN}/v1/me/withdrawal-pin`)
            ).json()
          ).data?.required,
        { timeout: 30_000 },
      )
      .toBe(true);
    await page.goto('/dashboard/withdraw');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    let code = '';
    await expect(async () => {
      const [mail = ''] = await codeEmails(
        page,
        email,
        'Confirm your TipMe withdrawal PIN',
      );
      code = /\b(\d{6})\b/.exec(mail)?.[1] ?? '';
      expect(code).not.toBe('');
    }).toPass({ timeout: 30_000 });
    await page.getByLabel('6-digit code').fill(code);
    await go(page);
    await page.getByLabel('New PIN').fill('4821');
    await go(page);
    await page.getByLabel('Repeat your PIN').fill('4821');
    await page.getByRole('button', { name: 'Save PIN' }).click();
    await expect(amount(page)).toHaveValue('1,900');
    await go(page);
    const ask = page.getByRole('dialog', { name: 'Enter your PIN' });
    await ask.getByLabel('Withdrawal PIN').fill('9753');
    await ask.getByRole('button', { name: 'Withdraw ₦1,900' }).click();
    await expect(
      ask.getByText('That PIN isn’t right. 4 tries left.'),
    ).toBeVisible();
    await ask.getByLabel('Withdrawal PIN').fill('4821');
    await ask.getByRole('button', { name: 'Withdraw ₦1,900' }).click();
    await expect(page.getByTestId('withdrawal-sheet')).toBeVisible();
    const answers = await Promise.all(
      posts.map(async (post) => (await post.response())!.status()),
    );
    expect(answers[0]).toBe(400);
    expect(answers[1]).toBeLessThan(300);
  } finally {
    await setPinSwitch(false);
  }
});
