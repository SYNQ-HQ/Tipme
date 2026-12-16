import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { startTip } from '../shared/tip-flow';
import { expectAccessible, signUpRecipient } from './helpers';
import {
  accountOf,
  seedAgreement,
  seedBusiness,
  seedMember,
} from './business-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster business pages behind the dashboard_poster switch (the public pages board, B1–B3,
// approved 16 Dec 2026): /b/<business>, /b/<business>/<location> and /b/<business>/<location>/<handle>
// pick the poster on the server while the switch is on, and today's pages otherwise. Presentation
// only: the reads, links, the one-place redirect and the tip form (every amount rule, the share
// told before paying, the start and its refusals) are today's, so this checks they still work in
// the poster, end to end on the pretend provider (the e2e stack runs PAYMENT_PROVIDER=mock; no real
// payment, no partner API). How it looks is checked by eye on the PR's photos
// (BUSINESS_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes pages for every visitor on the lane, so nothing may run beside these
// tests. The file runs in order in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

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
 * BUSINESS_POSTER_SCREENS names a folder. Never a baseline, never in CI. Back to the desktop, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.BUSINESS_POSTER_SCREENS;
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
        fullPage: viewport.width !== PHONE.width,
        animations: 'disabled',
        caret: 'hide',
      });
    }
    await page.emulateMedia({ colorScheme: 'light' });
  }
  await page.setViewportSize(DESKTOP);
}

/** The poster's own header: the TipMe logo alone; the site's header and footer hidden. */
async function expectPosterHeader(page: Page) {
  await expect(page.locator('header.site-header')).toBeHidden();
  await expect(page.locator('body > .site-footer')).toBeHidden();
  const header = page.locator('header.bzp-top');
  await expect(header).toBeVisible();
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(header.getByRole('button')).toHaveCount(0);
}

/**
 * Waits until /b draws the poster (or today's page): the web keeps the switch for 15 seconds per
 * instance (getGivePosterOn), so a change shows within that, never at once.
 */
async function posterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto('/b/no-such-business-here');
        return page.locator('main.bzp').count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
}

