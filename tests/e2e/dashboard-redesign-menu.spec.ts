import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { accountOf, seedBusiness } from './business-fixtures';
import { expectAccessible, signUpRecipient, tipAsVisitor } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned account menu and notifications (batch 4, approved 24 Dec 2026).

test.slow();

const openMenu = async (page: Page) => {
  await page
    .getByRole('button', { name: 'Your account and more pages' })
    .click();
  return page.locator('dialog.dr-more');
};
const openBell = async (page: Page) => {
  await page.getByRole('button', { name: /^Notifications,/ }).click();
  return page.getByRole('dialog', { name: 'Notifications' });
};

test('the menu lists the page and a business first, marks where you are, and has the other pages @mobile', async ({
  page,
}, testInfo) => {
  const me = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(me.email);
  const name = `Iya Basira and Daughters Amala and Catering ${randomUUID().slice(0, 4)}`;
  const { businessId } = await seedBusiness({ owner: userId, name });
  await redesignOn(page);
  await page.goto('/dashboard');
  const menu = await openMenu(page);
  const mine = menu.getByRole('link', { name: `@${me.handle}` });
  await expect(mine).toHaveAttribute('aria-current', 'true');
  const business = menu.getByRole('link', { name });
  await expect(business).toContainText('You own it');
  // One line, however long the name is.
  const box = await business.boundingBox();
  expect(box?.height).toBeLessThan(70);
  for (const link of ['See my page', 'TipMe Pro', 'What’s new', 'Help'])
    await expect(menu.getByRole('link', { name: link })).toBeVisible();
  // The business is a place above, not a link again; colour and sound are in Settings only.
  await expect(
    menu.getByRole('link', { name: 'Business', exact: true }),
  ).toHaveCount(0);
  await expect(menu.getByRole('button', { name: 'Dark' })).toHaveCount(0);
  // A computer has these along the top already.
  await expect(menu.getByRole('link', { name: 'Earnings' })).toBeVisible({
    visible: testInfo.project.name === 'mobile',
  });
  await expectAccessible(page);
  await business.click();
  await page.waitForURL(
    new RegExp(`/dashboard/business\\?business=${businessId}$`),
  );
});

test('signing out asks first, and staying keeps you here', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard');
  await openMenu(page);
  const dialog = page.locator('dialog.dr-more');
  await dialog.getByRole('button', { name: 'Sign out' }).click();
  await expect(dialog).toContainText('tips still reach you');
  await dialog.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(dialog.getByRole('heading', { name: 'Account' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await openMenu(page);
  await dialog.getByRole('button', { name: 'Sign out' }).click();
  await dialog.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/sign-in/);
});

test('a tip’s notification is new, opens that tip, and is read the next time @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola T' });
  await redesignOn(page);
  await page.goto('/dashboard/withdraw');
  // Two: the tip, and that it was their first.
  await expect(
    page.getByRole('button', { name: 'Notifications, 2 unread' }),
  ).toBeVisible({ timeout: 20_000 });
  const bell = await openBell(page);
  const row = bell.getByRole('link', { name: /You got a tip/ });
  await expect(row).toContainText('from Bola T');
  await expect(row).toContainText(', new');
  await expectAccessible(page);
  await row.click();
  await expect(page.getByTestId('tip-sheet')).toContainText('Bola T');
  await page.goto('/dashboard/withdraw');
  const again = await openBell(page);
  await expect(
    again.getByRole('link', { name: /You got a tip/ }),
  ).not.toContainText(', new');
});

test('a tip that arrives while the bell is open joins the list, and is read by the next time', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/withdraw');
  const bell = await openBell(page);
  await expect(bell).toContainText('Nothing yet.');
  await tipAsVisitor(browser, handle, { name: 'Bola T' });
  const row = bell.getByRole('link', { name: /You got a tip/ });
  await expect(row).toContainText('from Bola T', { timeout: 20_000 });
  await expect(row).toContainText(', new');
  await expect(bell).not.toContainText('Nothing yet.');
  await expect(row).toHaveCount(1);
  // On the screen, so read: the count goes, and the row stays.
  await expect(
    page.getByRole('button', { name: 'Notifications, none unread' }),
  ).toBeVisible();
  await expect(row).toBeVisible();
  await page.goto('/dashboard/withdraw');
  const again = await openBell(page);
  await expect(
    again.getByRole('link', { name: /You got a tip/ }),
  ).not.toContainText(', new');
});

test('with amounts hidden no notification shows one', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, {});
  await redesignOn(page);
  await page.goto('/dashboard');
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  // The list is read as the bell opens: the tip's notice must be there by then.
  await expect(
    page.getByRole('button', { name: 'Notifications, 2 unread' }),
  ).toBeVisible({ timeout: 20_000 });
  const bell = await openBell(page);
  await expect(bell.getByRole('link', { name: /You got a tip/ })).toBeVisible();
  await expect(bell).not.toContainText(/₦\s?\d/);
});

test('a list that didn’t load says so, keeps what’s unread, and loads on Try again', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, {});
  await redesignOn(page);
  let broken = true;
  const marked: string[] = [];
  await page.route('**/v1/me/notifications', (route) =>
    broken
      ? route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
        })
      : route.fallback(),
  );
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/me/notifications/read'))
      marked.push(request.method());
  });
  await page.goto('/dashboard');
  // Two: the tip, and that it was their first.
  await expect(
    page.getByRole('button', { name: 'Notifications, 2 unread' }),
  ).toBeVisible({ timeout: 20_000 });
  const bell = await openBell(page);
  await expect(bell.getByRole('alert')).toContainText('They didn’t load.');
  expect(marked).toEqual([]);
  broken = false;
  await bell.getByRole('button', { name: 'Try again' }).click();
  await expect(bell.getByRole('link', { name: /You got a tip/ })).toBeVisible();
  await expect.poll(() => marked).toEqual(['POST']);
});
