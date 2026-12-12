import { mkdirSync, readFileSync } from 'node:fs';
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedGifts, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';

// TipMe Giving, Task 11 (spec §6.5): the organisation's dashboard. The e2e stack runs with the
// `giving` switch on (playwright.config.ts). Gifts are seeded rows (Task 18 starts real ones); every
// read is the real API. Slice 3b adds the Paid out card and a gift's Paid out step.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Review screenshots only when GIVING_SCREENS names a folder; never a baseline, never in CI. */
async function screen(page: Page, name: string, target?: Locator) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const options = {
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled' as const,
    caret: 'hide' as const,
  };
  if (target) await target.screenshot(options);
  else await page.screenshot({ ...options, fullPage: true });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/**
 * A signed-in owner of a fresh organisation with four gifts: Tithe ₦5,000 and ₦15,000 (guests),
 * Offering ₦10,000 (named, card, QR) and a failed Welfare ₦7,000. Each test seeds its own, so the
 * tests are independent and each stays well inside the time limit (final review C, I1).
 */
async function ownerWithFourGifts(page: Page, testInfo: TestInfo) {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId, categories } = await seedOrganisation({
    owner: userId,
  });
  const base = { organisationId, status: 'successful' as const };
  await seedGift({
    ...base,
    categoryId: categories.tithe!,
    amountMinor: 500_000,
    giverName: null,
    createdAt: minutesAgo(4),
  });
  const offering = await seedGift({
    ...base,
    categoryId: categories.offering!,
    amountMinor: 1_000_000,
    method: 'card',
    source: 'qr',
    createdAt: minutesAgo(3),
  });
  await seedGift({
    ...base,
    categoryId: categories.tithe!,
    amountMinor: 1_500_000,
    giverName: null,
    createdAt: minutesAgo(2),
  });
  const failed = await seedGift({
    organisationId,
    categoryId: categories.welfare!,
    status: 'failed',
    amountMinor: 700_000,
    giverName: null,
    createdAt: minutesAgo(1),
  });
  return { organisationId, offering, failed };
}

