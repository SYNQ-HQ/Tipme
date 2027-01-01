import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Home behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures.

const NOTE = 'You saved my graduation photos. Thank you so much.';

/** Two ₦2,000 tips, one with a note: ₦3,800 kept. */
async function withTips(page: Page, browser: Browser, testInfo: TestInfo) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola T', message: NOTE });
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await redesignOn(page);
  return handle;
}

/** The real answer of one read, changed before the page sees it. */
async function answer<T>(
  page: Page,
  path: string,
  change: (data: T) => unknown,
) {
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: T };
      await route.fulfill({ response, json: { data: change(body.data) } });
    },
  );
}

const jobs = (page: Page) =>
  page.getByRole('navigation', { name: 'Quick actions' });

test('Home: the balance, the newest note and a way to withdraw @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.goto('/dashboard');
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(page.getByTestId('balance')).toContainText('₦3,800');
  await expect(page.getByTestId('home-line')).toContainText(
    'Ready to withdraw. ₦3,800 came in today',
  );
  // Withdraw opens over Home, on the same steps as its own page.
  const withdraw = jobs(page).getByRole('button', { name: 'Withdraw' });
  await withdraw.click();
  const steps = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(
    steps.getByRole('textbox', { name: 'Amount to withdraw, in naira' }),
  ).toHaveValue('3,800');
  await page.keyboard.press('Escape');
  await expect(steps).toHaveCount(0);
  await expect(withdraw).toBeFocused();

  // The note's tip isn't listed twice.
  const note = page.getByRole('button', { name: new RegExp(NOTE) });
  await expect(note).toContainText('You kept ₦1,900');
  await expect(page.locator('.dr-row[data-tip]')).toHaveCount(1);
  await note.click();
  const sheet = page.getByRole('dialog', { name: /^Bola T tipped you ₦/ });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(note).toBeFocused();
});

test('Home: hiding amounts leaves none on the page, and stays after a reload', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.goto('/dashboard');
  await expect(page.getByTestId('balance')).toContainText('₦3,800');
  const eye = page.getByRole('button', { name: 'Hide amounts' });
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  const theirs = page.locator(
    '[data-testid="balance"], [data-testid="home-line"], .dr-week, .dr-note, .dr-row[data-tip]',
  );
  const clear = async () => {
    await expect(theirs).toHaveCount(5);
    for (const part of await theirs.all())
      await expect(part).not.toContainText(/₦\s?\d/);
    await expect(
      page.getByRole('img', { name: /last 7 days/ }),
    ).toHaveAccessibleName(/amounts hidden$/);
  };
  await clear();
  await page.reload();
  await clear();
});

test('Home on the first day asks to share, and lists what is left to set up', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Share your link to get your first tip',
    }),
  ).toBeVisible();
  await expect(
    jobs(page).getByRole('button', { name: 'Share my link' }),
  ).toBeVisible();
  const list = page.getByTestId('home-setup');
  await expect(
    list.getByRole('button', { name: /^Share your link/ }),
  ).toBeVisible();
  await expect(
    list.getByRole('link', { name: /^Print your QR code/ }),
  ).toHaveAttribute('href', '/dashboard/qr');
});

test('Home: an offline page is asked to go live, never to share its link', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await answer<{ pageState: string }>(page, '/v1/me/profile', (profile) => ({
    ...profile,
    pageState: 'not_live',
  }));
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Put your page online to get your first tip',
    }),
  ).toBeVisible();
  await expect(
    jobs(page).getByRole('link', { name: 'Make my page live' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /share/i })).toHaveCount(0);
});

test('Home says a failed withdrawal first, and keeps the next notice under the account', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await answer<unknown[]>(page, '/v1/me/activity', (rows) => [
    {
      kind: 'withdrawal',
      id: '00000000-0000-4000-8000-000000000001',
      at: new Date().toISOString(),
      amountMinor: '185000',
      state: 'failed',
      supporterLabel: null,
      bank: { bankName: 'GTBank', last4: '4410' },
    },
    ...rows,
  ]);
  await answer<{ pageState: string }>(page, '/v1/me/profile', (profile) => ({
    ...profile,
    pageState: 'not_live',
  }));
  await page.goto('/dashboard');
  const notice = page.getByTestId('home-notice');
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText('₦1,850 didn’t reach your bank');
  await expect(notice.getByRole('button', { name: 'See why' })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'For your account' })
      .getByRole('link', { name: /^Your page is offline/ }),
  ).toBeVisible();
});

test('Home: a failed read says so and Try again brings it back; offline, Withdraw waits', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  let broken = true;
  await page.route(
    (url) => url.pathname === '/v1/me/dashboard',
    (route) => (broken ? route.abort() : route.continue()),
  );
  await page.goto('/dashboard');
  await expect(page.getByText('That didn’t load.')).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveCount(0);
  broken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('balance')).toContainText('₦3,800');

  await page.context().setOffline(true);
  await expect(
    jobs(page).getByRole('button', {
      name: 'Withdraw when you’re back online',
    }),
  ).toBeDisabled();
});

