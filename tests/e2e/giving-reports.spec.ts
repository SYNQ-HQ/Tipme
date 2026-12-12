import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedOrganisation } from './giving-fixtures';

// TipMe Giving, Task 15 (spec §6.5): Giving Pro's reports page. The e2e stack runs with the
// `giving` switch on (playwright.config.ts). Gifts are seeded rows; every download is the real API.
// The settlement report shows for the owner, HQ admins and Finance only.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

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
    animations: 'disabled',
    caret: 'hide',
    fullPage: true,
  });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('a Pro organisation downloads its reports as PDF and Excel', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId, categories, branches } = await seedOrganisation({
        owner: userId,
        plan: 'pro',
        branchesOn: true,
        branches: [{ slug: 'ikeja', name: 'Ikeja' }],
      });
      await seedGift({
        organisationId,
        categoryId: categories.tithe!,
        branchId: branches.ikeja!,
        status: 'successful',
        amountMinor: 500_000,
        giverName: null,
        createdAt: minutesAgo(3),
      });

      await page.goto(`/dashboard/giving?org=${organisationId}`);
      await page
        .getByRole('navigation', { name: 'Quick actions' })
        .getByRole('link', { name: 'Reports' })
        .click();
      await expect(page).toHaveURL(/\/dashboard\/giving\/reports\?org=/);
      await expect(
        page.getByRole('heading', { name: 'Reports', level: 1 }),
      ).toBeVisible();
      for (const title of [
        'Giving summary',
        'Category report',
        'Branch report',
        'Settlement report',
      ])
        await expect(
          page.getByRole('heading', { name: title, level: 2 }),
        ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'reports');

      const [xlsx] = await Promise.all([
        page.waitForEvent('download'),
        page
          .getByRole('button', { name: 'Download Excel, Giving summary' })
          .click(),
      ]);
      expect(xlsx.suggestedFilename()).toMatch(
        /^tipme-giving-summary-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/,
      );
      expect(
        readFileSync(await xlsx.path())
          .subarray(0, 2)
          .toString(),
      ).toBe('PK');
      await expect(
        page.getByRole('status').filter({ hasText: 'Downloaded.' }),
      ).toBeVisible();

      const [pdf] = await Promise.all([
        page.waitForEvent('download'),
        page
          .getByRole('button', { name: 'Download PDF, Category report' })
          .click(),
      ]);
      expect(
        readFileSync(await pdf.path())
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');
    });

    test('Free sees that reports are part of Giving Pro, with no downloads', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({ owner: userId });
      await page.goto(`/dashboard/giving/reports?org=${organisationId}`);
      await expect(
        page.getByText('PDF and Excel reports are part of Giving Pro.'),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'See Giving Pro' }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /Download/ })).toHaveCount(
        0,
      );
      expect(await fits(page)).toBe(true);
      await screen(page, 'reports-free');
    });
  });
}