/** The transactions page with all four gifts listed. */
async function openTransactions(page: Page, organisationId: string) {
  await page.goto(`/dashboard/giving/transactions?org=${organisationId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Transactions' }),
  ).toBeVisible();
  const table = page.getByRole('table', { name: 'Gifts, newest first' });
  await expect(table.locator('tbody tr')).toHaveCount(4);
  return table;
}

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('overview: the cards, the ring and recent gifts count successful gifts only', async ({
      page,
    }, testInfo) => {
      const { organisationId } = await ownerWithFourGifts(page, testInfo);

      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const overview = page.getByRole('region', {
        name: 'Giving',
        exact: true,
      });
      const cards = overview.getByTestId('giving-cards');
      await expect(cards.getByRole('listitem').nth(0)).toHaveText(
        /Total given\s*₦30,000/,
      );
      await expect(cards.getByRole('listitem').nth(1)).toHaveText(
        /Number of gifts\s*3/,
      );
      await expect(cards.getByRole('listitem').nth(2)).toHaveText(
        /Average gift\s*₦10,000/,
      );
      const ring = overview.getByRole('figure', {
        name: 'Share of giving by category',
      });
      await expect(ring.locator('svg circle.giving-ring__seg')).toHaveCount(2);
      await expect(ring.getByRole('listitem').nth(0)).toContainText(
        'Tithe₦20,000 · 2 gifts · 67%',
      );
      await expect(ring.getByRole('listitem').nth(1)).toContainText(
        'Offering₦10,000 · 1 gift · 33%',
      );
      await expect(overview.getByText('Welfare')).toHaveCount(0);
      // The Paid out card is read apart from the gift totals: nothing was paid to a bank, so ₦0, and
      // a link on to Settlement.
      const paidOut = overview.getByTestId('giving-paid-out');
      await expect(
        paidOut.getByRole('heading', { name: 'Paid out' }),
      ).toBeVisible();
      await expect(paidOut.locator('.giving-paid-out__figure')).toContainText(
        '₦0',
      );
      await expect(
        paidOut.getByRole('link', { name: 'See Settlement' }),
      ).toHaveAttribute('href', /\/dashboard\/giving\/settlement\?org=/);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'overview', overview);

      // The way on to every status.
      await overview.getByRole('link', { name: 'Transactions' }).click();
      await expect(page).toHaveURL(/\/dashboard\/giving\/transactions\?org=/);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Transactions' }),
      ).toBeVisible();
    });

    test('transactions: every status, filtered by category and by status', async ({
      page,
    }, testInfo) => {
      const { organisationId, offering, failed } = await ownerWithFourGifts(
        page,
        testInfo,
      );
      const table = await openTransactions(page, organisationId);
      await page
        .getByRole('combobox', { name: 'Category', exact: true })
        .selectOption({ label: 'Offering' });
      await page.getByRole('button', { name: 'Show gifts' }).click();
      await expect(table.locator('tbody tr')).toHaveCount(1);
      await expect(table.locator('tbody tr')).toContainText(offering.reference);
      await page
        .getByRole('combobox', { name: 'Category', exact: true })
        .selectOption({ label: 'All' });
      await page
        .getByRole('combobox', { name: 'Status', exact: true })
        .selectOption({ label: 'Failed' });
      await page.getByRole('button', { name: 'Show gifts' }).click();
      await expect(table.locator('tbody tr')).toHaveCount(1);
      await expect(table.locator('tbody tr')).toContainText(failed.reference);
      await expect(table.locator('tbody tr')).toContainText('Failed');
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(table.locator('tbody tr')).toHaveCount(4);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'transactions');
    });

    test('the CSV has the fixed columns, and the audit log names the download', async ({
      page,
    }, testInfo) => {
      const { organisationId, failed } = await ownerWithFourGifts(
        page,
        testInfo,
      );
      await openTransactions(page, organisationId);

      // A guest's name cell is empty.
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download as CSV' }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(
        /^tipme-giving-\d{4}-\d{2}-\d{2}\.csv$/,
      );
      const csv = readFileSync(await download.path(), 'utf8')
        .replace(/^﻿/, '')
        .trim()
        .split('\r\n');
      expect(csv[0]).toBe(
        'time,reference,category,branch,amount,status,name,contact',
      );
      expect(csv).toHaveLength(5);
      const failedCells = csv.find((line) => line.includes(failed.reference))!;
      expect(failedCells.split(',').slice(2)).toEqual([
        'Welfare',
        '',
        '7000.00',
        'Failed',
        '',
        '',
      ]);
      await expect(
        page.getByRole('status').filter({ hasText: 'Downloaded.' }),
      ).toBeVisible();

      await page.goto(`/dashboard/giving/audit?org=${organisationId}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Audit log' }),
      ).toBeVisible();
      await expect(
        page
          .getByRole('listitem')
          .filter({ hasText: 'Downloaded gifts as CSV' }),
      ).toContainText('You');
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'audit');
    });

    test('a gift: its details, the timeline Payment received → Verified, and its receipt to print', async ({
      page,
    }, testInfo) => {
      const { organisationId, offering } = await ownerWithFourGifts(
        page,
        testInfo,
      );
      const table = await openTransactions(page, organisationId);
      await table.getByRole('link', { name: offering.reference }).click();
      await expect(page).toHaveURL(
        new RegExp(`/dashboard/giving/gifts/${offering.giftId}\\?org=`),
      );
      // Pages visited before stay mounted, hidden, in the router: scope to this one's card.
      const card = page.locator('.giving-gift__card');
      const timeline = card.getByRole('region', { name: 'Timeline' });
      await expect(timeline.getByRole('listitem').nth(0)).toContainText(
        'Payment received',
      );
      await expect(timeline.getByRole('listitem').nth(1)).toContainText(
        'Verified',
      );
      // Paid out comes after Verified; this gift has not been paid out yet.
      await expect(timeline.getByRole('listitem')).toHaveCount(3);
      await expect(timeline.getByTestId('giving-gift-paid-out')).toContainText(
        'Paid out',
      );
      await expect(timeline.getByTestId('giving-gift-paid-out')).toContainText(
        'Not paid out yet.',
      );
      await expect(card.getByText('Example Giver')).toBeVisible();
      await expect(card.getByText('Card', { exact: true })).toBeVisible();
      await expect(card.getByText('QR code', { exact: true })).toBeVisible();
      await expect(
        card.getByText('The giver didn’t share a contact.'),
      ).toBeVisible();
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'gift');

      // Its receipt, to print: the giver's receipt card, no contact.
      await card.getByRole('link', { name: 'Download receipt' }).click();
      const receipt = page.locator('.gift-receipt__card');
      await expect(
        receipt.getByRole('heading', {
          level: 1,
          name: 'Thank you for giving to Grace Assembly',
        }),
      ).toBeVisible();
      await expect(receipt.getByText(offering.reference)).toBeVisible();
      await expect(
        receipt.getByRole('button', { name: 'Print or save as PDF' }),
      ).toBeVisible();
      await expect(page.getByText('e***@example.com')).toHaveCount(0);
      await expect(page.getByText('Example private note')).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'receipt');
    });
  });
}