test('Home: a withdrawal goes out from the sheet, once, and Home follows it', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  const sent: unknown[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/v1/me/withdrawals'
    )
      sent.push(request.postDataJSON());
  });
  await page.goto('/dashboard');
  await jobs(page).getByRole('button', { name: 'Withdraw' }).click();
  const steps = page.getByTestId('withdraw-sheet');
  await steps
    .getByRole('textbox', { name: 'Amount to withdraw, in naira' })
    .fill('2000');
  await steps.getByRole('button', { name: 'Continue', exact: true }).click();
  await page
    .getByTestId('withdraw-confirm')
    .getByRole('button', { name: 'Withdraw ₦2,000' })
    .dblclick();
  const out = page.getByTestId('withdrawal-sheet');
  await expect(out).toContainText('Taken from your balance');
  expect(sent).toEqual([{ amountMinor: '200000', feePaidBy: 'user' }]);
  await out.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('balance')).toContainText('₦1,800');
});

// ---- Home's one quiet suggestion (approved 31 Dec 2026, board batch 42), behind pro_suggestions ----

const SAVING = {
  home: { kind: 'saving', savedMinor: '64000', tipsMinor: '18200000' },
  priceMinor: '300000',
  team: false,
};

/** What the API would suggest, without the switch every test on the lane shares. */
const suggest = (page: Page, data: unknown) =>
  page.route(
    (url) => url.pathname === '/v1/me/suggestions',
    (route) => route.fulfill({ json: { data } }),
  );

test('Home: a suggestion can be put away, and hides this person’s money but not Pro’s price @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await suggest(page, SAVING);
  const refused: unknown[] = [];
  let works = false;
  await page.route(
    (url) => url.pathname === '/v1/me/suggestions/not-now',
    async (route) => {
      refused.push(route.request().postDataJSON());
      await route.fulfill(
        works
          ? { json: { data: { hidden: true } } }
          : { status: 400, json: { error: { code: 'NO', message: 'No' } } },
      );
    },
  );
  await page.goto('/dashboard');
  const card = page.getByTestId('suggestion');
  await expect(card).toContainText('On Pro you’d have kept ₦640 more');
  await expect(card).toContainText('You got ₦182,000 in tips.');
  await expect(card.getByRole('link', { name: 'See Pro' })).toHaveAttribute(
    'href',
    '/dashboard/pro',
  );
  // On a phone it comes before the tips, where nobody has to scroll to it.
  const phone = (page.viewportSize()?.width ?? 0) <= 860;
  const tips = page.getByRole('heading', { name: /^(Latest|Earlier) tips$/ });
  const top = async (one: typeof card) => (await one.boundingBox())!.y;
  if (phone) expect(await top(card)).toBeLessThan(await top(tips));
  if (process.env.SUG_SHOTS)
    await page.screenshot({
      path: `${process.env.SUG_SHOTS}/web-${testInfo.project.name}.png`,
    });

  await page.getByRole('button', { name: 'Hide amounts' }).click();
  await expect(card).not.toContainText(/640|182,000/);
  await expect(card).toContainText('That’s after paying ₦3,000 for it.');

  // Not heard by the server: it comes back, and says so.
  const no = card.getByRole('button', { name: 'Not now' });
  await no.click();
  await expect(page.getByText('That didn’t work. Try again.')).toBeVisible();
  works = true;
  await no.click();
  await expect(page.getByText('Hidden for a month')).toBeVisible();
  await expect(card).toHaveCount(0);
  // The finger or the keyboard goes on to what is below it.
  await expect(
    phone
      ? page.locator('.dr-grid :is(a, button)').first()
      : page.getByRole('link', { name: 'Earnings' }),
  ).toBeFocused();
  expect(refused).toEqual([{ kind: 'saving' }, { kind: 'saving' }]);
});

test('Home: a suggestion waits behind a withdrawal that failed', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await suggest(page, SAVING);
  await answer<Record<string, unknown>[]>(page, '/v1/me/activity', () => [
    {
      id: 'w1',
      kind: 'withdrawal',
      at: new Date().toISOString(),
      amountMinor: '100000',
      state: 'failed',
    },
  ]);
  const asked = page.waitForResponse((response) =>
    response.url().endsWith('/v1/me/suggestions'),
  );
  await page.goto('/dashboard');
  await asked;
  await expect(page.getByTestId('balance')).toContainText('₦3,800');
  await expect(page.locator('.dr-notice--home')).toBeVisible();
  await expect(page.getByTestId('suggestion')).toHaveCount(0);
});

test('Home: “See it on my page” opens the Studio with that style on', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await suggest(page, {
    ...SAVING,
    home: { kind: 'style', style: 'stage', times: 3 },
  });
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'See it on my page' }).click();
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(page.getByRole('radio', { name: /^Stage/ })).toBeChecked();
});
