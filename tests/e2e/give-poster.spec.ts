import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { giftsOf, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster public giving page behind the dashboard_poster switch (the Giving board's G2, approved
// 15 Dec 2026): /give/<org> picks it on the server while the switch is on, and today's page otherwise.
// Presentation only: the steps are today's give form (every amount rule, field check, gift start and
// refusal), so this checks they still work in the poster, end to end on the pretend provider (the
// e2e stack runs PAYMENT_PROVIDER=mock; no real payment, no partner API). How it looks is checked by
// eye on the PR's photos (GIVE_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes pages for every visitor on the lane, so nothing may run beside these
// tests. The file runs in order in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial', timeout: 150_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * At each width (and, for the photos, light and dark): no sideways scroll, and the photos when
 * GIVE_POSTER_SCREENS names a folder. Never a baseline, never in CI. Back to the desktop, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVE_POSTER_SCREENS;
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    if (!dir) continue;
    mkdirSync(dir, { recursive: true });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${dir}/${name}-${viewport.width}-${scheme}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await page.setViewportSize(DESKTOP);
}

const step = (page: Page, name: string) =>
  page.getByRole('main').getByRole('heading', { level: 2, name });

/** The poster's own header: the TipMe logo alone (board Q5); the site's header and footer hidden. */
async function expectPosterHeader(page: Page) {
  await expect(page.locator('header.site-header')).toBeHidden();
  await expect(page.locator('body > .site-footer')).toBeHidden();
  const header = page.locator('header.gvp-top');
  await expect(header).toBeVisible();
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(header.getByRole('button')).toHaveCount(0);
}

/**
 * Waits until /give draws the poster (or today's page): the web keeps the switch for 15 seconds per
 * instance (getGivePosterOn), so a change shows within that, never at once.
 */
async function givePosterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto('/give/no-such-organisation-here');
        return page.locator('main.gvp').count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
}