// Fix round 1 (review I1, M3, M5, M6): what the timeline claims, failed reads, and whose page it is.
test.describe('fix round 1', () => {
  test.use({ viewport: DESKTOP });

  test('a failed gift never says the payment was received; a pending one waits', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation({
      owner: userId,
    });
    const failed = await seedGift({
      organisationId,
      categoryId: categories.welfare!,
      status: 'failed',
      giverName: null,
    });
    const pending = await seedGift({
      organisationId,
      categoryId: categories.tithe!,
      status: 'pending',
      giverName: null,
    });
    await page.goto(
      `/dashboard/giving/gifts/${failed.giftId}?org=${organisationId}`,
    );
    const failedTimeline = page
      .locator('.giving-gift__card')
      .getByRole('region', { name: 'Timeline' });
    await expect(failedTimeline.getByRole('listitem')).toHaveCount(1);
    await expect(failedTimeline).toContainText('Gift not completed');
    await expect(failedTimeline).not.toContainText('received');
    await expect(failedTimeline).not.toContainText('Verified');

    await page.goto(
      `/dashboard/giving/gifts/${pending.giftId}?org=${organisationId}`,
    );
    const pendingTimeline = page
      .locator('.giving-gift__card')
      .getByRole('region', { name: 'Timeline' });
    const steps = pendingTimeline.getByRole('listitem');
    await expect(steps).toHaveCount(2);
    await expect(steps.nth(0)).toHaveAttribute('data-done', 'false');
    await expect(steps.nth(0)).toContainText('Not received yet.');
    await expect(steps.nth(1)).toHaveAttribute('data-done', 'false');
    await expectAccessible(page);
  });

  test('a gift that fails to load can be tried again; an unknown one is not found', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation({
      owner: userId,
    });
    const gift = await seedGift({
      organisationId,
      categoryId: categories.tithe!,
      status: 'successful',
    });
    const giftRead = `**/v1/me/giving/organisations/${organisationId}/gifts/${gift.giftId}`;
    await page.route(giftRead, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'INTERNAL_ERROR', message: 'x', reference: 'r' },
        }),
      }),
    );
    await page.goto(
      `/dashboard/giving/gifts/${gift.giftId}?org=${organisationId}`,
    );
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    await expect(page.getByText('We couldn’t find that gift.')).toHaveCount(0);
    await page.unroute(giftRead);
    await retry.click();
    await expect(
      page.locator('.giving-gift__card').getByText(gift.reference),
    ).toBeVisible();

    await page.goto(
      `/dashboard/giving/gifts/00000000-0000-7000-8000-000000000009?org=${organisationId}`,
    );
    await expect(page.getByText('We couldn’t find that gift.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(
      0,
    );
  });

  test('“Show more” that fails says so and stays; an organisation that isn’t yours is not found', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation({
      owner: userId,
    });
    await seedGifts({
      organisationId,
      categoryId: categories.tithe!,
      count: 51,
    });
    await page.goto(`/dashboard/giving/transactions?org=${organisationId}`);
    const rows = page
      .getByRole('table', { name: 'Gifts, newest first' })
      .locator('tbody tr');
    await expect(rows).toHaveCount(50);
    const nextPage = (url: URL) =>
      url.pathname.endsWith('/gifts') && url.searchParams.has('cursor');
    await page.route(nextPage, (route) => route.abort());
    const more = page.getByRole('button', { name: 'Show more' });
    await more.click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Those gifts didn’t load.' }),
    ).toBeVisible();
    await expect(more).toBeVisible();
    await page.unroute(nextPage);
    await more.click();
    await expect(rows).toHaveCount(51);
    await expect(more).toHaveCount(0);

    await page.goto(
      '/dashboard/giving/transactions?org=00000000-0000-7000-8000-000000000009',
    );
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  // Final review B I2: the main Giving page agrees with the money pages. An `?org=` that isn't
  // this login's is the generic not-found, never the first organisation under the other's address.
  test('the Giving page itself: an organisation that isn’t yours is not found, never your first one', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    await seedOrganisation({ owner: userId, name: 'Grace Assembly' });
    const other = await seedOrganisation({ name: 'Hope Chapel' });
    await page.goto(`/dashboard/giving?org=${other.organisationId}`);
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
    ).toHaveCount(0);
    await expect(page.getByTestId('giving-status')).toHaveCount(0);
  });
});

