import {
  expect,
  test,
  type Browser,
  type Page,
  type Route,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN } from './stack';

// The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity):
// /dashboard/tips and /dashboard/tips/<id> pick it on the server while the switch is on, and
// today's pages otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's tips specs expect today's Tips). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

test("@alone with the switch off, Tips is today's page", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await page.goto('/dashboard/tips');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Your tips' }),
  ).toBeVisible();
  await expect(page.locator('.dpt')).toHaveCount(0);
  await page.locator('a.tip-row').first().click();
  await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
  await expect(page.getByRole('link', { name: 'Back to tips' })).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Tips again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the lilac Tips', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    await expect(page.locator('main.dps[data-scene="lilac"]')).toBeVisible();
    await expect(page.locator('.dpt')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Tips' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    // The list is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/tips?*', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
    // The frame is there and says it is still reading.
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/tips?*', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'No' } },
      }),
    );
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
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

// The tip sheet and the tip link (plan 2026-12-13-dashboard-tips-fidelity, Task 7). Its own block,
// run in order after the one above, with the switch on and put back after.
test.describe('the tip sheet', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  /** The ids of the signed-in account's tips, newest first, and the first one's detail. */
  const tipIds = (page: Page) =>
    page.evaluate(async (api) => {
      const read = await fetch(`${api}/v1/me/tips?status=all&limit=20`, {
        credentials: 'include',
      });
      const body = (await read.json()) as {
        data: { items: { tipId: string; state: string }[] };
      };
      return body.data.items.map((item) => ({
        tipId: item.tipId,
        state: item.state,
      }));
    }, API_ORIGIN);

  /** A recipient with tips from the named supporters; the first named tip carries a note. */
  async function withTips(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
    supporters: { name: string; message?: string }[],
  ) {
    const { handle } = await signUpRecipient(page, testInfo);
    for (const supporter of supporters)
      await tipAsVisitor(browser, handle, supporter);
    // The note and its controls belong to a paid tip: wait until every tip is paid, then read.
    await expect
      .poll(
        async () =>
          (await tipIds(page)).filter((tip) => tip.state === 'paid').length,
      )
      .toBe(supporters.length);
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt')).toBeVisible();
    return (await tipIds(page)).map((tip) => tip.tipId);
  }

  test('@alone sheet: tapping a card opens the tip', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 7;
    });
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    await expect(dialog.getByText('₦2,000').first()).toBeVisible();
    await expect(dialog.getByText('You keep')).toBeVisible();
    await expect(dialog.locator('.dp-paper q')).toHaveText(
      'Thanks for the lovely evening',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await expect(
      page.locator('.dpt-feed button.dpt-card').first(),
    ).toBeVisible();
    // No navigation happened: what the page set before the tap is still there.
    expect(
      await page.evaluate(
        () => (window as unknown as { __mark: number }).__mark,
      ),
    ).toBe(7);
  });

  test('@alone sheet: Back closes it and closing leaves no duplicate entry', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    // Back from the sheet: the list, no reload.
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 3;
    });
    const card = page.locator('.dpt-feed button.dpt-card').first();
    await card.click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    expect(
      await page.evaluate(
        () => (window as unknown as { __mark: number }).__mark,
      ),
    ).toBe(3);
    // Closing with Escape leaves one entry for the list: Back goes to the page before it.
    await page.goto('/dashboard');
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await card.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('@alone sheet: a tip link opens the feed with the sheet', async ({
    page,
    browser,
  }, testInfo) => {
    const [id] = await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    await page.goto(`/dashboard/tips/${id}`);
    await expect(page.locator('.dpt')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Tip' }).getByText('Ada M. tipped you'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
  });

  test('@alone sheet: tapping another card after a tip link shows that tip', async ({
    page,
    browser,
  }, testInfo) => {
    const ids = await withTips(page, browser, testInfo, [
      { name: 'Ada M.' },
      { name: 'Kemi O.' },
    ]);
    const ada = ids[1]; // newest first: Kemi, then Ada
    await page.goto(`/dashboard/tips/${ada}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    // Close Ada's sheet, then tap Kemi's card: the page was opened on Ada's link, and still shows
    // Kemi's tip, as the URL says.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.locator('.dpt-feed button.dpt-card').first().click();
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
    await expect(dialog.getByText('Ada M. tipped you')).toHaveCount(0);
    // Back closes it, Forward brings Kemi's back.
    await page.goBack();
    await expect(dialog).toBeHidden();
    await page.goForward();
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
  });

  test('@alone sheet: the URL moving to another tip while a sheet is open swaps the tip', async ({
    page,
    browser,
  }, testInfo) => {
    const ids = await withTips(page, browser, testInfo, [
      { name: 'Ada M.' },
      { name: 'Kemi O.' },
    ]);
    const [kemi, ada] = ids;
    await page.goto(`/dashboard/tips/${ada}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    // Ada's sheet stays open while the address changes to Kemi's link (what a link in the app, or
    // Back and Forward between two tip entries, does): the sheet shows Kemi's tip.
    await page.evaluate(
      (id) => history.pushState(null, '', `/dashboard/tips/${id}`),
      kemi,
    );
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
    await expect(dialog.getByText('Ada M. tipped you')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/dashboard/tips/${kemi}$`));
  });

  test('@alone sheet: Back then Forward then Escape leaves no duplicate entry', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    await page.goto('/dashboard');
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await page.goForward();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('@alone sheet: closing by Close or Back puts focus back on the card', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    const card = page.locator('.dpt-feed button.dpt-card').first();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
  });

  test('@alone sheet: an unknown tip says so', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo);
    // The read is held until the sheet has been seen waiting, so the toast (gone after 2.4 s) is
    // asserted right after it appears.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/tips/00000000-*', (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/tips/00000000-0000-0000-0000-000000000000');
    await expect(page.locator('.dpt')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeVisible();
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(
      page.locator('.dpt').getByRole('status').filter({
        hasText: 'We couldn’t find that tip',
      }),
    ).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
  });

  test('@alone sheet: hide the note from the sheet', async ({
    page,
    browser,
  }, testInfo) => {
    // No live stream: only the page's own read after Hide can take the note off its card.
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    const reread = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        new URL(res.url()).pathname === '/v1/me/tips',
    );
    await dialog.getByRole('button', { name: 'Hide this note' }).click();
    await expect(dialog.getByText('You hid this note.')).toBeVisible();
    // The page read its list again because of the Hide.
    await reread;
    // Focus stays in the sheet, on the line that says so.
    await expect(dialog.getByText('You hid this note.')).toBeFocused();
    await expect(dialog.locator('.dp-paper')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // The card has gone from paper to a black pill, and its words are nowhere on the page.
    await expect(page.locator('.dpt-feed .dpt-note')).toHaveCount(0);
    await expect(page.locator('.dpt-feed .dpt-pill')).toHaveCount(1);
    await expect(page.getByText('Thanks for the lovely evening')).toHaveCount(
      0,
    );
  });

  test('@alone sheet: it never names the payment provider', async ({
    page,
    browser,
  }, testInfo) => {
    const [id] = await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    const provider = await page.evaluate(
      async ([api, tipId]) => {
        const read = await fetch(`${api}/v1/me/tips/${tipId}`, {
          credentials: 'include',
        });
        const body = (await read.json()) as {
          data: { proof: { provider: string | null } };
        };
        return body.data.proof.provider;
      },
      [API_ORIGIN, id!],
    );
    // The API does carry it; the sheet must not show it anywhere.
    expect(provider).toBeTruthy();
    await page.goto(`/dashboard/tips/${id}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('You keep')).toBeVisible();
    const everything = await dialog.evaluate((el) =>
      [
        el.outerHTML,
        ...Array.from(el.querySelectorAll('*')).flatMap((node) => [
          node.getAttribute('aria-label') ?? '',
          node.getAttribute('title') ?? '',
        ]),
      ].join('\n'),
    );
    expect(everything.toLowerCase()).not.toContain(provider!.toLowerCase());
  });

  test.describe('in the dark theme', () => {
    test.use({ colorScheme: 'dark' });
    test('@alone sheet: dark sheet', async ({ page, browser }, testInfo) => {
      const [id] = await withTips(page, browser, testInfo, [
        { name: 'Ada M.' },
      ]);
      await page.goto(`/dashboard/tips/${id}`);
      const dialog = page.getByRole('dialog', { name: 'Tip' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS('background-color', 'rgb(11, 11, 11)');
      await expect(page.locator('main.dps')).toHaveAttribute(
        'data-scene',
        'lilac',
      );
    });
  });
});