async function visitor(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

/** A signed-in owner of a business with two open places, Tobi working (on shift) at one of them. */
async function business(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  {
    status = 'verified',
    at = 0,
    onShift = true,
    locations = [
      { slug: 'vi', name: 'Victoria Island' },
      { slug: 'ikoyi', name: 'Ikoyi' },
    ],
  }: {
    status?: 'pending' | 'verified' | 'suspended';
    at?: number;
    onShift?: boolean;
    locations?: { slug: string; name: string }[];
  } = {},
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const seeded = await seedBusiness({
    owner: userId,
    status,
    name: 'The Yellow Chilli',
    locations,
  });
  const { memberId } = await seedMember({
    locationId: seeded.locations[at]!.id,
    profileId,
    shownName: 'Tobi',
    onShift,
  });
  return { ...who, userId, memberId, business: seeded };
}

const paid = (page: Page) =>
  expect(
    page.getByRole('heading', { name: /^.+ got your tip\.$/ }),
  ).toBeVisible({ timeout: 20_000 });

async function payOnMockCheckout(page: Page) {
  await page.waitForURL(/\/mock-checkout\//);
  await page.getByRole('button', { name: /^Pay/ }).click();
  await page.waitForURL(/\/tip\/[0-9a-f-]{36}/);
}

test("@alone with the switch off, the business pages are today's", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  await posterShows(page, false);
  const staff = await business(page, testInfo);
  const { slug } = staff.business;
  const { context, page: supporter } = await visitor(browser);
  for (const path of [
    `/b/${slug}`,
    `/b/${slug}/vi`,
    `/b/${slug}/vi/${staff.handle}`,
  ]) {
    await supporter.goto(path);
    await expect(supporter.locator('.business-public__sheet')).toBeVisible();
    await expect(supporter.locator('main.bzp')).toHaveCount(0);
    await expect(supporter.locator('header.bzp-top')).toHaveCount(0);
    await expect(supporter.locator('header.site-header')).toBeVisible();
    await expect(supporter.getByTestId('business-header')).toBeVisible();
    // Today's page links no poster sheet.
    expect(
      await supporter.evaluate(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) =>
          /business-poster/.test((l as HTMLLinkElement).href),
        ),
      ),
    ).toBe(false);
  }
  await expect(
    supporter.getByRole('heading', {
      level: 1,
      name: 'Tobi at The Yellow Chilli',
    }),
  ).toBeVisible();
  // Not taking tips: today's quiet screen, not the poster's.
  await supporter.goto('/b/no-such-business-here/vi');
  await expect(supporter.locator('main.quiet-page')).toHaveCount(1);
  await expect(
    supporter.getByText('Not taking tips', { exact: true }),
  ).toHaveCount(0);
  await context.close();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });

  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone B1: the places on ink, a note for managers only, and one place still goes straight there', async ({
    page,
    browser,
  }, testInfo) => {
    await posterShows(page, true);
    const staff = await business(page, testInfo);
    const { slug } = staff.business;
    const { context, page: supporter } = await visitor(browser);
    const response = await supporter.goto(`/b/${slug}?src=qr`);
    expect(response?.status()).toBe(200);
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'places',
    );
    await expectPosterHeader(supporter);
    const header = supporter.getByTestId('business-header');
    await expect(
      header.getByRole('heading', { level: 1, name: /^The Yellow Chilli/ }),
    ).toBeVisible();
    await expect(header.getByText('Verified business')).toBeVisible();
    await expect(
      header.getByText(
        'TipMe checked this business’s name, address and contact.',
      ),
    ).toBeVisible();
    await expect(header.getByText('2 places')).toBeVisible();
    await expect(header.getByText('Where are you?')).toBeVisible();
    const places = supporter.getByRole('navigation', { name: 'Places' });
    await expect(places.getByRole('link')).toHaveCount(2);
    await expect(
      places.getByRole('link', { name: /Victoria Island/ }),
    ).toHaveAttribute('href', `/b/${slug}/vi`);
    await expect(places.getByRole('link', { name: /Ikoyi/ })).toHaveAttribute(
      'href',
      `/b/${slug}/ikoyi`,
    );
    await expect(supporter.getByRole('note')).toHaveCount(0);
    await expect(
      supporter.getByRole('link', { name: 'Privacy' }),
    ).toBeVisible();
    await expect(supporter.getByRole('link', { name: 'Terms' })).toBeVisible();
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b1-places');

    // The owner, signed in: the paper note, after the roles read.
    await page.goto(`/b/${slug}`);
    await expect(page.getByRole('note')).toContainText(
      'This is what customers see at your address. Only managers of The Yellow Chilli see this note.',
    );
    await expect(
      page.getByRole('link', { name: 'Go to your business dashboard' }),
    ).toHaveAttribute('href', '/dashboard/business');
    await atBothWidths(page, 'b1-manager');

    // One open place: no screen, straight to it, as today.
    const single = await seedBusiness({
      owner: staff.userId,
      locations: [{ slug: 'vi', name: 'Victoria Island' }],
    });
    await supporter.goto(`/b/${single.slug}?src=qr`);
    await supporter.waitForURL(new RegExp(`/b/${single.slug}/vi\\?src=qr$`));
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'location',
    );

    // Waiting to be verified: one quiet screen for visitors; the owner's note says why.
    const pending = await seedBusiness({
      owner: staff.userId,
      status: 'pending',
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'ikoyi', name: 'Ikoyi' },
      ],
    });
    await supporter.goto(`/b/${pending.slug}`);
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'unavailable',
    );
    await expect(
      supporter.getByText('Not taking tips', { exact: true }),
    ).toBeVisible();
    await expect(
      supporter.getByRole('heading', {
        level: 1,
        name: 'This business isn’t taking tips on TipMe right now.',
      }),
    ).toBeVisible();
    await expect(
      supporter.getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await expect(supporter.getByRole('note')).toHaveCount(0);
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b1-unavailable');
    await page.goto(`/b/${pending.slug}`);
    await expect(page.getByRole('note')).toContainText(
      'Customers see the screen below until TipMe verifies The Yellow Chilli. Only managers see this note.',
    );
    await atBothWidths(page, 'b1-unavailable-manager');
    await context.close();
  });

  test('@alone B2: who served you, searching here and across the business, and its refusals', async ({
    page,
    browser,
  }, testInfo) => {
    await posterShows(page, true);
    // Tobi works at Ikoyi: Victoria Island has nobody yet.
    const staff = await business(page, testInfo, { at: 1 });
    const { slug } = staff.business;
    const { context, page: supporter } = await visitor(browser);

    await supporter.goto(`/b/${slug}/ikoyi?src=qr`);
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'location',
    );
    await expectPosterHeader(supporter);
    await expect(
      supporter.getByRole('heading', { level: 1, name: /^The Yellow Chilli/ }),
    ).toBeVisible();
    await expect(supporter.getByText('Ikoyi · on today')).toBeVisible();
    await expect(supporter.getByText('Who served you?')).toBeVisible();
    await expect(
      supporter.getByRole('heading', { level: 2, name: 'On today' }),
    ).toBeVisible();
    const tobi = supporter.getByRole('link', { name: 'Tobi', exact: true });
    await expect(tobi).toHaveAttribute(
      'href',
      `/b/${slug}/ikoyi/${staff.handle}?src=qr`,
    );
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b2-today');
    // Typing filters this place.
    await supporter.getByLabel('Search a name').fill('zz');
    await expect(
      supporter.getByText('Nobody here by that name takes tips on TipMe.'),
    ).toBeVisible();
    await expect(tobi).toHaveCount(0);
    await supporter.getByLabel('Search a name').fill('to');
    await expect(tobi).toBeVisible();

    // Nobody at Victoria Island: say so, then look across the business.
    await supporter.goto(`/b/${slug}/vi?src=qr`);
    await expect(
      supporter.getByText('Nobody here is taking tips on TipMe yet.'),
    ).toBeVisible();
    await expect(supporter.getByText('Victoria Island · on today')).toHaveCount(
      0,
    );
    await atBothWidths(supporter, 'b2-empty');
    const look = supporter.getByRole('button', { name: 'I don’t see them' });
    await look.click();
    await expect(supporter.getByRole('main').getByRole('alert')).toHaveText(
      'Type at least 2 letters of their name first.',
    );
    await expect(supporter.getByLabel('Search a name')).toBeFocused();
    await supporter.getByLabel('Search a name').fill('tob');
    await look.click();
    const found = supporter.getByRole('link', { name: 'Tobi at Ikoyi' });
    await expect(found).toHaveAttribute(
      'href',
      `/b/${slug}/ikoyi/${staff.handle}?src=qr`,
    );
    await expect(
      supporter.getByText('1 person at The Yellow Chilli'),
    ).toBeVisible();
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b2-found');
    await supporter.getByLabel('Search a name').fill('zz');
    await look.click();
    await expect(
      supporter.getByText(
        'Nobody at The Yellow Chilli called “zz” takes tips on TipMe yet.',
      ),
    ).toBeVisible();

    // Too many searches, and no connection: today's words, as alerts.
    await supporter.route('**/v1/b/*/people*', (route) =>
      route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED' } } }),
    );
    await look.click();
    await expect(supporter.getByRole('main').getByRole('alert')).toHaveText(
      'That was a lot of searches. Please wait a minute, then try again.',
    );
    await atBothWidths(supporter, 'b2-limited');
    await supporter.unroute('**/v1/b/*/people*');
    await supporter.route('**/v1/b/*/people*', (route) => route.abort());
    await look.click();
    await expect(supporter.getByRole('main').getByRole('alert')).toHaveText(
      'We couldn’t reach TipMe. Check your connection and try again.',
    );
    await supporter.unroute('**/v1/b/*/people*');

    // A business not taking tips: the one quiet screen, no people.
    const paused = await seedBusiness({
      owner: staff.userId,
      status: 'suspended',
    });
    await supporter.goto(`/b/${paused.slug}/vi`);
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'unavailable',
    );
    await expect(supporter.getByRole('link', { name: 'Tobi' })).toHaveCount(0);
    await context.close();
  });

  test('@alone B3: the tip form on ink, the share told before paying, a refusal, and a paid tip', async ({
    page,
    browser,
  }, testInfo) => {
    await posterShows(page, true);
    const staff = await business(page, testInfo);
    await seedAgreement({
      memberId: staff.memberId,
      proposedByUser: staff.userId,
    });
    const { slug } = staff.business;
    const path = `/b/${slug}/vi/${staff.handle}`;
    const { context, page: supporter } = await visitor(browser);

    await supporter.goto(`${path}?src=qr`);
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'staff',
    );
    await expectPosterHeader(supporter);
    await expect(
      supporter.getByRole('heading', {
        level: 1,
        name: 'Tobi at The Yellow Chilli',
      }),
    ).toBeVisible();
    await expect(
      supporter.getByText('Victoria Island · on today'),
    ).toBeVisible();
    await expect(supporter.getByText('Verified business')).toBeVisible();
    await expect(
      supporter.getByRole('heading', { name: 'Tip Tobi at The Yellow Chilli' }),
    ).toBeVisible();
    // Told before paying, in words, from the agreed share.
    await expect(supporter.getByTestId('tip-share')).toHaveText(
      'Of what Tobi receives, they keep 90% and 10% goes to The Yellow Chilli.',
    );
    await expect(
      supporter.getByRole('link', { name: 'Someone else at Victoria Island' }),
    ).toHaveAttribute('href', `/b/${slug}/vi?src=qr`);
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b3-share');

    // A phone: the Tip key waits in the bar at the foot (today's bar), in the first screen.
    await supporter.setViewportSize(PHONE);
    const tip = supporter.getByRole('button', { name: /^Tip ₦/ });
    await expect(tip).toHaveCount(1);
    await expect(tip).toBeInViewport();
    expect(
      await supporter
        .locator('.composer-action')
        .evaluate((bar) => getComputedStyle(bar).position),
    ).toBe('fixed');
    await supporter.setViewportSize(DESKTOP);

    // Below the minimum: today's check, before anything is sent.
    await supporter.getByLabel(/^Other amount/).fill('1');
    await supporter.getByRole('button', { name: /^Tip/ }).click();
    await expect(supporter.getByLabel(/^Other amount/)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(supporter).toHaveURL(new RegExp(`${path}\\?src=qr$`));
    await atBothWidths(supporter, 'b3-minimum');

    // The partner unavailable: today's words, nothing charged, and Try again.
    await supporter.route('**/v1/tip-intents', (route) =>
      route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'DEPENDENCY_UNAVAILABLE',
            message: 'x',
            reference: 'r',
          },
        },
      }),
    );
    await supporter.getByRole('radio', { name: '2,000 NGN' }).click();
    await supporter.getByRole('button', { name: /^Tip ₦/ }).click();
    await expect(
      supporter.getByText(
        'Our payment partner is unavailable right now. Nothing was charged. Please try again in a moment.',
      ),
    ).toBeVisible();
    await expect(
      supporter.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await atBothWidths(supporter, 'b3-failed');
    await supporter.unroute('**/v1/tip-intents');

    // The whole tip through the pretend provider, remembered on this phone.
    await supporter.reload();
    await supporter.getByRole('radio', { name: '2,000 NGN' }).click();
    await supporter.getByText('Add a message, reason or your name').click();
    await supporter.getByLabel('Remember my tips on this phone').check();
    await startTip(supporter);
    await payOnMockCheckout(supporter);
    await paid(supporter);
    const tipId = new URL(supporter.url()).pathname.split('/')[2] ?? '';
    const [row] = await sql<{ business_member_id: string | null }>(
      `SELECT business_member_id FROM tips WHERE id = $1`,
      [tipId],
    );
    expect(row?.business_member_id).toBe(staff.memberId);

    // Back at the place: "Tip Tobi again".
    await supporter.goto(`/b/${slug}/vi`);
    const again = supporter.getByTestId('tip-again');
    await expect(again).toContainText('Tip Tobi again');
    await expect(again).toHaveAttribute(
      'href',
      `/b/${slug}/vi/${staff.handle}`,
    );
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b2-again');
    await context.close();
  });

  test('@alone B3: not on shift, and a business not taking tips', async ({
    page,
    browser,
  }, testInfo) => {
    await posterShows(page, true);
    const staff = await business(page, testInfo, { onShift: false });
    const { slug } = staff.business;
    const { context, page: supporter } = await visitor(browser);
    await supporter.goto(`/b/${slug}/vi/${staff.handle}`);
    await expect(supporter.getByTestId('business-header')).toContainText(
      'Victoria Island',
    );
    await expect(supporter.getByText('on today')).toHaveCount(0);
    await expect(
      supporter.getByRole('button', { name: /^Tip ₦/ }),
    ).toBeVisible();
    await atBothWidths(supporter, 'b3-offshift');

    // A code no business is taking tips behind: one quiet screen, no form.
    await supporter.goto('/b/no-such-business-here/vi/nobody-here');
    await expect(supporter.locator('main.bzp')).toHaveAttribute(
      'data-business-poster',
      'unavailable',
    );
    await expect(
      supporter.getByRole('heading', {
        level: 1,
        name: 'This business isn’t taking tips on TipMe right now.',
      }),
    ).toBeVisible();
    await expect(supporter.getByText('ask a member of staff')).toBeVisible();
    await expectAccessible(supporter);
    await atBothWidths(supporter, 'b3-unavailable');
    await context.close();
  });
});