/** The rendered height of a link, in CSS pixels. */
const heightOf = async (link: Locator) =>
  (await link.boundingBox())?.height ?? 0;

test.describe('final fix wave', () => {
  test.use({ viewport: PHONE });

  // Final review B I3: every standalone link is a 44px target, as `.giving-quick a` is.
  test('standalone links on the dashboard are at least 44px tall', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation({
      owner: userId,
    });
    const gift = await seedGift({
      organisationId,
      categoryId: categories.offering!,
      status: 'successful',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    // A verified organisation shows the link twice: under its name, and as a next step (get-ready R1.5).
    const viewPage = page.getByRole('link', { name: 'View giving page' });
    await expect(viewPage).toHaveCount(2);
    for (const link of await viewPage.all())
      expect(await heightOf(link)).toBeGreaterThanOrEqual(44);

    await page.goto(`/dashboard/giving/transactions?org=${organisationId}`);
    const back = page.getByRole('link', { name: 'Back to Giving' });
    await expect(back).toBeVisible();
    expect(await heightOf(back)).toBeGreaterThanOrEqual(44);

    await page.goto(
      `/dashboard/giving/gifts/${gift.giftId}/receipt?org=${organisationId}`,
    );
    const toGift = page.getByRole('link', { name: 'Back to the gift' });
    await expect(toGift).toBeVisible();
    expect(await heightOf(toGift)).toBeGreaterThanOrEqual(44);

    await page.goto(`/dashboard/giving/reports?org=${organisationId}`);
    const pro = page.getByRole('link', { name: 'See Giving Pro' });
    await expect(pro).toBeVisible();
    expect(await heightOf(pro)).toBeGreaterThanOrEqual(44);
  });

  // Carried from Part 1 (A M3, GiftDetail.contactVisible): a Viewer can't export, so the gift page
  // shows no Contact row at all, not even "didn’t share", though this giver shared one.
  test('a Viewer sees no Contact row on a gift whose giver shared one', async ({
    page,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation();
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'viewer')`,
      [organisationId, userId],
    );
    const gift = await seedGift({
      organisationId,
      categoryId: categories.offering!,
      status: 'successful',
    });
    await sql(`UPDATE giving_gifts SET share_contact = true WHERE id = $1`, [
      gift.giftId,
    ]);
    await page.goto(
      `/dashboard/giving/gifts/${gift.giftId}?org=${organisationId}`,
    );
    const card = page.locator('.giving-gift__card');
    await expect(card.getByText(gift.reference)).toBeVisible();
    await expect(card.getByText('Example Giver')).toBeVisible();
    await expect(card.getByText('Contact the giver shared')).toHaveCount(0);
    await expect(
      card.getByText('The giver didn’t share a contact.'),
    ).toHaveCount(0);
    await expect(card).not.toContainText('example.com');
    await expectAccessible(page);
  });

  // Final review B minor 3: the giver-receipt header rule (logo only) is for /gift, not for the
  // dashboard's "Download receipt" page, which keeps the dashboard's own header and footer.
  test('the dashboard’s receipt page keeps the site’s header and footer, as the gift page does', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(DESKTOP);
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const { organisationId, categories } = await seedOrganisation({
      owner: userId,
    });
    const gift = await seedGift({
      organisationId,
      categoryId: categories.offering!,
      status: 'successful',
    });
    const chrome = () =>
      page.evaluate(() =>
        ['.site-header .site-nav', '.menu-toggle', 'body > .site-footer'].map(
          (selector) => {
            const element = document.querySelector(selector);
            return [
              selector,
              element ? getComputedStyle(element).display : 'absent',
            ];
          },
        ),
      );
    await page.goto(
      `/dashboard/giving/gifts/${gift.giftId}?org=${organisationId}`,
    );
    await expect(page.locator('.giving-gift__card')).toBeVisible();
    const onGift = await chrome();
    await page.goto(
      `/dashboard/giving/gifts/${gift.giftId}/receipt?org=${organisationId}`,
    );
    await expect(page.locator('.gift-receipt__card')).toBeVisible();
    expect(await chrome()).toEqual(onGift);
  });
});
