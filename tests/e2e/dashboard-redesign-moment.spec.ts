import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { redesignOn } from './redesign-preview';

// A tip arriving in the redesigned dashboard (approved on the review board, 24 Dec 2026): the full
// moment on a resting Home, one line anywhere else, and never over what the person is doing.

/** Longer than the dashboard's own 10 s check, for a run without live updates. */
const ARRIVES = { timeout: 25_000 };

async function withOneTip(page: Page, browser: Browser, testInfo: TestInfo) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await redesignOn(page);
  return handle;
}
/** The dashboard has read the tips so far, so only later ones are new. */
const settled = (page: Page) =>
  expect
    .poll(
      () => page.evaluate(() => localStorage.getItem('tm-tips-seen')),
      ARRIVES,
    )
    .not.toBeNull();
const moment = (page: Page) => page.getByTestId('tip-moment');
const line = (page: Page) => page.getByTestId('tip-line');

test('A tip on a resting Home gets the moment, and the balance follows @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const handle = await withOneTip(page, browser, testInfo);
  await page.goto('/dashboard');
  await expect(page.getByTestId('balance')).toContainText('₦1,900');
  await settled(page);
  // An old tip is never announced.
  await expect(moment(page)).toHaveCount(0);
  await tipAsVisitor(browser, handle, {
    name: 'Bola T',
    message: 'Thank you.',
  });
  await expect(moment(page)).toBeVisible(ARRIVES);
  await expect(moment(page)).toContainText('from Bola T');
  await expect(moment(page)).toContainText('Thank you.');
  await expect(moment(page)).toContainText('₦1,900');
  const done = moment(page).getByRole('button', { name: 'Done' });
  await expect(done).toBeFocused();
  await done.click();
  await expect(moment(page)).toHaveCount(0);
  await expect(page.getByTestId('balance')).toContainText('₦3,800');
  // Told once: not again on the next visit.
  await page.reload();
  await expect(page.getByTestId('balance')).toContainText('₦3,800');
  await page.waitForTimeout(1500);
  await expect(moment(page)).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
});

test('Tips that came while away are told together', async ({
  page,
  browser,
}, testInfo) => {
  const handle = await withOneTip(page, browser, testInfo);
  await page.goto('/dashboard');
  await settled(page);
  await page.goto('about:blank');
  await tipAsVisitor(browser, handle, { name: 'Bola T' });
  await tipAsVisitor(browser, handle, { name: 'Chidi' });
  await page.goto('/dashboard');
  await expect(moment(page)).toContainText(
    'from 2 people while you were away',
    ARRIVES,
  );
  await expect(moment(page)).toContainText('₦3,800');
  await page.keyboard.press('Escape');
  await expect(moment(page)).toHaveCount(0);
});

test('While filling in a withdrawal a tip is one line, with See it only after @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const handle = await withOneTip(page, browser, testInfo);
  await page.goto('/dashboard');
  await settled(page);
  await page
    .getByRole('navigation', { name: 'Quick actions' })
    .getByRole('button', { name: 'Withdraw' })
    .click();
  const field = page.getByRole('textbox', {
    name: 'Amount to withdraw, in naira',
  });
  await field.fill('1500');
  await tipAsVisitor(browser, handle, { name: 'Bola T' });
  await expect(line(page)).toContainText('Bola T tipped you ₦1,900', ARRIVES);
  await expect(moment(page)).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('1,500');
  await expect(line(page).getByRole('button', { name: 'See it' })).toHaveCount(
    0,
  );
  await page.keyboard.press('Escape');
  // The smallest phone still shows all of it, the amount last.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(
    line(page).getByRole('button', { name: 'See it' }),
  ).toBeVisible();
  expect(
    await line(page)
      .locator('> span')
      .evaluate((text) => text.scrollHeight - text.clientHeight),
  ).toBeLessThanOrEqual(1);
  await page.setViewportSize(size);
  await line(page).getByRole('button', { name: 'See it' }).click();
  await expect(moment(page)).toContainText('from Bola T');
});

test('On another page a tip is one line that can be closed; hidden details stay hidden', async ({
  page,
  browser,
}, testInfo) => {
  const handle = await withOneTip(page, browser, testInfo);
  await page.route('**/v1/me/notification-preferences', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.hideTipDetailsInPopups = true;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/dashboard/withdraw');
  await settled(page);
  await tipAsVisitor(browser, handle, { name: 'Bola T', message: 'Secret.' });
  await expect(line(page)).toContainText('You got a new tip', ARRIVES);
  await expect(line(page)).not.toContainText(/Bola|₦/);
  await line(page).getByRole('button', { name: 'See it' }).click();
  await expect(moment(page)).toContainText('You got tipped.');
  await expect(moment(page)).not.toContainText(/Bola|₦|Secret/);
});
