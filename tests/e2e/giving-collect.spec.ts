import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import {
  giftsOf,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures';
import { enrolOwner } from './ops-helpers';

// TipMe Giving phase 2, slice 1 (plan Task 10): a giver's You collect gift end to end on the pretend
// provider. The e2e stack seeds `giving_collect` on; the organisation is seeded with `route:
// 'collect'`. The pretend checkout offers what the server chose: bank transfer and card, but only
// bank transfer under the card rule (₦5,000).

/** Review screenshots only when GIVING_SCREENS names a folder; never a baseline, never in CI. */
async function screen(page: Page, name: string) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: `${dir}/${name}-${width}.png`,
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  });
}

const CHECKOUT_URL = /\/mock-checkout\/platform(:|%3A)mock_collect_/;

/** The giving page for Offering with a typed amount, through to the summary's Give button. */
async function toGive(page: Page, slug: string, typed: string) {
  await page.goto(`/give/${slug}/offering`);
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: /other amount/i }).fill(typed);
  return main;
}

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`a You collect gift at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('a giver completes a You collect gift and the organisation sees it', async ({
      page,
      browser,
    }, testInfo) => {
      // The organisation's owner, signed in in a window of their own.
      const ownerWindow = await browser.newContext({ viewport });
      testInfo.setTimeout(testInfo.timeout + 30_000);
      const owner = await ownerWindow.newPage();
      const who = await signUpRecipient(owner, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const org = await seedOrganisation({ owner: userId, route: 'collect' });
      // You collect takes gifts only with a checked bank.
      await seedOrganisationBank(org.organisationId);

      // The giver: a guest, ₦6,000 typed on the Offering page.
      const main = await toGive(page, org.slug, '6,000');
      await screen(page, 'collect-give');
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Give ₦6,000' }).click();

      // The pretend checkout offers both methods.
      await page.waitForURL(CHECKOUT_URL);
      const checkout = page.getByRole('main');
      await expect(
        checkout.getByRole('button', { name: /^Pay by bank transfer/ }),
      ).toBeVisible();
      await expect(
        checkout.getByRole('button', { name: /^Pay by card/ }),
      ).toBeVisible();
      await expect(checkout.locator('.mock-provider__amount')).toContainText(
        'NGN 6,000.00',
      );
      await expectAccessible(page);
      await screen(page, 'collect-checkout');

      // Paying by card lands on the receipt, which reaches the successful state.
      const [started] = await giftsOf(org.organisationId);
      expect(started).toMatchObject({ status: 'pending', route: 'collect' });
      await checkout.getByRole('button', { name: /^Pay by card/ }).click();
      await page.waitForURL(new RegExp(`/gift/${started!.giftId}$`));
      const receipt = page.getByRole('main');
      await expect(
        receipt.getByText('Paid via TipMe for Grace Assembly'),
      ).toBeVisible();
      await expect(receipt.getByText(started!.reference)).toBeVisible();
      await expectAccessible(page);
      await screen(page, 'collect-receipt');
      expect((await giftsOf(org.organisationId))[0]).toMatchObject({
        status: 'successful',
        route: 'collect',
        method: 'card',
      });

      // The owner's gifts list shows the gift's reference.
      await owner.goto(
        `/dashboard/giving/transactions?org=${org.organisationId}`,
      );
      const table = owner.getByRole('table', { name: 'Gifts, newest first' });
      const row = table
        .locator('tbody tr')
        .filter({ hasText: started!.reference });
      await expect(row).toContainText('Successful');
      await expectAccessible(owner);
      await screen(owner, 'collect-dashboard');
      await ownerWindow.close();
    });

    test("staff see a You collect gift's route, fee and booking, and the organisation's held money", async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(testInfo.timeout + 60_000);
      // A verified organisation on the Free plan (3%) with a name of its own, so its row among a shared
      // lane's held money is this test's alone.
      const name = `Grace Assembly ${randomUUID().slice(0, 6)}`;
      const org = await seedOrganisation({ route: 'collect', name });
      await seedOrganisationBank(org.organisationId);

      // A giver, a guest in a window of their own, pays ₦6,000 by card: the gift is booked on the
      // receipt's read-back.
      const giverWindow = await browser.newContext({ viewport });
      const giver = await giverWindow.newPage();
      const main = await toGive(giver, org.slug, '6,000');
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Give ₦6,000' }).click();
      await giver.waitForURL(CHECKOUT_URL);
      await giver
        .getByRole('main')
        .getByRole('button', { name: /^Pay by card/ })
        .click();
      const [gift] = await giftsOf(org.organisationId);
      await giver.waitForURL(new RegExp(`/gift/${gift!.giftId}$`));
      await expect(
        giver.getByRole('main').getByText(`Paid via TipMe for ${name}`),
      ).toBeVisible();
      await giverWindow.close();
      expect(gift).toMatchObject({ route: 'collect' });

      // Staff, in the page of this test.
      await enrolOwner(page, testInfo);
      const ops = page.getByRole('main');

      // The organisation: how it takes gifts.
      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      await expect(ops.getByRole('heading', { name, level: 1 })).toBeVisible();
      // The Details section; the Gift route panel below repeats both facts for giving.manage holders.
      const details = ops.getByRole('region', { name: 'Details' });
      await expect(
        details.getByText('You collect', { exact: true }),
      ).toBeVisible();
      await expect(
        details.getByText('Taking gifts', { exact: true }),
      ).toBeVisible();
      await expect(
        details
          .locator('dl div')
          .filter({ hasText: 'Taking gifts' })
          .getByText('Yes', { exact: true }),
      ).toBeVisible();
      // Its money, read with the code just entered: what TipMe holds for it.
      await expect(
        ops
          .getByTestId('org-money')
          .locator('dl div')
          .filter({ hasText: 'Held for it' }),
      ).toContainText('₦5,820');
      await screen(page, 'ops-collect-organisation');

      // The gift, by its reference: route, fee, what the organisation gets, and the booking.
      await page.goto('/ops/giving/gifts');
      await ops.getByLabel('Gift reference').fill(gift!.reference);
      await ops.getByRole('button', { name: 'Find gift' }).click();
      const found = ops.getByTestId('ops-gift');
      await expect(
        found.getByRole('heading', { name: gift!.reference }),
      ).toBeVisible();
      const fact = (label: string) =>
        found
          .locator('dl div')
          .filter({ has: page.getByText(label, { exact: true }) });
      await expect(fact('Route')).toContainText('You collect');
      await expect(fact('Fee')).toContainText('₦180');
      await expect(fact('To the organisation')).toContainText('₦5,820');
      await expect(fact('Booked')).toContainText('Booked');
      await expect(fact('Booked')).not.toContainText('Not booked');
      await screen(page, 'ops-collect-gift');

      // Held money: this organisation's row, not the lane's totals.
      await page.goto('/ops/collect/held');
      await expect(
        ops.getByRole('heading', { name: 'Held money', level: 1 }),
      ).toBeVisible();
      const heldRow = ops
        .getByTestId('held-organisations')
        .getByRole('listitem')
        .filter({ hasText: name });
      await expect(heldRow).toContainText('₦5,820');
      await screen(page, 'ops-collect-held');
    });

    test('a ₦5,000 You collect gift offers bank transfer only', async ({
      page,
    }) => {
      const org = await seedOrganisation({ route: 'collect' });
      await seedOrganisationBank(org.organisationId);
      const main = await toGive(page, org.slug, '5,000');
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Continue' }).click();
      await main.getByRole('button', { name: 'Give ₦5,000' }).click();
      await page.waitForURL(CHECKOUT_URL);
      const checkout = page.getByRole('main');
      await expect(
        checkout.getByRole('button', { name: /^Pay by bank transfer/ }),
      ).toBeVisible();
      await expect(
        checkout.getByRole('button', { name: /^Pay by card/ }),
      ).toHaveCount(0);
      await expect(checkout.locator('.mock-provider__amount')).toContainText(
        'NGN 5,000.00',
      );
    });
  });
}
