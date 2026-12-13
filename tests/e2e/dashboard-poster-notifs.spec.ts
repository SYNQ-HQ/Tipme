import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster notifications sheet behind the dashboard_poster switch (plan
// 2026-12-13-dashboard-small-screens-1, Task 5). Behaviour only: how it looks is checked by eye.
// @alone: the switch changes the dashboard for every account on the lane. Serial, in one worker.
test.describe.configure({ mode: 'serial' });

// A failed test must not leave the switch on for the lane's other specs.
test.afterAll(async () => {});

const bell = (page: Page, name: RegExp | string) =>
  page.getByRole('button', { name });

test("@alone notifs: with the switch off the bell opens today's panel", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard');
  await bell(page, /^Notifications,/).click();
  await expect(page.locator('.bell__panel')).toBeVisible();
  await expect(page.locator('.dpnt-sheet')).toHaveCount(0);
});

test('@alone notifs: two unread tips show the dot, open as unread rows, read once, then read', async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(true);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola' });
  await tipAsVisitor(browser, handle, { name: 'Chidi' });
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  // Every tip notification, plus the first tip's moment: wait for the count to settle.
  const posts: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes('/v1/me/notifications/read')
    )
      posts.push(request.postData() ?? '');
  });
  await page.goto('/dashboard');
  // Two tips and the first tip's moment, which the worker adds just after: wait for all three.
  const count = 3;
  const unreadBell = bell(page, `Notifications, ${count} unread`);
  await expect(unreadBell).toBeVisible({ timeout: 25_000 });
  await expect(unreadBell.locator('.dpnt-dot')).toBeVisible();

  await unreadBell.click();
  const sheet = page.locator('.dpnt-sheet');
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible();
  const tips = sheet.locator('.dpnt-item').filter({ hasText: 'from' });
  await expect(tips).toHaveCount(2);
  for (const row of await tips.all()) {
    await expect(row).toHaveAttribute('data-unread', '');
    // A tip row has no link, so it says nothing about a tap.
    await expect(row.locator('.dpnt-go')).toHaveCount(0);
    await expect(row.locator('.dpnt-ico')).toHaveAttribute(
      'data-icon',
      'heart',
    );
  }
  await expect(sheet.locator('.dpnt-item[data-unread]')).toHaveCount(count);
  // The read POST fires once, with every unread id.
  await expect.poll(() => posts.length).toBe(1);
  expect((JSON.parse(posts[0]!) as { ids: string[] }).ids).toHaveLength(count);
  await expect(bell(page, 'Notifications, none unread')).toBeVisible();

  // Closing and reopening: read now, no second POST.
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
  await bell(page, 'Notifications, none unread').click();
  await expect(page.locator('.dpnt-sheet .dpnt-item').first()).toBeVisible();
  await expect(page.locator('.dpnt-sheet .dpnt-item[data-unread]')).toHaveCount(
    0,
  );
  expect(posts).toHaveLength(1);
});

test('@alone notifs: Escape closes the sheet and focus returns to the bell', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard');
  const button = bell(page, /^Notifications,/);
  await button.click();
  await expect(page.locator('.dpnt-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dpnt-sheet')).toBeHidden();
  await expect(button).toBeFocused();
});

test('@alone notifs: an account with nothing yet says so', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard');
  await bell(page, /^Notifications,/).click();
  await expect(
    page.locator('.dpnt-sheet').getByText('Nothing yet.'),
  ).toBeVisible();
});

test('@alone notifs: the recovery-email hint shows in the sheet, and its link closes it', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await signUpRecipient(page, testInfo);
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard');
  await bell(page, /^Notifications,/).click();
  const sheet = page.locator('.dpnt-sheet');
  const link = sheet.getByRole('link', { name: 'Add a recovery email' });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/dashboard\/settings#recovery$/);
  await expect(sheet).toHaveCount(0);
});

test('@alone notifs: a row with a next step is a link, and following it closes the sheet', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(
    `INSERT INTO notifications (id, user_id, kind, title, body)
     SELECT gen_random_uuid(), user_id, 'collect_bank_refused', 'Add a bank in your name', 'We could not use that bank.'
       FROM profiles WHERE handle = $1`,
    [handle],
  );
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard');
  await bell(page, /^Notifications, [1-9]/).click();
  const sheet = page.locator('.dpnt-sheet');
  const row = sheet.getByRole('link', { name: /Add a bank in your name/ });
  await expect(row).toBeVisible();
  // It says where a tap goes (owner, 13 Dec), and the link's name says it too; the › is not read.
  await expect(row.locator('.dpnt-go')).toBeVisible();
  await expect(row.locator('.dpnt-go')).toContainText('Opens Settings');
  await expect(row.locator('.dpnt-go')).toContainText('Getting paid');
  await expect(row).toHaveAccessibleName(/Opens Settings\s*,\s*Getting paid/);
  await row.click();
  await expect(page).toHaveURL(/\/dashboard\/settings#get-paid$/);
  await expect(sheet).toHaveCount(0);
});

test('@alone notifs: rows are 16px apart, and the sheet is black under the dark theme', async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(true);
  await page.emulateMedia({ colorScheme: 'dark' });
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola' });
  await tipAsVisitor(browser, handle, { name: 'Chidi' });
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard');
  await bell(page, 'Notifications, 3 unread').click({ timeout: 25_000 });
  const sheet = page.locator('.dpnt-sheet');
  await expect(sheet.locator('.dpnt-item')).toHaveCount(3);
  await expect(page.locator('main.dps')).toHaveAttribute('data-theme', 'dark');
  await expect(sheet).toHaveCSS('background-color', 'rgb(11, 11, 11)');
  const [a, b] = await sheet
    .locator('.dpnt-item')
    .evaluateAll((els) =>
      els.slice(0, 2).map((el) => el.getBoundingClientRect()),
    );
  expect(b!.top - (a!.top + a!.height)).toBe(16);
});
