import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Gift detail behind the dashboard_poster switch (the Giving board's G4, approved 15 Dec
// 2026, on the base scene in light and dark): /dashboard/giving/gifts/<id> picks it on the server
// while the switch is on, and today's page otherwise. Every read, role rule, number and link is
// today's (useGivingOrganisation, useGivingGift). Behaviour only: how it looks is checked by eye on
// the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// Where a state needs data the test stack can't make by itself (a gift already paid out to the
// organisation's account or bank, a contact the giver shared), the test answers the gift read with
// the API's own answer plus those fields: the page still reads it the way it reads any gift.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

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

/** No sideways scroll at either width. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpgd, when TIPME_UI_CHECKS=enforce. The frame around it is shared by every poster page and
 * checked with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpgd')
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
      await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      // No focus ring left over from a click.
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

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

type Role = 'owner' | 'viewer';

/** A signed-in person with a role at a fresh Giving Pro organisation with branches. */
async function personAtOrganisation(
  page: Page,
  testInfo: TestInfo,
  role: Role = 'owner',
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
    ],
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, NULL)`,
      [seeded.organisationId, userId, role],
    );
  const [north] = Object.values(seeded.branches);
  /** A ₦10,000 Tithe at North, by card from a QR code (the board's gift), in a given state. */
  const gift = (
    status: 'pending' | 'successful' | 'failed' | 'refunded',
    extra: Partial<Parameters<typeof seedGift>[0]> = {},
  ) =>
    seedGift({
      organisationId: seeded.organisationId,
      categoryId: seeded.categories.tithe!,
      branchId: north,
      status,
      amountMinor: 1_000_000,
      method: 'card',
      source: 'qr',
      // Given yesterday, so a payout an hour ago comes after it on the timeline.
      createdAt: new Date(Date.now() - 26 * 60 * 60_000),
      ...extra,
    });
  return { who, ...seeded, gift };
}

const giftPage = (organisationId: string, giftId: string) =>
  `/dashboard/giving/gifts/${giftId}?org=${organisationId}`;

/** The gift's own read from the API (not its receipt's, nor the page's own address). */
const giftRead = (giftId: string) =>
  new RegExp(`/v1/.+/gifts/${giftId}(\\?.*)?$`);

/**
 * Answers the gift read with the API's own answer, plus what this state needs (a payout the test
 * stack can't make, a contact the giver shared).
 */
async function withGiftFields(
  page: Page,
  giftId: string,
  patch: (gift: Record<string, unknown>) => Record<string, unknown>,
) {
  await page.route(giftRead(giftId), async (route: Route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: Record<string, unknown> };
    await route.fulfill({
      response,
      json: { ...body, data: patch(body.data) },
    });
  });
}

const paidOut =
  (to: 'account' | 'bank') => (gift: Record<string, unknown>) => ({
    ...gift,
    contact: 'giver@example.com',
    settlement: {
      ...(gift.settlement as Record<string, unknown>),
      paidOutAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      paidOutTo: to,
    },
  });

const scene = (page: Page) => page.locator('.dpgd');
const slip = (page: Page) => page.locator('.dpgd-paper');
const timeline = (page: Page) =>
  scene(page).getByRole('region', { name: 'Timeline' });
const steps = (page: Page) => timeline(page).getByRole('listitem');
/** A row of the slip, by its label: its value. */
const row = (page: Page, label: string) =>
  slip(page)
    .locator('.dpgd-row')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

test("@alone with the switch off, a gift is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId, gift } = await personAtOrganisation(page, testInfo);
  const { giftId } = await gift('successful');
  await page.goto(giftPage(organisationId, giftId));
  const card = page.locator('.giving-gift__card');
  await expect(
    card.getByRole('heading', { level: 1, name: /₦10,000/ }),
  ).toBeVisible();
  await expect(card.getByRole('region', { name: 'Timeline' })).toBeVisible();
  await expect(
    page
      .locator('.giving-money')
      .getByRole('link', { name: 'Back to transactions' }),
  ).toBeVisible();
  await expect(page.locator('.dpgd')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's gift page again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner, paid out: You collect, then direct to the bank, on paper with its timeline, light and dark', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(page, testInfo);
    const collect = await gift('successful', { route: 'collect' });
    await withGiftFields(page, collect.giftId, paidOut('account'));
    await page.goto(giftPage(organisationId, collect.giftId));

    // The calm base scene: the frame's own, no poster colour, built for dark.
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(page.locator('main.dps')).not.toHaveAttribute(
      'data-scene',
      /.+/,
    );
    await expect(
      scene(page).getByRole('link', { name: 'Back to transactions' }).first(),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/transactions?org=${organisationId}`,
    );
    await expect(scene(page).getByText('Grace Assembly')).toBeVisible();
    await expect(scene(page).locator('.dp-chip')).toHaveText('Gift');
    // The amount and its category are the page's heading, as today's.
    await expect(
      scene(page).getByRole('heading', { level: 1 }),
    ).toHaveAccessibleName(/^₦10,000\s*·\s*Tithe$/);
    await expect(page.getByTestId('giving-gift-amount')).toContainText(
      '10,000',
    );

    await expect(row(page, 'Status')).toHaveText('Successful');
    await expect(row(page, 'Status').locator('.dpgd-tag')).toHaveCount(0);
    await expect(row(page, 'Category')).toHaveText('Tithe');
    await expect(row(page, 'Branch')).toHaveText('North branch');
    await expect(row(page, 'Reference')).toHaveText(collect.reference);
    await expect(row(page, 'Given by')).toHaveText('Example Giver');
    await expect(row(page, 'Paid by')).toHaveText('Card');
    await expect(row(page, 'Came from')).toHaveText('QR code');
    await expect(row(page, 'Note from the giver')).toHaveText(
      '“Example private note”',
    );
    await expect(row(page, 'Contact the giver shared')).toHaveText(
      'giver@example.com',
    );
    // The fee and the organisation's part: 3% of ₦10,000, both the API's.
    await expect(page.getByTestId('giving-gift-fee')).toHaveText(
      'Fee ₦300 · To your organisation ₦9,700',
    );

    await expect(steps(page)).toHaveCount(3);
    await expect(steps(page).nth(0)).toContainText('Payment received');
    await expect(steps(page).nth(1)).toContainText('Verified');
    const out = timeline(page).getByTestId('giving-gift-paid-out');
    await expect(out).toContainText('Paid out');
    await expect(out).toContainText('Sent to your organisation’s account ·');
    for (const index of [0, 1, 2])
      await expect(steps(page).nth(index)).toHaveAttribute('data-lamp', 'done');
    // No refund action: "Refunded" is a status only (slice 4).
    await expect(scene(page).getByRole('button')).toHaveCount(0);
    const receipt = scene(page).getByRole('link', {
      name: 'Download receipt',
    });
    await expect(receipt).toHaveAttribute(
      'href',
      `/dashboard/giving/gifts/${collect.giftId}/receipt?org=${organisationId}`,
    );
    await atBothWidths(page, 'g4-1-collect');

    // The dark theme: this page is built for it (the frame's button is there); the paper stays cream.
    await setTheme(page, 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await expect(slip(page)).toHaveCSS(
      'background-color',
      'rgb(255, 253, 249)',
    );
    await setTheme(page, 'light');

    // Keyboard: the receipt is reached with Tab, and opens the poster receipt (G7) on its paper.
    await page.setViewportSize(DESKTOP);
    await page.locator('body').focus();
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      if (await receipt.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(receipt).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      new RegExp(`/dashboard/giving/gifts/${collect.giftId}/receipt\\?org=`),
    );
    await expect(
      page.locator('.dpgk .gkp').getByRole('heading', { level: 1 }),
    ).toBeVisible();
    await expect(page.locator('.gift-receipt__card')).toHaveCount(0);

    // Direct: paid to the organisation's bank.
    const direct = await gift('successful');
    await withGiftFields(page, direct.giftId, paidOut('bank'));
    await page.goto(giftPage(organisationId, direct.giftId));
    await expect(
      timeline(page).getByTestId('giving-gift-paid-out'),
    ).toContainText('Paid to your bank ·');
    await atBothWidths(page, 'g4-2-direct');
  });

  test('@alone owner: not paid out yet, pending, failed, refunded and no contact shared, as today reads them', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(page, testInfo);

    // Successful, not paid out yet: Paid out is the step still to come, lit.
    const waiting = await gift('successful', { route: 'collect' });
    await page.goto(giftPage(organisationId, waiting.giftId));
    const out = timeline(page).getByTestId('giving-gift-paid-out');
    await expect(out).toContainText('Not paid out yet.');
    await expect(out).toHaveAttribute('data-lamp', 'now');
    await expect(steps(page).nth(1)).toHaveAttribute('data-lamp', 'done');
    await expect(page.getByTestId('giving-gift-fee')).toBeVisible();
    await atBothWidths(page, 'g4-3-not-paid-out');

    // Pending: an amber tag with its dot, both steps still to come, no fee line yet.
    // Started a minute ago: an old pending gift is closed by the worker's reconcile.
    const pending = await gift('pending', { createdAt: new Date() });
    await page.goto(giftPage(organisationId, pending.giftId));
    await expect(row(page, 'Status').locator('.dpgd-tag-warn')).toHaveText(
      'Pending',
    );
    await expect(steps(page)).toHaveCount(2);
    await expect(steps(page).nth(0)).toContainText('Not received yet.');
    await expect(steps(page).nth(0)).toHaveAttribute('data-lamp', 'now');
    await expect(steps(page).nth(1)).toContainText(
      'Not confirmed by our payment partner yet.',
    );
    await expect(steps(page).nth(1)).toHaveAttribute('data-lamp', 'todo');
    await expect(page.getByTestId('giving-gift-fee')).toHaveCount(0);
    await atBothWidths(page, 'g4-4-pending');

    // Failed: a red tag, one step saying so, never "received".
    const failed = await gift('failed');
    await page.goto(giftPage(organisationId, failed.giftId));
    await expect(row(page, 'Status').locator('.dpgd-tag-bad')).toHaveText(
      'Failed',
    );
    await expect(steps(page)).toHaveCount(1);
    await expect(steps(page).nth(0)).toContainText('Gift not completed');
    await expect(steps(page).nth(0)).toContainText('It didn’t go through.');
    await expect(steps(page).nth(0)).toHaveAttribute('data-lamp', 'todo');
    await expect(page.getByTestId('giving-gift-fee')).toHaveCount(0);
    await atBothWidths(page, 'g4-5-failed');

    // Refunded: an amber tag, the fee line, and no refund button (a status only).
    const refunded = await gift('refunded', { route: 'collect' });
    await page.goto(giftPage(organisationId, refunded.giftId));
    await expect(row(page, 'Status').locator('.dpgd-tag-warn')).toHaveText(
      'Refunded',
    );
    await expect(page.getByTestId('giving-gift-fee')).toBeVisible();
    await expect(steps(page)).toHaveCount(2);
    await expect(scene(page).getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'g4-6-refunded');

    // A guest who shared no contact: the owner sees that said (they may export).
    const guest = await gift('successful', { giverName: null });
    await page.goto(giftPage(organisationId, guest.giftId));
    await expect(row(page, 'Given by')).toHaveText('Guest');
    await expect(row(page, 'Contact the giver shared')).toHaveText(
      'The giver didn’t share a contact.',
    );
    await atBothWidths(page, 'g4-7-no-contact');
  });

  test('@alone viewer: the contact row is left out, as today', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(
      page,
      testInfo,
      'viewer',
    );
    const { giftId } = await gift('successful', { giverName: null });
    await page.goto(giftPage(organisationId, giftId));
    await expect(row(page, 'Given by')).toHaveText('Guest');
    await expect(slip(page).getByText('Contact the giver shared')).toHaveCount(
      0,
    );
    await expect(
      slip(page).getByText('The giver didn’t share a contact.'),
    ).toHaveCount(0);
    await expect(
      scene(page).getByRole('link', { name: 'Download receipt' }),
    ).toBeVisible();
    await atBothWidths(page, 'g4-8-viewer');
  });

  test('@alone not found, loading and a failed read that tries again', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(page, testInfo);

    // No such gift (a 404): Lost, today's words, and the way back to the transactions.
    await page.goto(giftPage(organisationId, randomUUID()));
    const lost = scene(page).getByRole('region', {
      name: 'We couldn’t find that gift.',
    });
    await expect(
      lost.getByRole('heading', {
        level: 1,
        name: 'We couldn’t find that gift.',
      }),
    ).toBeVisible();
    await expect(lost.getByText('Lost.')).toBeVisible();
    await expect(
      lost.getByRole('link', { name: 'Back to transactions' }),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/transactions?org=${organisationId}`,
    );
    await atBothWidths(page, 'g4-9-not-found');

    // Loading: held until the test lets it through.
    const { giftId } = await gift('successful');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    await page.route(giftRead(giftId), async (route) => {
      if (fail) return route.fulfill({ status: 500, json: {} });
      await held;
      return route.continue();
    });
    await page.goto(giftPage(organisationId, giftId));
    await expect(
      scene(page).getByRole('status').filter({ hasText: 'Loading the gift' }),
    ).toBeVisible();
    await expect(scene(page)).toHaveAttribute('aria-busy', 'true');
    await atBothWidths(page, 'g4-10-loading');
    release();
    await expect(
      scene(page).getByRole('heading', { level: 1 }),
    ).toHaveAccessibleName(/^₦10,000/);

    // A read that fails (not a 404): today's words and Try again, which reads again in place.
    fail = true;
    await page.reload();
    await expect(scene(page).getByText('This gift didn’t load.')).toBeVisible();
    await atBothWidths(page, 'g4-11-error');
    fail = false;
    await scene(page).getByRole('button', { name: 'Try again' }).click();
    await expect(
      scene(page).getByRole('heading', { level: 1 }),
    ).toHaveAccessibleName(/^₦10,000/);
  });
});
