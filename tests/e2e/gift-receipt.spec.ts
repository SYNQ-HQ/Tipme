import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { giftTokenFor, seedGift, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';

// TipMe Giving, Task 12 (spec §6.1 "Receipts", §8): the giver's receipt at /gift/<id>, opened with
// the gift's status token. It says "checking" until the server has the payment read back, then the
// success words. The e2e stack runs with the `giving` switch on (playwright.config.ts).

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Review screenshots (VISUAL-QUALITY-GATE.md): only when GIVING_SCREENS names a folder. */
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

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** The site's header is the TipMe logo alone, and its footer steps aside. */
async function expectLogoOnly(page: Page) {
  const header = page.locator('header.site-header');
  await expect(header).toBeVisible();
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('button')).toHaveCount(0);
  await expect(header.locator('.site-nav')).toBeHidden();
  await expect(page.locator('body > .site-footer')).toBeHidden();
}

const seed = async (
  status: 'pending' | 'successful' | 'failed' | 'refunded',
  options: { branch?: boolean } = {},
) => {
  const org = await seedOrganisation({
    plan: options.branch ? 'pro' : 'free',
    branchesOn: Boolean(options.branch),
    branches: options.branch
      ? [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }]
      : [],
  });
  const gift = await seedGift({
    organisationId: org.organisationId,
    categoryId: org.categories['offering']!,
    branchId: options.branch ? org.branches['ikeja']! : null,
    status,
  });
  return { org, ...gift };
};

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport });

    test('pending until the server has read the payment back, then the success words', async ({
      page,
    }) => {
      const gift = await seed('pending');
      await page.goto(gift.link);
      const live = page.locator('[data-status-live]');
      await expect(live.getByRole('heading', { level: 1 })).toHaveText(
        'Checking your gift',
      );
      await expect(live).toContainText(
        'We’re confirming your gift with our payment partner.',
      );
      await expect(page.getByText('Paid via TipMe')).toHaveCount(0);
      // The token leaves the address bar once the page has it.
      await expect(page).toHaveURL(new RegExp(`/gift/${gift.giftId}$`));
      await expectLogoOnly(page);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'gift-pending');

      // The server's read-back (Task 18) is what flips the row; the page then shows it.
      await sql(
        `UPDATE giving_gifts SET status = 'successful', verified_at = now() WHERE id = $1`,
        [gift.giftId],
      );
      await expect(live.getByRole('heading', { level: 1 })).toHaveText(
        'Thank you for giving to Grace Assembly',
        { timeout: 20_000 },
      );
      await expect(
        page.getByText('Paid via TipMe for Grace Assembly'),
      ).toBeVisible();
      await expectAccessible(page);
      await screen(page, 'gift-successful');
    });

    test('a verified gift shows its details and nothing about the giver', async ({
      page,
    }) => {
      const gift = await seed('successful', { branch: true });
      await page.goto(gift.link);
      const receipt = page.getByRole('region', { name: 'Your receipt' });
      await expect(receipt).toContainText('Grace Assembly');
      await expect(receipt).toContainText('Ikeja');
      await expect(receipt).toContainText('Offering');
      await expect(receipt).toContainText('₦10,000');
      await expect(receipt).toContainText(gift.reference);
      await expect(receipt).toContainText('Confirmed');
      const main = page.getByRole('main');
      for (const hidden of [
        'Example Giver',
        'Example private note',
        'example-sealed',
        'example.com',
      ])
        await expect(main).not.toContainText(hidden);
      expect(await fits(page)).toBe(true);
      await screen(page, 'gift-successful-branch');
    });

    test('a failed gift says so and offers another try', async ({ page }) => {
      const gift = await seed('failed');
      await page.goto(gift.link);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'This gift didn’t go through',
        }),
      ).toBeVisible();
      await expect(page.getByText('Paid via TipMe')).toHaveCount(0);
      await expect(page.getByText('Thank you for giving')).toHaveCount(0);
      const again = page.getByRole('link', {
        name: 'Give to Grace Assembly again',
      });
      await expect(again).toHaveAttribute('href', `/give/${gift.org.slug}`);
      await expectAccessible(page);
      expect(await fits(page)).toBe(true);
      await screen(page, 'gift-failed');
    });
  });
}

test('a reload in the same tab keeps the receipt; without the token it is incomplete', async ({
  page,
}) => {
  const gift = await seed('successful');
  await page.goto(gift.link);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Thank you for giving',
  );
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Thank you for giving',
  );
  // A fresh tab (no session) with the bare address has no token.
  const origin = new URL(page.url()).origin;
  const other = await page.context().browser()!.newContext();
  const bare = await other.newPage();
  await bare.goto(`${origin}/gift/${gift.giftId}`);
  await expect(
    bare.getByRole('heading', {
      level: 1,
      name: 'This receipt link is incomplete',
    }),
  ).toBeVisible();
  // Final review B I3: the one way on is a 44px target.
  const onward = bare.getByRole('link', { name: 'Go to TipMe' });
  expect((await onward.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await other.close();
});

test('a wrong token, or a tip-style one, finds nothing', async ({ page }) => {
  const gift = await seed('successful');
  await page.goto(`/gift/${gift.giftId}#t=${'A'.repeat(43)}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'We couldn’t find this gift' }),
  ).toBeVisible();
  const onward = page.getByRole('link', { name: 'Go to TipMe' });
  expect((await onward.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  // The token another gift would have does not open this one.
  const other = await seed('successful');
  await page.goto(`/gift/${gift.giftId}#t=${giftTokenFor(other.giftId)}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'We couldn’t find this gift' }),
  ).toBeVisible();
});