test("@alone with the switch off, /give is today's page", async ({ page }) => {
  await setPosterSwitch(false);
  await givePosterShows(page, false);
  await page.setViewportSize(DESKTOP);
  const org = await seedOrganisation({
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
  });
  await page.goto(`/give/${org.slug}`);
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
  ).toBeVisible();
  await expect(page.locator('main.giving-public')).toHaveCount(1);
  await expect(page.locator('.giving-public__sheet')).toBeVisible();
  await expect(page.locator('main.gvp')).toHaveCount(0);
  await expect(page.locator('header.gvp-top')).toHaveCount(0);
  await expect(page.locator('header.site-header')).toBeVisible();
  await expect(step(page, 'Which branch are you giving to?')).toBeVisible();

  // An unknown organisation: today's quiet screen, not the poster's "Lost.".
  await page.goto('/give/no-such-organisation-here');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'We can’t find that organisation.',
    }),
  ).toBeVisible();
  await expect(page.locator('main.quiet-page')).toHaveCount(1);
  await expect(page.getByText('Lost.', { exact: true })).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's page again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone branch → category → amount (too low, then ₦5,000) → details → check → the pretend checkout', async ({
    page,
  }) => {
    await givePosterShows(page, true);
    await page.setViewportSize(DESKTOP);
    const org = await seedOrganisation({
      plan: 'pro',
      branchesOn: true,
      branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
    });
    const response = await page.goto(`/give/${org.slug}?src=qr`);
    expect(response?.status()).toBe(200);
    const main = page.getByRole('main');
    await expect(page.locator('main.gvp')).toHaveAttribute(
      'data-give-poster',
      'steps',
    );
    await expect(page.locator('main.giving-public')).toHaveCount(0);
    await expectPosterHeader(page);
    await expect(
      main.getByRole('heading', { level: 1, name: 'Grace Assembly' }),
    ).toBeVisible();
    await expect(main.getByText('Verified', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/Grace Assembly/);
    await expect(
      main.getByRole('navigation', { name: 'Legal' }).getByRole('link'),
    ).toHaveText(['Privacy', 'Terms']);

    // 1. Branch: each branch is its own address, the QR visit kept.
    await expect(step(page, 'Which branch are you giving to?')).toBeVisible();
    const branches = main.getByRole('navigation', { name: 'Branches' });
    await expect(branches.getByRole('link')).toHaveAttribute(
      'href',
      `/give/${org.slug}/ikeja?src=qr`,
    );
    await expectAccessible(page);
    await atBothWidths(page, '01-branch');
    await branches.getByRole('link', { name: /Ikeja/ }).click();
    await page.waitForURL(`**/give/${org.slug}/ikeja?src=qr`);
    // The branch's page streams its title after a soft navigation: wait for it before axe reads it.
    await expect(page).toHaveTitle(/Grace Assembly/);

    // 2. Category, at the branch.
    const what = step(page, 'What would you like to give towards?');
    await expect(what).toBeFocused();
    await expect(main.getByText('Ikeja · Lagos')).toBeVisible();
    const grid = main.getByRole('list', { name: 'Categories' });
    await expect(grid.getByRole('button')).toHaveCount(6);
    await expectAccessible(page);
    await atBothWidths(page, '02-category');
    await grid.getByRole('button', { name: 'Tithe' }).click();

    // 3. Amount: today's rules. Too low is flagged and refused.
    await expect(step(page, 'How much would you like to give?')).toBeFocused();
    const other = main.getByLabel('Other amount (₦2,000 or more)');
    await other.fill('1,500');
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(main.getByRole('alert')).toHaveText(
      'The smallest gift is ₦2,000.',
    );
    await expect(other).toHaveAttribute('aria-invalid', 'true');
    await expect(main.getByText('below ₦2,000')).toBeVisible();
    await expectAccessible(page);
    await atBothWidths(page, '04-amount-too-low');
    await other.fill('5,000');
    await expect(main.getByRole('alert')).toHaveCount(0);
    await expectAccessible(page);
    await atBothWidths(page, '03-amount');
    await other.fill('');
    await main.getByText('₦5,000', { exact: true }).click();
    await expect(main.getByRole('radio', { name: '₦5,000' })).toBeChecked();
    await main.getByRole('button', { name: 'Continue' }).click();

    // 4. Details: sharing with no email is refused, never dropped.
    await expect(step(page, 'Anything to add?')).toBeFocused();
    await main
      .getByRole('checkbox', { name: 'Share my contact with Grace Assembly' })
      .check();
    await main.getByRole('button', { name: 'Continue' }).click();
    await expect(main.getByRole('alert')).toHaveText(
      'Add your email to share it, or untick the box.',
    );
    await expect(
      main.getByLabel('Email for your receipt (optional)'),
    ).toBeFocused();
    await expectAccessible(page);
    await atBothWidths(page, '05-details');
    await main
      .getByLabel('Email for your receipt (optional)')
      .fill('giver.example@example.com');
    await main.getByRole('button', { name: 'Continue' }).click();

    // 5. Check your gift.
    await expect(step(page, 'Check your gift')).toBeFocused();
    const summary = main.getByTestId('give-summary');
    await expect(
      summary.getByText('Paying to Grace Assembly · Ikeja · Tithe', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(summary.locator('dt')).toHaveText(['Amount', 'Total']);
    await expect(summary.locator('dd')).toHaveText(['₦5,000', '₦5,000']);
    await expectAccessible(page);
    await atBothWidths(page, '06-summary');

    // 6. Give: the start is held until the photo of "Opening our payment partner…" is taken.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/v1/gifts', async (route) => {
      await held;
      await route.continue();
    });
    await summary.getByRole('button', { name: 'Give ₦5,000' }).click();
    const busy = summary.getByRole('button', {
      name: 'Opening our payment partner…',
    });
    await expect(busy).toBeDisabled();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await atBothWidths(page, '07-starting');
    release();
    await page.waitForURL(/\/mock-checkout\/mock_gift_[0-9a-f-]{36}$/);
    await expect(
      page.getByRole('main').getByText('A gift to Grace Assembly, via TipMe'),
    ).toBeVisible();
    const [gift] = await giftsOf(org.organisationId);
    expect(gift).toMatchObject({ source: 'qr' });
    await page.unroute('**/v1/gifts');
  });

  test('@alone a gift that hasn’t started, and a category closed while the page was open', async ({
    page,
  }) => {
    await givePosterShows(page, true);
    await page.setViewportSize(DESKTOP);
    const org = await seedOrganisation();
    const toSummary = async () => {
      await page.goto(`/give/${org.slug}`);
      const main = page.getByRole('main');
      await main
        .getByRole('list', { name: 'Categories' })
        .getByRole('button', { name: 'Offering' })
        .click();
      await main.getByText('₦5,000', { exact: true }).click();
      await main.getByRole('button', { name: 'Continue' }).click();
      await expect(step(page, 'Anything to add?')).toBeFocused();
      await main.getByRole('button', { name: 'Continue' }).click();
      await expect(step(page, 'Check your gift')).toBeFocused();
      return main;
    };

    // No connection: the gift hasn't started, and nothing was taken.
    let main = await toSummary();
    await page.route('**/v1/gifts', (route) => route.abort());
    await main.getByRole('button', { name: 'Give ₦5,000' }).click();
    const slip = main.getByRole('alert');
    await expect(slip).toContainText('Your gift hasn’t started');
    await expect(slip).toContainText(
      'We couldn’t reach TipMe. Check your connection, then try again. No money was taken.',
    );
    await expect(
      main.getByRole('button', { name: 'Give ₦5,000' }),
    ).toBeEnabled();
    await expectAccessible(page);
    await atBothWidths(page, '08-failed');
    await page.unroute('**/v1/gifts');

    // The category closed: back to the categories, without it.
    main = await toSummary();
    await page.route('**/v1/gifts', (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'GIVING_CATEGORY_NOT_FOUND',
            message: 'Not found',
            reference: 'r',
          },
        }),
      }),
    );
    await main.getByRole('button', { name: 'Give ₦5,000' }).click();
    await expect(
      step(page, 'What would you like to give towards?'),
    ).toBeFocused();
    await expect(main.getByRole('alert')).toHaveText(
      'This is no longer open, and no money was taken. Choose another.',
    );
    const list = main.getByRole('list', { name: 'Categories' });
    await expect(list.getByRole('button', { name: 'Offering' })).toHaveCount(0);
    await expectAccessible(page);
    await atBothWidths(page, '11-category-closed');
    await page.unroute('**/v1/gifts');
    expect(await giftsOf(org.organisationId)).toHaveLength(0);
  });

  test('@alone no categories, not taking gifts, an unknown organisation, and another Look', async ({
    page,
  }) => {
    await givePosterShows(page, true);
    await page.setViewportSize(DESKTOP);
    const empty = await seedOrganisation({ categories: [] });
    await page.goto(`/give/${empty.slug}`);
    const main = page.getByRole('main');
    await expect(
      main.getByText(
        'Grace Assembly hasn’t set up anything to give towards yet.',
      ),
    ).toBeVisible();
    await expectAccessible(page);
    await atBothWidths(page, '12-no-categories');

    // Not taking gifts (any reason): one neutral message, no way to start a gift, no badge.
    const pending = await seedOrganisation({ status: 'pending' });
    await page.goto(`/give/${pending.slug}`);
    await expect(page.locator('main.gvp')).toHaveAttribute(
      'data-give-poster',
      'closed',
    );
    await expect(
      step(page, 'Grace Assembly isn’t taking gifts yet.'),
    ).toBeVisible();
    await expect(main.getByText('Please check back here later.')).toBeVisible();
    await expect(main.getByRole('button')).toHaveCount(0);
    await expect(main.getByText('Verified', { exact: true })).toHaveCount(0);
    await expectPosterHeader(page);
    await expectAccessible(page);
    await atBothWidths(page, '13-not-taking-gifts');

    // An unknown organisation: Lost., and the way back to TipMe.
    await page.goto('/give/no-such-organisation-here');
    await expect(page.locator('main.gvp')).toHaveAttribute(
      'data-give-poster',
      'unknown',
    );
    await expect(
      main.getByRole('heading', {
        level: 1,
        name: 'We can’t find that organisation.',
      }),
    ).toBeVisible();
    await expect(main.getByText('Lost.', { exact: true })).toBeVisible();
    await expect(
      main.getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await expectPosterHeader(page);
    await expectAccessible(page);
    await atBothWidths(page, '14-unknown');

    // Another Look (Stage): the panel and its type take it; the steps and words stay.
    const stage = await seedOrganisation({ plan: 'pro', studioStyle: 'stage' });
    await page.goto(`/give/${stage.slug}`);
    await expect(
      page.locator('.gvp-panel.giving-public[data-look="stage"]'),
    ).toHaveCount(1);
    await expect(
      step(page, 'What would you like to give towards?'),
    ).toBeVisible();
    await expectAccessible(page);
    await atBothWidths(page, '16-look-stage');
  });

  test('@alone keyboard alone: a category, a quick amount and Continue', async ({
    page,
  }) => {
    await givePosterShows(page, true);
    await page.setViewportSize(PHONE);
    const org = await seedOrganisation();
    await page.goto(`/give/${org.slug}`);
    const main = page.getByRole('main');
    const tithe = main
      .getByRole('list', { name: 'Categories' })
      .getByRole('button', { name: 'Tithe' });
    await tithe.focus();
    await page.keyboard.press('Enter');
    await expect(step(page, 'How much would you like to give?')).toBeFocused();
    const first = main.getByRole('radio', { name: '₦2,000' });
    await first.focus();
    await page.keyboard.press('Space');
    await expect(first).toBeChecked();
    await main.getByRole('button', { name: 'Continue' }).focus();
    await page.keyboard.press('Enter');
    await expect(step(page, 'Anything to add?')).toBeFocused();
    expect(await fits(page)).toBe(true);
  });
  // The live payments hold (#481): every page reads closed, in general words that blame nobody (the
  // board's "Paying online opens here soon"). Today's code path decides; last, so the hold can't touch
  // the others. Closed directly (the API keeps the switch 15 s), and open again before it ends.
  test('@alone during the live payments hold: paying online opens here soon', async ({
    page,
  }) => {
    await givePosterShows(page, true);
    await page.setViewportSize(DESKTOP);
    const holdTo = (enabled: boolean) =>
      sql(
        `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
           VALUES ('live_payments', $1, 'staff', now(), 'e2e: the hold')
           ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff'`,
        [enabled],
      );
    const main = page.getByRole('main');
    await holdTo(false);
    try {
      await expect(async () => {
        const org = await seedOrganisation();
        await page.goto(`/give/${org.slug}`);
        await expect(step(page, 'Paying online opens here soon.')).toBeVisible({
          timeout: 3_000,
        });
      }).toPass({ timeout: 60_000 });
      await expect(page.locator('main.gvp')).toHaveAttribute(
        'data-give-poster',
        'closed',
      );
      await expect(
        main.getByText('Please check back here later.'),
      ).toBeVisible();
      await expect(main.getByText(/isn’t taking gifts/)).toHaveCount(0);
      await expect(main.getByRole('button')).toHaveCount(0);
      await expectPosterHeader(page);
      await expectAccessible(page);
      await atBothWidths(page, '09-paying-opens-soon');
    } finally {
      await holdTo(true);
      await expect(async () => {
        const org = await seedOrganisation();
        await page.goto(`/give/${org.slug}`);
        await expect(
          step(page, 'What would you like to give towards?'),
        ).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
    }
  });
});
