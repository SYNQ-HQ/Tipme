import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { codeFor, enrolOwner, secondOwner, sql } from './ops-helpers';

// Live payments hold (spec 2026-12-14, owner's answers): one staff member closes every new payment at
// once from admin; a tip page then shows its closed state. Opening again needs a second person. Pretend
// provider only: nothing here reaches the payment partner.

const card = (page: Page) =>
  page.getByRole('main').getByTestId('switch-live_payments');

/** A supporter on @ada taps Tip: the server decides whether checkout opens or the form closes. */
async function tapTip(page: Page) {
  await page.goto('/@ada');
  // Short waits, so a page still cached closed fails this try and the next one reloads it.
  await page
    .getByRole('radio', { name: '5,000 NGN' })
    .click({ timeout: 3_000 });
  await page.getByRole('button', { name: /^Tip ₦/ }).click({ timeout: 3_000 });
}
const closed = (page: Page) =>
  page.getByRole('heading', { name: /^Tipping opens soon on .+’s page\.$/ });

// @alone: the hold closes checkout for every page, so nothing may run beside it.
test('@alone live payments: one person holds them, the tip page closes, a second person opens them again', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  await enrolOwner(page, testInfo);
  const second = await secondOwner(browser, testInfo);
  const supporter = await (
    await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      reducedMotion: 'reduce',
    })
  ).newPage();
  try {
    await page.goto('/ops/switches');
    const hold = card(page);
    await expect(hold.getByText('Money', { exact: true })).toBeVisible();
    await expect(hold.getByTestId('switch-state')).toContainText('On');
    await expect(hold.getByTestId('switch-approval-hint')).toHaveText(
      'Turning this off closes checkout at once. Turning it back on asks a second person when one is available.',
    );
    await expect(hold.getByText(/^Replaces the /)).toHaveCount(0);

    // Off: at once, by this one person.
    await hold.getByRole('button', { name: 'Turn Live payments off…' }).click();
    await hold
      .getByLabel('Why turn Live payments off?')
      .fill('Partner is charging cards twice');
    await hold.getByRole('button', { name: 'Turn off now' }).click();
    await expect(hold.getByTestId('switch-state')).toContainText('Off');
    await expect(
      hold.getByText('Waiting for a second person', { exact: true }),
    ).toHaveCount(0);
    await expectAccessible(page);

    // The Overview says checkout is held.
    await page.goto('/ops');
    await expect(page.getByTestId('live-now')).toHaveText(
      'Live payments: held. Checkout closed for everyone.',
    );

    // A supporter sees the closed state up front, with no pay button (review item 2: the page reads
    // tippingOpen false, on a test copy too). The web's page cache refreshes within about 30 s.
    await expect(async () => {
      await supporter.goto('/@ada');
      await expect(closed(supporter)).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 70_000 });
    await expect(supporter.getByRole('button', { name: /^Tip ₦/ })).toHaveCount(
      0,
    );

    // On: waits for a second person.
    await page.goto('/ops/switches');
    await hold.getByRole('button', { name: 'Turn Live payments on…' }).click();
    await hold
      .getByLabel('Why turn Live payments on?')
      .fill('Partner fixed the double charges');
    await hold.getByRole('button', { name: 'Ask for approval' }).click();
    await expect(
      hold.getByText('Waiting for a second person', { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(hold.getByTestId('switch-state')).toContainText('Off');

    await second.page.goto('/ops/approvals');
    const request = second.page
      .getByRole('article')
      .filter({ hasText: 'Turn Live payments on' });
    await request.getByRole('button', { name: 'Approve…' }).click();
    await request.getByLabel('Authenticator code').fill(await codeFor(second));
    await request.getByRole('button', { name: 'Approve and run' }).click();
    await expect(request).toHaveCount(0);
    await page.reload();
    await expect(hold.getByTestId('switch-state')).toContainText('On');

    // The tip page takes tips again: a pick reaches the pretend checkout.
    await expect(async () => {
      await tapTip(supporter);
      await supporter.waitForURL(/\/mock-checkout\/mock_pay_/, {
        timeout: 5_000,
      });
    }).toPass({ timeout: 70_000 });
  } finally {
    await sql(
      `UPDATE feature_switches SET enabled = true, source = 'staff' WHERE key = 'live_payments'`,
    );
    await supporter.context().close();
    await second.context.close();
  }
});
