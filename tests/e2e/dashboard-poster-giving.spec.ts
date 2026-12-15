import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Giving home behind the dashboard_poster switch (the Giving board's G1, approved 15 Dec
// 2026, on the ink scene): /dashboard/giving picks it on the server while the switch is on, and
// today's page otherwise. Every read, role check and write is today's (useGivingPage,
// useGivingOverview, today's Paid out read and today's setup sections). Behaviour only: how it looks
// is checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Photos for the PR only when GIVING_POSTER_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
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

/** At each width: no sideways scroll, and a photo. */
async function atBothWidths(page: Page, name: string) {
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await photo(page, name);
  }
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
 * A signed-in person with a role at a fresh organisation and three confirmed gifts this month
 * (Tithe ₦5,000 and ₦15,000 at North, Offering ₦10,000 at Central by card, from a QR) and a failed
 * one. Made-up names only.
 */
async function personWithGifts(
  page: Page,
  testInfo: TestInfo,
  {
    role = 'owner',
    plan = 'pro',
    gifts = true,
  }: { role?: Role; plan?: 'free' | 'pro'; gifts?: boolean } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    plan,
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
  if (gifts) {
    const base = {
      organisationId: seeded.organisationId,
      status: 'successful' as const,
    };
    await seedGift({
      ...base,
      categoryId: seeded.categories.tithe!,
      branchId: north,
      amountMinor: 500_000,
      giverName: null,
      createdAt: minutesAgo(4),
    });
    await seedGift({
      ...base,
      categoryId: seeded.categories.offering!,
      branchId: central,
      amountMinor: 1_000_000,
      method: 'card',
      source: 'qr',
      createdAt: minutesAgo(3),
    });
    await seedGift({
      ...base,
      categoryId: seeded.categories.tithe!,
      branchId: north,
      amountMinor: 1_500_000,
      giverName: null,
      createdAt: minutesAgo(2),
    });
    await seedGift({
      organisationId: seeded.organisationId,
      categoryId: seeded.categories.welfare!,
      branchId: north,
      status: 'failed',
      amountMinor: 700_000,
      giverName: null,
      createdAt: minutesAgo(1),
    });
  }
  return { who, userId, ...seeded };
}

test("@alone with the switch off, Giving is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await personWithGifts(page, testInfo);
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
  ).toBeVisible();
  const overview = page.getByRole('region', { name: 'Giving', exact: true });
  await expect(
    overview.getByTestId('giving-cards').getByRole('listitem').nth(0),
  ).toHaveText(/Total given\s*₦30,000/);
  await expect(page.locator('.dpg')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Giving again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner on Pro: the ink poster, the total, stamps, quick actions, the overview and Set up', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo);
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    const root = page.locator('.dpg');
    await expect(root).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Grace Assembly: Total given',
      }),
    ).toBeVisible();
    await expect(page.getByTestId('giving-status')).toHaveText(
      'Verified · Owner · Giving Pro',
    );
    await expect(
      page.getByRole('link', { name: 'View giving page' }),
    ).toHaveAttribute('target', '_blank');
    // Confirmed gifts only: the failed Welfare gift counts nowhere.
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
    await expect(page.getByTestId('giving-say')).toHaveText(
      '3 gifts in this period. Totals count confirmed gifts only.',
    );
    const stamps = page.getByTestId('giving-cards');
    await expect(stamps).toContainText('Number of gifts3');
    await expect(stamps).toContainText('Average gift₦10,000');
    // Paid out is read apart: nothing was paid to a bank, so ₦0.
    await expect(page.getByTestId('giving-paid-out')).toContainText(
      'Paid out₦0',
    );
    await expect(
      page.getByRole('link', { name: 'Transactions' }),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/transactions?org=${organisationId}`,
    );
    const quick = page.getByRole('navigation', { name: 'Quick actions' });
    await expect(quick.getByRole('link')).toHaveText([
      'Audit log',
      'Reports',
      'Categories',
      'My QR codes',
      'Branches',
    ]);
    // The overview: the trend, the ring, how people gave (Pro: card and bank transfer), branches.
    await expect(page.getByTestId('giving-trend')).toBeVisible();
    await expect(
      page.getByRole('figure', { name: 'Share of giving by category' }),
    ).toContainText('Tithe₦20,000 · 2 gifts · 67%');
    await expect(page.getByText('Card', { exact: true })).toBeVisible();
    await expect(page.getByTestId('giving-branches')).toContainText(
      'North branch₦20,000 · 2 gifts',
    );
    const recent = page.getByTestId('giving-recent').getByRole('link');
    await expect(recent).toHaveCount(3);
    await expect(recent.nth(0)).toContainText('Tithe');
    await expect(recent.nth(0)).toContainText('₦15,000');
    await expect(recent.nth(0)).toHaveAttribute(
      'href',
      new RegExp(`^/dashboard/giving/gifts/[^?]+\\?org=${organisationId}$`),
    );
    // Set up: the calm base scene, a row per section, each closed until opened.
    const setup = page.getByTestId('giving-setup');
    await expect(setup).toHaveCSS('background-color', 'rgb(244, 242, 238)');
    const rows = setup.getByRole('button');
    await expect(rows).toHaveText([
      'Verification',
      'Plan',
      'Your organisation’s bank',
      'Profile',
      'Categories',
      'Branches',
      'Admins',
      'Codes',
      'Look',
      'How gifts reach you',
      'Giving page settings',
    ]);
    await expect(page.getByTestId('giving-settlement-link')).toHaveAttribute(
      'href',
      `/dashboard/giving/settlement?org=${organisationId}`,
    );
    const categories = setup.getByRole('button', { name: 'Categories' });
    await expect(categories).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#categories-panel')).toBeHidden();
    await categories.click();
    await expect(categories).toHaveAttribute('aria-expanded', 'true');
    // Today's Categories section, unchanged, opens in place.
    await expect(
      page.locator('#categories-panel').getByText('Tithe').first(),
    ).toBeVisible();
    await categories.click();
    await expect(page.locator('#categories-panel')).toBeHidden();
    // A quick action opens its section too.
    await quick.getByRole('link', { name: 'My QR codes' }).click();
    await expect(setup.getByRole('button', { name: 'Codes' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.locator('#codes-panel')).toBeVisible();
    await expectAccessible(page);
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
    await atBothWidths(page, 'g1-1-owner-pro');
  });

  test('@alone an address naming a section opens it (a notice’s #verification)', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      gifts: false,
    });
    await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
    const verification = page
      .getByTestId('giving-setup')
      .getByRole('button', { name: 'Verification' });
    await expect(verification).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#verification-panel')).toBeVisible();
  });

  test('@alone runs more than one organisation: the picker switches between them', async ({
    page,
  }, testInfo) => {
    const { organisationId, userId } = await personWithGifts(page, testInfo);
    await seedOrganisation({ owner: userId, name: 'Hope Chapel' });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    const picker = page.getByLabel('Organisation', { exact: true });
    await expect(picker).toBeVisible();
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
    await atBothWidths(page, 'g1-2-picker');
    const before = await picker.elementHandle();
    await picker.selectOption({ label: 'Hope Chapel' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Hope Chapel: Total given' }),
    ).toBeVisible();
    await expect(page.getByTestId('giving-total')).toHaveText('₦0');
    // The picker kept its place while the other organisation loaded (it was never drawn again).
    expect(await before?.evaluate((el) => el.isConnected)).toBe(true);
  });

  test('@alone no gifts in this period: ₦0, the plain sentence, no charts', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      gifts: false,
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-total')).toHaveText('₦0');
    await expect(page.getByTestId('giving-say')).toHaveText(
      'No confirmed gifts in this period yet.',
    );
    await expect(page.getByText('Confirmed gifts show here.')).toBeVisible();
    await expect(page.getByTestId('giving-trend')).toHaveCount(0);
    await expect(page.locator('.dpg .dp-tape')).toHaveCount(0);
    await atBothWidths(page, 'g1-3-no-gifts');
  });

  test('@alone Giving Free: a custom period over 92 days is refused, card figures are Pro', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      plan: 'free',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-status')).toHaveText(
      'Verified · Owner · Giving Free',
    );
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
    await expect(
      page.getByText('Card and bank transfer figures are part of Giving Pro.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Custom' }).click();
    await expect(page.getByRole('button', { name: 'Custom' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const from = new Date(Date.now() - 120 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await page.getByLabel('From').fill(from);
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Periods longer than 92 days' }),
    ).toHaveText(
      'Periods longer than 92 days are part of Giving Pro. Choose a shorter one.',
    );
    // As today's page: the refused period shows its error alone, never the last period's figures.
    await expect(page.getByTestId('giving-total')).toHaveCount(0);
    await expect(page.getByTestId('giving-cards')).toHaveCount(0);
    await expect(page.getByTestId('giving-recent')).toHaveCount(0);
    await atBothWidths(page, 'g1-4-free-92-days');
  });

  test('@alone branch admin: their branch’s Settlement, Categories and Codes, no Paid out', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      role: 'branch_admin',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-status')).toContainText(
      'Branch admin',
    );
    // North branch's two Tithe gifts only.
    await expect(page.getByTestId('giving-total')).toHaveText('₦20,000');
    await expect(page.getByTestId('giving-paid-out')).toHaveCount(0);
    await expect(
      page.getByRole('navigation', { name: 'Quick actions' }).getByRole('link'),
    ).toHaveText(['Reports', 'Categories', 'My QR codes']);
    const setup = page.getByTestId('giving-setup');
    await expect(setup.getByRole('button')).toHaveText(['Categories', 'Codes']);
    await expect(page.getByTestId('giving-settlement-link')).toBeVisible();
    await expectAccessible(page);
    await atBothWidths(page, 'g1-5-branch-admin');
  });

  test('@alone viewer: read only, told setup is the owner’s and admins’', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      role: 'viewer',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
    await expect(
      page.getByText(
        'Setup is for the organisation’s owner and admins. Your role sees its gifts and reports.',
      ),
    ).toBeVisible();
    await expect(page.getByTestId('giving-paid-out')).toHaveCount(0);
    const quick = page.getByRole('navigation', { name: 'Quick actions' });
    await expect(quick.getByRole('link', { name: 'Categories' })).toHaveCount(
      0,
    );
    await expect(page.getByTestId('giving-settlement-link')).toHaveCount(0);
    await atBothWidths(page, 'g1-6-viewer');
  });

  test('@alone loading, then a failed read with Try again', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo);
    // Held: the overview answers only when the test lets it.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    await page.route('**/overview?**', async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByTestId('giving-total')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(
      page.locator('.dpg-loading').getByText('Loading your giving'),
    ).toBeAttached();
    await atBothWidths(page, 'g1-7-loading');
    release();
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');

    fail = true;
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    await expect(page.getByText('Your giving didn’t load.')).toBeVisible();
    await expect(page.getByTestId('giving-total')).toHaveCount(0);
    await atBothWidths(page, 'g1-8-error');
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('giving-total')).toHaveText('₦30,000');
  });

  test('@alone Giving is in the desktop tabs and in More for people who run an organisation', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personWithGifts(page, testInfo, {
      gifts: false,
    });
    await page.setViewportSize(DESKTOP);
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    const tab = page
      .locator('.dps-tabs')
      .getByRole('link', { name: 'Giving', exact: true });
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await page.setViewportSize(PHONE);
    await page
      .locator('.dps-tabbar')
      .getByRole('button', { name: 'More' })
      .click();
    await expect(
      page.getByRole('dialog').getByRole('link', { name: 'Giving' }),
    ).toBeVisible();
  });
});
