import { expect, test } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { giftsOf, seedOrganisation } from './giving-fixtures';

// Giving phase 2, slice 2, Task 10: an organisation on the direct route with no account of its own
// isn't taking gifts; its owner sets the account up from the dashboard (the pretend partner's page
// finishes it), and a giver can then give by card. The e2e stack runs with the `giving` switch on
// and PAYMENT_PROVIDER=mock. Assertions are scoped to `main`, never page-wide text.

const PHONE = { width: 390, height: 844 };

const fits = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

test.use({ viewport: PHONE });

test("an owner sets up the organisation's account and a giver gives on the direct route", async ({
  page,
  browser,
}, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 60_000);
  const owner = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(owner.email);
  const org = await seedOrganisation({
    owner: userId,
    name: 'Grace Assembly',
    route: 'direct',
    merchantAccount: false,
  });

  // The giving page says it isn't taking gifts yet (a giver's window, nothing signed in).
  const giverWindow = await browser.newContext({ viewport: PHONE });
  const giver = await giverWindow.newPage();
  await giver.goto(`/give/${org.slug}`);
  await expect(
    giver
      .getByRole('main')
      .getByText('This organisation isn’t taking gifts yet.'),
  ).toBeVisible();

  // The owner's dashboard: how gifts reach you, then Set up account.
  await page.goto(`/dashboard/giving?org=${org.organisationId}`);
  const main = page.getByRole('main');
  const section = main.getByRole('region', { name: 'How gifts reach you' });
  await expect(
    section.getByText(
      'Gifts go into your organisation’s account with our payment partner.',
    ),
  ).toBeVisible();
  await expect(
    section.getByText(
      'TipMe sets this. Contact TipMe if you think it should change.',
    ),
  ).toBeVisible();
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);
  await section.getByRole('button', { name: 'Set up account' }).click();

  // The pretend partner's page, then back to the dashboard, ready.
  await page.waitForURL(/\/mock-onboarding\//);
  await page
    .getByRole('main')
    .getByRole('button', { name: /Finish set-up/ })
    .click();
  await page.waitForURL(/\/dashboard\/giving\?.*#route$/);
  const back = page
    .getByRole('main')
    .getByRole('region', { name: 'How gifts reach you' });
  await expect(
    back.getByText('Your account with our payment partner is ready.'),
  ).toBeVisible();
  await expect(back.getByRole('button')).toHaveCount(0);
  expect(page.url()).not.toContain('direct-account=');

  // The giver gives ₦10,000 by card and sees the successful receipt.
  await giver.goto(`/give/${org.slug}`);
  const give = giver.getByRole('main');
  await give
    .getByRole('list', { name: 'Categories' })
    .getByRole('button', { name: 'Offering' })
    .click();
  await give.getByText('₦10,000', { exact: true }).click();
  await give.getByRole('button', { name: 'Continue' }).click();
  await give.getByRole('button', { name: 'Continue' }).click();
  await give.getByRole('button', { name: 'Give ₦10,000' }).click();
  await giver.waitForURL(/\/mock-checkout\//);
  await giver
    .getByRole('main')
    .getByRole('button', { name: /^Pay by card/ })
    .click();
  await giver.waitForURL(/\/gift\/[0-9a-f-]{36}$/);
  await expect(
    giver.getByRole('main').getByText('Confirmed', { exact: true }),
  ).toBeVisible();
  await giverWindow.close();

  // The organisation's gift list shows the gift.
  const [gift] = await giftsOf(org.organisationId);
  expect(gift).toMatchObject({ status: 'successful', route: 'direct' });
  await page.goto(`/dashboard/giving/transactions?org=${org.organisationId}`);
  const table = page
    .getByRole('main')
    .getByRole('table', { name: 'Gifts, newest first' });
  await expect(
    table.locator('tbody tr').filter({ hasText: gift!.reference }),
  ).toContainText('Successful');
});
