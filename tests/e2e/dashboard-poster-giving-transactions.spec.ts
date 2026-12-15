import { mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedGifts, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Transactions behind the dashboard_poster switch (the Giving board's G3, approved 15 Dec
// 2026, on the base scene in light and dark): /dashboard/giving/transactions picks it on the server
// while the switch is on, and today's page otherwise. Every read, filter, page, role check and
// download is today's (useGivingOrganisation, useGivingTransactions). Behaviour only: how it looks
// is checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/** The frame's theme, as its button sets it (the saved choice), without reloading the page. */
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
  const frame = page.locator('main.dps');
  await expect(frame).toHaveAttribute('data-theme', theme);
  // The frame eases its colour over 0.7 s: measured and photographed once it has landed.
  await expect(frame).toHaveCSS(
    'background-color',
    theme === 'dark' ? 'rgb(11, 11, 11)' : 'rgb(244, 242, 238)',
  );
}

/** No sideways scroll: the table reflows on a phone, it never scrolls the page. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpgt, when TIPME_UI_CHECKS=enforce. The frame around it (top row, footer) is shared by every
 * poster page and checked with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpgt')
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations in the page's content (UI checks only), and a photo when GIVING_POSTER_SCREENS
 * names a folder (never a baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      // No focus ring left over from a click (the skip link once took it).
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        // A full-page photo draws the phone's fixed tab bar partway down, over the page, and can
        // catch the skip link mid-way: both left out of the photo, never out of the page.
        style:
          viewport === PHONE
            ? '.dps-tabbar, .skip-link { visibility: hidden; }'
            : '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

type Role = 'owner' | 'branch_admin' | 'viewer';

/**
 * A signed-in person with a role at a fresh Giving Pro organisation with branches and four gifts,
 * one of each status: a confirmed Tithe ₦5,000 at North (a guest), a pending Offering ₦10,000 at Central (named),
 * a refunded Tithe ₦15,000 at North and a failed Welfare ₦7,000 at North. Made-up names only.
 */
async function personWithGifts(
  page: Page,
  testInfo: TestInfo,
  { role = 'owner', gifts = true }: { role?: Role; gifts?: boolean } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    plan: 'pro',
    name: 'Grace Assembly',
    branchesOn: true,
    branches: [
      { slug: `north-${randomUUID().slice(0, 6)}`, name: 'North branch' },
      { slug: `central-${randomUUID().slice(0, 6)}`, name: 'Central branch' },
    ],
  });
  const [north, central] = Object.values(seeded.branches);
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? north : null,
      ],
    );
  const out = { who, ...seeded, refs: {} as Record<string, string> };
  if (!gifts) return out;
  const { organisationId, categories } = seeded;
  out.refs.successful = (
    await seedGift({
      organisationId,
      categoryId: categories.tithe!,
      branchId: north,
      status: 'successful',
      amountMinor: 500_000,
      giverName: null,
      createdAt: minutesAgo(4),
    })
  ).reference;
  out.refs.pending = (
    await seedGift({
      organisationId,
      categoryId: categories.offering!,
      branchId: central,
      status: 'pending',
      amountMinor: 1_000_000,
      createdAt: minutesAgo(3),
    })
  ).reference;
  out.refs.refunded = (
    await seedGift({
      organisationId,
      categoryId: categories.tithe!,
      branchId: north,
      status: 'refunded',
      amountMinor: 1_500_000,
      giverName: null,
      createdAt: minutesAgo(2),
    })
  ).reference;
  out.refs.failed = (
    await seedGift({
      organisationId,
      categoryId: categories.welfare!,
      branchId: north,
      status: 'failed',
      amountMinor: 700_000,
      giverName: null,
      createdAt: minutesAgo(1),
    })
  ).reference;
  return out;
}

const transactions = (organisationId: string) =>
  `/dashboard/giving/transactions?org=${organisationId}`;

