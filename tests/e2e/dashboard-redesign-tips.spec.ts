import { expect, test, type Browser, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned frame, Tips and One tip behind dashboard_redesign (approved on the review board,
// 24 Dec 2026). Behaviour only: how it looks is checked by eye on the pull request's pictures.

const NOTE = 'You saved my graduation photos. Thank you so much.';

async function withTips(
  page: Page,
  browser: Browser,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola T', message: NOTE });
  await tipAsVisitor(browser, handle, {});
  await redesignOn(page);
  await page.goto('/dashboard/tips');
  await expect(page.locator('.dr-row')).toHaveCount(2);
  return handle;
}

test('off, Tips is as it is today; on, the menu leads from one rebuilt screen to another', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/tips');
  // Not the loading screen's own <main>, which can still be there for a moment.
  await expect(page.locator('main[data-area=recipient]')).toBeVisible();
  await expect(page.locator('main.dr')).toHaveCount(0);

  await redesignOn(page);
  await page.goto('/dashboard/tips');
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(page.getByText('No tips yet')).toBeVisible();

  await page
    .getByRole('button', { name: 'Your account and more pages' })
    .click();
  await page
    .locator('dialog.dr-more')
    .getByRole('link', { name: 'Register an organisation' })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/giving/);
  await expect(
    page
      .locator('main.dr')
      .getByRole('heading', { level: 1, name: 'Add your organisation' }),
  ).toBeVisible();
});

test('Tips: groups with what was kept, search, and a way back from no match @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Tips' }),
  ).toBeVisible();
  await expect(page.getByTestId('tips-line')).toContainText(
    '2 tips, 1 with a note. You kept ₦',
  );
  const today = page.locator('.dr-group').first();
  await expect(today.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(today).toContainText('You kept ₦');

  const search = page.getByRole('searchbox', {
    name: 'Search names and notes',
  });
  await search.fill('graduation');
  await expect(page.locator('.dr-row')).toHaveCount(1);
  await search.fill('nobody at all');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  await page.getByRole('button', { name: 'Show all tips' }).click();
  await expect(page.locator('.dr-row')).toHaveCount(2);
  await expect(search).toHaveValue('');
});

test('One tip: opens at its own address, Back closes it, and focus returns @mobile', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  const row = page.locator('.dr-row', { hasText: 'Bola T' });
  await row.click();
  const sheet = page.getByRole('dialog', { name: /^Bola T tipped you ₦/ });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
  await expect(sheet).toContainText(NOTE);
  await expect(sheet).toContainText('You keep');
  // It arrived: "You keep" says so, and no steps repeat it (owner, 28 Dec 2026).
  await expect(sheet).not.toContainText('Checked');
  await expect(sheet).not.toContainText('Ready to withdraw');
  const link = page.url();

  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/tips$/);
  await expect(row).toBeFocused();

  // The tip's own link opens the same sheet, and closing it stays on Tips.
  await page.goto(link);
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/tips$/);
});

test('One tip: a link in the sheet leads on, and the sheet left behind doesn’t go back', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.locator('.dr-row').first().click();
  await expect(page).toHaveURL(/\/dashboard\/tips\/.+/);
  await page
    .getByRole('link', { name: 'Something wrong with this tip?' })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/help$/);
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/dashboard\/help$/);
});

test('One tip: hiding a note asks first, then the note is gone everywhere', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.locator('.dr-row', { hasText: 'Bola T' }).click();
  const sheet = page.getByTestId('tip-sheet');
  await sheet.getByRole('button', { name: 'Hide note' }).click();
  await expect(
    sheet.getByRole('heading', { name: 'Hide this note?' }),
  ).toBeVisible();
  await sheet.getByRole('button', { name: 'Keep it' }).click();
  await expect(sheet).toContainText(NOTE);

  await sheet.getByRole('button', { name: 'Hide note' }).click();
  await sheet.getByRole('button', { name: 'Hide it' }).click();
  await expect(sheet.getByText('You hid this note.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.dr-row')).toHaveCount(2);
  await expect(page.getByText(NOTE)).toHaveCount(0);
});

test('One tip: a report sends its reason; a failed one says so and changes nothing', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.locator('.dr-row', { hasText: 'Bola T' }).click();
  const sheet = page.getByTestId('tip-sheet');
  await sheet.getByRole('button', { name: 'Report note' }).click();
  await sheet.getByLabel('Spam or advertising').check();
  await page.route('**/message/report', (route) => route.abort(), { times: 1 });
  await sheet.getByRole('button', { name: 'Report it' }).click();
  await expect(
    sheet.getByText('That didn’t work. Please try again.'),
  ).toBeVisible();

  const sent = page.waitForRequest('**/message/report');
  await sheet.getByRole('button', { name: 'Report it' }).click();
  expect((await sent).postDataJSON()).toEqual({ reason: 'spam' });
  await expect(sheet.getByText('You reported this note.')).toBeVisible();
});

test('a link to a tip that isn’t theirs says so and leads to all tips', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/tips/00000000-0000-4000-8000-000000000000');
  const sheet = page.getByRole('dialog', { name: 'We couldn’t find that tip' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'See all tips' }).click();
  await expect(page).toHaveURL(/\/dashboard\/tips$/);
});

test('the colour chosen in Settings is kept on every screen', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/tips');
  const main = page.locator('main.dr');
  await expect(main).toHaveAttribute('data-look', 'purple');
  await page.goto('/dashboard/settings#device');
  await main.getByRole('button', { name: 'Dark' }).click();
  await expect(main).toHaveAttribute('data-look', 'dark');
  await page.goto('/dashboard/tips');
  await expect(main).toHaveAttribute('data-look', 'dark');
});

test('hidden amounts are nowhere on Tips or in a tip', async ({
  page,
  browser,
}, testInfo) => {
  await withTips(page, browser, testInfo);
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await expect(page.locator('.dr-row')).toHaveCount(2);
  await expect(page.locator('main.dr')).not.toContainText(/₦\s?\d/);
  await page.locator('.dr-row').first().click();
  await expect(page.getByTestId('tip-sheet')).toContainText('Amount hidden');
  await expect(page.locator('main.dr')).not.toContainText(/₦\s?\d/);
});
