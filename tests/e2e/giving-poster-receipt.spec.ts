import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import {
  allowClipboard,
  readClipboard,
  signUpRecipient,
  UI_CHECKS,
  violationLines,
  withAxe,
} from './helpers';
import { accountOf } from './business-fixtures';
import { giftTokenFor, seedGift, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Gift receipt behind the dashboard_poster switch (the Giving board's G7, approved 15 Dec
// 2026, on the base scene in light and dark), on both of its pages: the organisation's printable copy
// at /dashboard/giving/gifts/<id>/receipt and the giver's own at /gift/<id>. Each page picks it on
// the server while the switch is on, and today's page otherwise. Every read, word, privacy rule and
// action is today's (useGivingGiftReceipt, useGiftReceipt). Behaviour only: how it looks is checked
// by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard and the giving pages for every visitor on the lane, so
// nothing may run beside these tests. The file runs in order in one worker: the switch-off test
// first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/** No sideways scroll at either width. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** The dashboard frame's theme, as its button sets it (the saved choice), without reloading. */
async function setFrameTheme(page: Page, theme: Theme) {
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

/** The giver's page follows the device: light or dark as the browser says. */
async function setDeviceTheme(page: Page, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme });
  await expect(page.locator('main.gvp')).toHaveCSS(
    'background-color',
    theme === 'dark' ? 'rgb(11, 11, 11)' : 'rgb(244, 242, 238)',
  );
}

/** No axe violations (WCAG 2.2 AA, contrast included) in the given region, under UI checks. */
async function accessible(page: Page, include: string) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include(include)
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations in the page's own content (UI checks only), and a photo when GIVING_POSTER_SCREENS
 * names a folder (never a baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(
  page: Page,
  name: string,
  where: 'dashboard' | 'giver',
) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    if (where === 'dashboard') await setFrameTheme(page, theme);
    else await setDeviceTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      await accessible(page, where === 'dashboard' ? '.dpgk' : 'main.gvp');
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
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
  if (where === 'dashboard') await setFrameTheme(page, 'light');
  else await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(PHONE);
}

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/** A Giving Pro organisation with a North branch, and a way to give it gifts in any state. */
async function organisation(owner?: string) {
  const seeded = await seedOrganisation({
    owner,
    plan: 'pro',
    name: 'Grace Assembly',
    branchesOn: true,
    branches: [
      { slug: `north-${randomUUID().slice(0, 6)}`, name: 'North branch' },
    ],
  });
  const [north] = Object.values(seeded.branches);
  /** A ₦10,000 Tithe at North (the board's receipt), in a given state. */
  const gift = (status: 'pending' | 'successful' | 'failed' | 'refunded') =>
    seedGift({
      organisationId: seeded.organisationId,
      categoryId: seeded.categories.tithe!,
      branchId: north,
      status,
      amountMinor: 1_000_000,
      method: 'card',
      source: 'qr',
      // Started a minute ago: an old pending gift is closed by the worker's reconcile.
      createdAt: new Date(Date.now() - 60_000),
    });
  return { ...seeded, gift };
}

/** A signed-in person with a role at a fresh organisation. */
async function personAtOrganisation(
  page: Page,
  testInfo: TestInfo,
  role: 'owner' | 'viewer' = 'owner',
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await organisation(role === 'owner' ? userId : undefined);
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, NULL)`,
      [seeded.organisationId, userId, role],
    );
  return { who, ...seeded };
}

const receiptPage = (organisationId: string, giftId: string) =>
  `/dashboard/giving/gifts/${giftId}/receipt?org=${organisationId}`;

/** The dashboard's receipt read (not the giver's, nor the gift's). */
const dashboardRead = (giftId: string) =>
  new RegExp(`/v1/me/giving/.+/gifts/${giftId}/receipt(\\?.*)?$`);
/** The giver's receipt read. */
const giverRead = (giftId: string) =>
  new RegExp(`/v1/gifts/${giftId}/receipt(\\?.*)?$`);

const paper = (page: Page) => page.locator('.gkp');
const details = (page: Page) =>
  paper(page).getByRole('region', { name: 'Your receipt' });
/** A row of the receipt, by its label: its value. */
const row = (page: Page, label: string) =>
  details(page)
    .locator('dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
const live = (page: Page) => paper(page).locator('[data-status-live]');

/** The giver's details never reach a receipt: name, note, sealed email or its hint. */
async function nothingOfTheGiver(page: Page, root: string) {
  const main = page.locator(root);
  for (const hidden of [
    'Example Giver',
    'Example private note',
    'example-sealed',
    'example.com',
  ])
    await expect(main).not.toContainText(hidden);
}

/** The payment partner is never named on a receipt. */
async function noPartnerName(page: Page) {
  const text = (await page.locator('body').innerText()).toLowerCase();
  for (const name of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(text).not.toContain(name);
}

/**
 * Waits until /gift draws the poster (or today's page): the web keeps the switch for 15 seconds per
 * instance (getGivePosterOn), so a change shows within that, never at once.
 */
async function giverPosterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto(`/gift/${randomUUID()}`);
        return page.locator('main.gvp').count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
}

/** Counts window.print() calls instead of opening the print dialog. */
async function stubPrint(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed += 1;
    };
  });
}
const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed: number }).printed);

test("@alone with the switch off, both receipts are today's pages", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId, gift } = await personAtOrganisation(page, testInfo);
  const { giftId, link } = await gift('successful');

  await page.goto(receiptPage(organisationId, giftId));
  const card = page.locator('.gift-receipt__card');
  await expect(
    card.getByRole('heading', {
      level: 1,
      name: 'Thank you for giving to Grace Assembly',
    }),
  ).toBeVisible();
  await expect(
    page
      .locator('.giving-money')
      .getByRole('link', { name: 'Back to the gift' }),
  ).toBeVisible();
  await expect(
    card.getByRole('button', { name: 'Print or save as PDF' }),
  ).toBeVisible();
  await expect(page.locator('.dpgk')).toHaveCount(0);
  await expect(page.locator('.gkp')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);

  await giverPosterShows(page, false);
  await page.goto(link);
  await expect(
    page.locator('main.gift-receipt').getByRole('heading', {
      level: 1,
      name: 'Thank you for giving to Grace Assembly',
    }),
  ).toBeVisible();
  await expect(page.locator('header.site-header')).toBeVisible();
  await expect(page.locator('main.gvp')).toHaveCount(0);
  await expect(page.locator('.gkp')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's pages again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone organisation: the printable receipt on paper, light and dark, printed alone', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(page, testInfo);
    const { giftId, reference } = await gift('successful');
    await page.goto(receiptPage(organisationId, giftId));

    // The calm base scene, built for dark (the frame's theme button is there).
    const frame = page.locator('main.dps');
    await expect(frame).toBeVisible();
    await expect(frame).not.toHaveAttribute('data-scene', /.+/);
    const scene = page.locator('.dpgk');
    await expect(
      scene.getByRole('link', { name: 'Back to the gift' }),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/gifts/${giftId}?org=${organisationId}`,
    );
    await expect(scene.locator('.dpgk-org')).toHaveText('Grace Assembly');
    await expect(scene.locator('.dp-chip')).toHaveText('Gift receipt');

    // The paper: today's words for a confirmed gift, the tick and the printed stamp (drawn only).
    await expect(live(page)).toHaveAttribute('role', 'status');
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );
    await expect(live(page)).toContainText('Confirmed by our payment partner.');
    await expect(paper(page).locator('.gkp-tick')).toBeVisible();
    await expect(paper(page).locator('.gkp-stamp')).toHaveText('CONFIRMED');
    await expect(paper(page).locator('.gkp-stamp')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    await expect(page.getByTestId('gift-receipt-amount')).toContainText(
      '10,000',
    );
    await expect(row(page, 'Organisation')).toHaveText('Grace Assembly');
    await expect(row(page, 'Branch')).toHaveText('North branch');
    await expect(row(page, 'Category')).toHaveText('Tithe');
    await expect(row(page, 'Amount')).toHaveText('₦10,000');
    await expect(row(page, 'Reference')).toHaveText(reference);
    await expect(row(page, 'Status')).toHaveText('Confirmed');
    await expect(paper(page).locator('.gkp-via')).toHaveText(
      'Paid via TipMe for Grace Assembly',
    );
    // The organisation's copy has none of the giver's actions, and nothing of the giver.
    await expect(
      paper(page).getByRole('button', { name: 'Copy receipt link' }),
    ).toHaveCount(0);
    await nothingOfTheGiver(page, '.dpgk');
    await noPartnerName(page);
    await atBothWidths(page, 'g7-1-organisation', 'dashboard');

    // Dark: the frame turns, the paper stays cream with ink.
    await setFrameTheme(page, 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible();
    await expect(paper(page)).toHaveCSS(
      'background-color',
      'rgb(251, 250, 246)',
    );
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveCSS(
      'color',
      'rgb(11, 11, 11)',
    );
    await setFrameTheme(page, 'light');

    // Print or save as PDF: reached with the keyboard, it prints (as today's, window.print()).
    await stubPrint(page);
    await page.setViewportSize(DESKTOP);
    const print = scene.getByRole('button', { name: 'Print or save as PDF' });
    expect((await print.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await page.locator('body').focus();
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab');
      if (await print.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(print).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => printed(page)).toBe(1);

    // On paper: the receipt alone, flat, without the frame, the head or the button.
    await page.emulateMedia({ media: 'print' });
    await expect(paper(page)).toBeVisible();
    await expect(details(page)).toBeVisible();
    await expect(paper(page).locator('.gkp-stamp')).toBeVisible();
    for (const away of [
      '.dps-wrap',
      '.dps-tabbar',
      '.dps-foot',
      '.dpgk-hd',
      '.dpgk-acts',
    ])
      await expect(page.locator(away)).toBeHidden();
    await expect(paper(page)).toHaveCSS('box-shadow', 'none');
    await page.emulateMedia({ media: 'screen' });
  });

  test('@alone organisation: pending, failed and refunded receipts say so; a viewer reads it too', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(
      page,
      testInfo,
      'viewer',
    );

    // Pending: "Checking" (drawn), today's words, no stamp, no "Paid via".
    const pending = await gift('pending');
    await page.goto(receiptPage(organisationId, pending.giftId));
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Checking your gift',
    );
    await expect(paper(page).locator('.gkp-tag')).toHaveText('Checking');
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    await expect(paper(page).locator('.gkp-via')).toHaveCount(0);
    await expect(row(page, 'Status')).toHaveText('Waiting for confirmation');
    await atBothWidths(page, 'g7-2-organisation-pending', 'dashboard');

    const failed = await gift('failed');
    await page.goto(receiptPage(organisationId, failed.giftId));
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'This gift didn’t go through',
    );
    await expect(row(page, 'Status')).toHaveText('Not completed');
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    // The giver's "Give again" is not on the organisation's copy.
    await expect(paper(page).getByRole('link')).toHaveCount(0);

    const refunded = await gift('refunded');
    await page.goto(receiptPage(organisationId, refunded.giftId));
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'This gift was refunded',
    );
    await expect(row(page, 'Status')).toHaveText('Refunded');
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    await expect(paper(page).locator('.gkp-tick')).toHaveCount(0);
    await nothingOfTheGiver(page, '.dpgk');
  });

  test('@alone organisation: not found, loading, and a failed read that tries again', async ({
    page,
  }, testInfo) => {
    const { organisationId, gift } = await personAtOrganisation(page, testInfo);

    await page.goto(receiptPage(organisationId, randomUUID()));
    const lost = page.locator('.dpgk').getByRole('region', {
      name: 'We couldn’t find that gift.',
    });
    await expect(lost.getByText('Lost.')).toBeVisible();
    await expect(
      lost.getByRole('link', { name: 'Back to transactions' }),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/transactions?org=${organisationId}`,
    );
    await atBothWidths(page, 'g7-3-organisation-not-found', 'dashboard');

    const { giftId } = await gift('successful');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    await page.route(dashboardRead(giftId), async (route) => {
      if (fail) return route.fulfill({ status: 500, json: {} });
      await held;
      return route.continue();
    });
    await page.goto(receiptPage(organisationId, giftId));
    await expect(
      page
        .locator('.dpgk')
        .getByRole('status')
        .filter({ hasText: 'Loading the gift' }),
    ).toBeVisible();
    await expect(page.locator('.dpgk')).toHaveAttribute('aria-busy', 'true');
    release();
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );

    fail = true;
    await page.reload();
    await expect(
      page.locator('.dpgk').getByText('This gift didn’t load.'),
    ).toBeVisible();
    await atBothWidths(page, 'g7-4-organisation-error', 'dashboard');
    fail = false;
    await page
      .locator('.dpgk')
      .getByRole('button', { name: 'Try again' })
      .click();
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );
  });

  test('@alone giver: confirmed, with the logo-only header, the copy link and nothing of the giver', async ({
    page,
  }) => {
    await giverPosterShows(page, true);
    const { gift } = await organisation();
    const { giftId, link, reference } = await gift('successful');
    await allowClipboard(page);
    await page.goto(link);

    // The poster's own header: the TipMe logo alone; the site's header and footer hidden.
    await expect(page.locator('header.site-header')).toBeHidden();
    await expect(page.locator('body > .site-footer')).toBeHidden();
    const header = page.locator('header.gvp-top');
    await expect(header.getByRole('link')).toHaveCount(1);
    await expect(header.getByRole('button')).toHaveCount(0);

    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );
    // The token leaves the address bar once the page has it (today's rule).
    await expect(page).toHaveURL(new RegExp(`/gift/${giftId}$`));
    await expect(paper(page).locator('.gkp-stamp')).toHaveText('CONFIRMED');
    await expect(row(page, 'Branch')).toHaveText('North branch');
    await expect(row(page, 'Reference')).toHaveText(reference);
    await expect(paper(page).locator('.gkp-via')).toHaveText(
      'Paid via TipMe for Grace Assembly',
    );
    await expect(paper(page).locator('.gkp-hint')).toHaveText(
      'Keep this link: it is the only way back to this receipt.',
    );
    await nothingOfTheGiver(page, 'main');
    await noPartnerName(page);
    await atBothWidths(page, 'g7-5-giver-confirmed', 'giver');

    // Dark (as the device is): the paper stays cream with ink.
    await setDeviceTheme(page, 'dark');
    await expect(paper(page)).toHaveCSS(
      'background-color',
      'rgb(251, 250, 246)',
    );
    await page.emulateMedia({ colorScheme: 'light' });

    // Copy receipt link: the full link with its token, as today's.
    const copy = paper(page).getByRole('button', { name: 'Copy receipt link' });
    expect((await copy.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await copy.click();
    await expect(
      paper(page).getByRole('button', { name: 'Receipt link copied' }),
    ).toBeVisible();
    expect(await readClipboard(page)).toBe(
      `${new URL(page.url()).origin}/gift/${giftId}#t=${giftTokenFor(giftId)}`,
    );

    // On paper: the receipt alone, without the header or the actions.
    await page.emulateMedia({ media: 'print' });
    await expect(details(page)).toBeVisible();
    await expect(page.locator('.gvp-topwrap')).toBeHidden();
    await expect(paper(page).locator('.gkp-btns')).toBeHidden();
    await expect(paper(page).locator('.gkp-hint')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
  });

  test('@alone giver: checking until the server reads it back, then confirmed in the same live region', async ({
    page,
  }) => {
    await giverPosterShows(page, true);
    const { gift } = await organisation();
    const pending = await gift('pending');
    await page.goto(pending.link);
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Checking your gift',
    );
    await expect(live(page)).toContainText(
      'We’re confirming your gift with our payment partner.',
    );
    await expect(paper(page).locator('.gkp-tag')).toHaveText('Checking');
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    await expect(page.getByText('Paid via TipMe')).toHaveCount(0);
    await atBothWidths(page, 'g7-6-giver-checking', 'giver');

    await sql(
      `UPDATE giving_gifts SET status = 'successful', verified_at = now() WHERE id = $1`,
      [pending.giftId],
    );
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
      { timeout: 20_000 },
    );
    await expect(paper(page).locator('.gkp-stamp')).toBeVisible();
  });

  test('@alone giver: failed offers another try; refunded says so', async ({
    page,
  }) => {
    await giverPosterShows(page, true);
    const { gift, slug } = await organisation();
    const failed = await gift('failed');
    await page.goto(failed.link);
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'This gift didn’t go through',
    );
    await expect(live(page)).toContainText(
      'If money left your account anyway, keep this receipt link and contact TipMe.',
    );
    const again = paper(page).getByRole('link', {
      name: 'Give to Grace Assembly again',
    });
    await expect(again).toHaveAttribute('href', `/give/${slug}`);
    expect((await again.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect(page.getByText('Paid via TipMe')).toHaveCount(0);
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    await atBothWidths(page, 'g7-7-giver-failed', 'giver');

    const refunded = await gift('refunded');
    await page.goto(refunded.link);
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'This gift was refunded',
    );
    await expect(row(page, 'Status')).toHaveText('Refunded');
    await expect(paper(page).locator('.gkp-stamp')).toHaveCount(0);
    await expect(paper(page).getByRole('link')).toHaveCount(0);
    await atBothWidths(page, 'g7-8-giver-refunded', 'giver');
  });

  test('@alone giver: connection lost over the receipt, and taking longer under it', async ({
    page,
  }) => {
    await giverPosterShows(page, true);
    const { gift } = await organisation();
    const pending = await gift('pending');

    // The first answer comes through; the next ones don't (the API is down): the slip over it.
    let answered = 0;
    await page.route(giverRead(pending.giftId), async (route) => {
      answered += 1;
      if (answered === 1) return route.continue();
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto(pending.link);
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Checking your gift',
    );
    const lost = page.locator('.gvr-slip--error');
    await expect(lost).toContainText('Connection lost');
    // Announced like today's error slip.
    await expect(lost).toHaveAttribute('role', 'alert');
    await expect(lost).toContainText('We’ll check again in a moment.');
    // Above the paper, as the board draws it.
    const slipBox = await lost.boundingBox();
    const paperBox = await paper(page).boundingBox();
    expect(slipBox!.y).toBeLessThan(paperBox!.y);
    await atBothWidths(page, 'g7-9-giver-connection-lost', 'giver');
    await page.unroute(giverRead(pending.giftId));

    // Taking longer: the checks stop after 15 minutes (today's nextCheckDelay), then "Check again".
    await page.clock.install();
    await page.goto(pending.link);
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Checking your gift',
    );
    const slow = page.locator('.gvr-slip--waiting');
    await expect
      .poll(
        async () => {
          await page.clock.runFor(60_000);
          return slow.count();
        },
        { timeout: 60_000 },
      )
      .toBe(1);
    await expect(slow).toContainText(
      'This is taking longer than usual. Keep your receipt link and check back later.',
    );
    const slowBox = await slow.boundingBox();
    expect(slowBox!.y).toBeGreaterThan((await paper(page).boundingBox())!.y);
    await atBothWidths(page, 'g7-10-giver-taking-longer', 'giver');
    await slow.getByRole('button', { name: 'Check again' }).click();
    await expect(slow).toHaveCount(0);
  });

  test('@alone giver: can’t reach TipMe, link incomplete, not found, loading, and without scripts', async ({
    page,
    browser,
  }) => {
    await giverPosterShows(page, true);
    const { gift } = await organisation();
    const { giftId, link } = await gift('successful');

    // Loading: held until the test lets it through.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let down = false;
    await page.route(giverRead(giftId), async (route) => {
      if (down) return route.fulfill({ status: 503, json: {} });
      await held;
      return route.continue();
    });
    await page.goto(link);
    await expect(
      page.getByRole('status', { name: 'Loading your receipt' }),
    ).toBeVisible();
    await atBothWidths(page, 'g7-11-giver-loading', 'giver');
    release();
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );

    // Can't reach TipMe: the API never answers; "Check again" asks once more, in place.
    down = true;
    await page.reload();
    const main = page.locator('main.gvp');
    await expect(
      main.getByRole('heading', {
        level: 1,
        name: 'We can’t reach TipMe right now',
      }),
    ).toBeVisible();
    await expect(
      main.getByText('nothing changes', { exact: true }),
    ).toBeVisible();
    await atBothWidths(page, 'g7-12-giver-unreachable', 'giver');
    down = false;
    await main.getByRole('button', { name: 'Check again' }).click();
    await expect(live(page).getByRole('heading', { level: 1 })).toHaveText(
      'Thank you for giving to Grace Assembly',
    );

    // Link incomplete: a fresh tab (no session) with the bare address has no token.
    const origin = new URL(page.url()).origin;
    const other = await browser.newContext();
    const bare = await other.newPage();
    await bare.goto(`${origin}/gift/${giftId}`);
    await expect(
      bare.getByRole('heading', {
        level: 1,
        name: 'This receipt link is incomplete',
      }),
    ).toBeVisible();
    const onward = bare.getByRole('link', { name: 'Go to TipMe' });
    await expect(onward).toHaveAttribute('href', '/');
    expect((await onward.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
    await atBothWidths(bare, 'g7-13-giver-link-incomplete', 'giver');
    await other.close();

    // Not found: a wrong token. Lost., today's words, the way home. (From another page first: the
    // same address with a new fragment would only move within this one.)
    await page.goto('about:blank');
    await page.goto(`${origin}/gift/${giftId}#t=${'A'.repeat(43)}`);
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'We couldn’t find this gift',
      }),
    ).toBeVisible();
    await expect(page.locator('main.gvp').getByText('Lost.')).toBeVisible();
    await expect(
      page.locator('main.gvp').getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await atBothWidths(page, 'g7-14-giver-not-found', 'giver');

    // Without scripts: today's sentence (a noscript block, which text locators pass over).
    const plain = await browser.newContext({ javaScriptEnabled: false });
    const still = await plain.newPage();
    await still.goto(`${origin}${link}`);
    const noScript = still.locator('main.gvp p.gvr-noscript');
    await expect(noScript).toBeVisible();
    await expect(noScript).toHaveText(
      'Your receipt needs JavaScript to load. Please turn it on and reload this page.',
    );
    await plain.close();
  });
});