const table = (page: Page) =>
  page.getByRole('table', { name: 'Gifts, newest first' });

test("@alone with the switch off, Transactions is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await personWithGifts(page, testInfo);
  await page.goto(transactions(organisationId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Transactions' }),
  ).toBeVisible();
  await expect(table(page).locator('tbody tr')).toHaveCount(4);
  await expect(
    page.locator('.giving-transactions .giving-table'),
  ).toBeVisible();
  await expect(page.locator('.dpgt')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Transactions again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner: the base scene head, every status as the board draws it, filters, light and dark', async ({
    page,
  }, testInfo) => {
    const { organisationId, refs } = await personWithGifts(page, testInfo);
    await page.goto(transactions(organisationId));
    // The calm base scene: the frame's own, no poster colour.
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(page.locator('main.dps')).not.toHaveAttribute(
      'data-scene',
      /.+/,
    );
    const head = page.getByRole('region', { name: 'Transactions' });
    await expect(
      head.getByRole('link', { name: 'Back to Giving' }),
    ).toHaveAttribute('href', `/dashboard/giving?org=${organisationId}`);
    await expect(head.getByText('Grace Assembly')).toBeVisible();
    await expect(head.getByText('Gifts, newest first.')).toBeVisible();

    const rows = table(page).locator('tbody tr');
    await expect(rows).toHaveCount(4);
    // Newest first; each status in words, the not-done ones as tags.
    await expect(rows.nth(0)).toContainText(refs.failed!);
    const row = (ref: string) => rows.filter({ hasText: ref });
    await expect(row(refs.failed!).locator('.dpgt-tag-bad')).toHaveText(
      'Failed',
    );
    await expect(row(refs.refunded!).locator('.dpgt-tag-warn')).toHaveText(
      'Refunded',
    );
    await expect(row(refs.pending!).locator('.dpgt-tag-warn')).toHaveText(
      'Pending',
    );
    await expect(row(refs.pending!)).toContainText('Example Giver');
    await expect(row(refs.pending!)).toContainText('Central branch');
    await expect(row(refs.successful!)).toContainText('Successful');
    await expect(row(refs.successful!).locator('.dpgt-tag')).toHaveCount(0);
    await expect(row(refs.successful!)).toContainText('₦5,000');
    await expect(row(refs.successful!)).toContainText('Guest');
    // A reference opens the gift, as today.
    await expect(
      row(refs.pending!).getByRole('link', { name: refs.pending! }),
    ).toHaveAttribute('href', new RegExp(`/dashboard/giving/gifts/`));
    await atBothWidths(page, 'g3-1-owner');
    // The dark theme: this page is built for it (the frame's button is there).
    await setTheme(page, 'dark');
    await expect(page.locator('main.dps')).toHaveCSS(
      'background-color',
      'rgb(11, 11, 11)',
    );
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await setTheme(page, 'light');

    // Filters: today's form, today's read.
    await page
      .getByRole('combobox', { name: 'Status', exact: true })
      .selectOption({ label: 'Refunded' });
    await page.getByRole('button', { name: 'Show gifts' }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(refs.refunded!);
    await expect(
      page.getByRole('button', { name: 'Clear filters' }),
    ).toBeVisible();
    await atBothWidths(page, 'g3-2-filtered');
    await page
      .getByRole('combobox', { name: 'Branch', exact: true })
      .selectOption({ label: 'Central branch' });
    await page.getByRole('button', { name: 'Show gifts' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'No gifts match these filters.' }),
    ).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    await atBothWidths(page, 'g3-3-no-match');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(rows).toHaveCount(4);
    await expect(
      page.getByRole('combobox', { name: 'Status', exact: true }),
    ).toHaveValue('');
  });

  test('@alone CSV: preparing, downloaded with today’s file, and a failed file', async ({
    page,
  }, testInfo) => {
    const { organisationId, refs } = await personWithGifts(page, testInfo);
    await page.goto(transactions(organisationId));
    await expect(table(page).locator('tbody tr')).toHaveCount(4);
    const button = page.getByRole('button', { name: 'Download as CSV' });
    const line = page.locator('.dpgt-csv').getByRole('status');

    // Held, to show Preparing; then let through to today's file.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    await page.route('**/gifts.csv**', async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    const downloading = page.waitForEvent('download');
    await button.click();
    await expect(line).toHaveText('Preparing your file…');
    await atBothWidths(page, 'g3-5-csv-preparing');
    release();
    const download = await downloading;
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
    expect(csv.some((cells) => cells.includes(refs.refunded!))).toBe(true);
    await expect(line).toHaveText(/^Downloaded\./);
    await expect(line).toHaveClass(/dpgt-ok/);
    await atBothWidths(page, 'g3-6-csv-downloaded');

    fail = true;
    await button.click();
    await expect(line).toHaveText(
      'We couldn’t prepare the file. Please try again.',
    );
    await expect(line).toHaveClass(/dpgt-bad/);
    await atBothWidths(page, 'g3-7-csv-failed');
  });

  test('@alone branch admin: no Branch filter or column, and no CSV, as today', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      role: 'branch_admin',
    });
    await page.goto(transactions(organisationId));
    // Their own branch's gifts only (North): today's read.
    await expect(table(page).locator('tbody tr')).toHaveCount(3);
    await expect(
      page.getByRole('combobox', { name: 'Branch', exact: true }),
    ).toHaveCount(0);
    await expect(
      table(page).getByRole('columnheader', { name: 'Branch' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Download as CSV' }),
    ).toHaveCount(0);
    await atBothWidths(page, 'g3-8-branch-admin');
  });

  test('@alone viewer: every gift, the filters, and no CSV', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      role: 'viewer',
    });
    await page.goto(transactions(organisationId));
    await expect(table(page).locator('tbody tr')).toHaveCount(4);
    await expect(
      page.getByRole('combobox', { name: 'Branch', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Download as CSV' }),
    ).toHaveCount(0);
    await atBothWidths(page, 'g3-9-viewer');
  });

  test('@alone no gifts yet: today’s words on a slip', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      gifts: false,
    });
    await page.goto(transactions(organisationId));
    await expect(
      page.getByRole('heading', {
        level: 2,
        name: 'No gifts yet. They show here as people give.',
      }),
    ).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    await atBothWidths(page, 'g3-4-no-gifts');
  });

  test('@alone Show more: a page that fails says so and stays; the next try adds it', async ({
    page,
  }, testInfo) => {
    const { organisationId, categories } = await personWithGifts(
      page,
      testInfo,
      { gifts: false },
    );
    await seedGifts({
      organisationId,
      categoryId: categories.tithe!,
      count: 51,
    });
    await page.goto(transactions(organisationId));
    const rows = table(page).locator('tbody tr');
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
    await atBothWidths(page, 'g3-10-more-failed');
    await page.unroute(nextPage);
    await more.click();
    await expect(rows).toHaveCount(51);
    await expect(more).toHaveCount(0);
  });

  test('@alone loading, then a failed read with Try again; another organisation is not found', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    const gifts = (url: URL) => url.pathname.endsWith('/gifts');
    await page.route(gifts, async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    await page.goto(transactions(organisationId));
    await expect(
      page.locator('.dpgt-list').getByText('Loading your giving'),
    ).toBeAttached();
    await atBothWidths(page, 'g3-11-loading');
    release();
    await expect(table(page).locator('tbody tr')).toHaveCount(4);

    fail = true;
    await page.goto(transactions(organisationId));
    await expect(
      page.locator('.dpgt-list').getByText('Your giving didn’t load.'),
    ).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    await atBothWidths(page, 'g3-12-error');
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(table(page).locator('tbody tr')).toHaveCount(4);

    await page.unroute(gifts);
    await page.goto(transactions('00000000-0000-7000-8000-000000000009'));
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });
});
