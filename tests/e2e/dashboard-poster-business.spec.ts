import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import {
  accountOf,
  payAtBusiness,
  seedAgreement,
  seedBusiness,
  seedMember,
} from './business-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Business behind the dashboard_poster switch (the reference's #/business on the ink
// scene): /dashboard/business and /dashboard/business/apply pick it on the server while the switch
// is on, and today's pages otherwise. Every read and write is today's (useBusinessPage,
// useApplyForm, today's sections). Behaviour only: how it looks is checked by eye on the PR's
// screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's business specs expect today's pages). The file runs in order in one worker:
// the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

/** The live-events stream answers at once, before anything signs in (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/**
 * The signed-up person owns a verified business with two places and works at the first as Kemi,
 * with three paid tips there this week and an accepted 10% share.
 */
async function ownerWithTips(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  { status = 'verified' }: { status?: 'verified' | 'pending' } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    status,
    name: 'The Yellow Chilli',
    locations: [
      { slug: 'lekki', name: 'Lekki' },
      { slug: 'vi', name: 'Victoria Island' },
    ],
  });
  const lekki = business.locations[0];
  const vi = business.locations[1];
  if (!lekki || !vi)
    throw new Error('the business was seeded without its places');
  const { memberId } = await seedMember({
    locationId: vi.id,
    profileId,
    shownName: 'Kemi',
  });
  await seedAgreement({ memberId, proposedByUser: userId, businessBps: 1000 });
  if (status === 'verified')
    for (let i = 0; i < 3; i += 1)
      await payAtBusiness(page.request, { handle: who.handle, memberId });
  return { who, business, memberId };
}

test("@alone with the switch off, Business and Create your business are today's pages", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await page.goto('/dashboard/business/apply');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Create your business' }),
  ).toBeVisible();
  await expect(page.locator('.dpb')).toHaveCount(0);
  await seedBusiness({ owner: userId, name: 'The Yellow Chilli' });
  await page.goto('/dashboard/business');
  await expect(
    page.getByRole('heading', { level: 1, name: 'The Yellow Chilli' }),
  ).toBeVisible();
  await expect(page.getByTestId('business-status')).toHaveText(
    'Verified business',
  );
  await expect(page.locator('.dpb')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Business again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: Business is the ink scene, with white text on black', async ({
    page,
  }, testInfo) => {
    await ownerWithTips(page, testInfo);
    await page.goto('/dashboard/business');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    const root = page.locator('.dpb');
    await expect(root).toHaveCount(1);
    await expect(root).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    await expect(root).toHaveCSS('color', 'rgb(255, 255, 255)');
    // Today's sections sit on the ink card with the scene's text, never black on black.
    const details = page.getByRole('region', { name: 'Details' });
    await expect(details).toHaveCSS('background-color', 'rgb(23, 23, 23)');
    const heading = await details
      .getByRole('heading', { level: 2, name: 'Details' })
      .evaluate((el) => getComputedStyle(el).color);
    expect(heading).toBe('rgb(255, 255, 255)');
    const hint = await page
      .locator('.dpb .tm-hint')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(hint).not.toBe('rgb(0, 0, 0)');
    expect(hint).not.toBe('rgb(93, 90, 84)');
  });

  test('@alone home: the week across every place, ranked stamps, places and staff', async ({
    page,
  }, testInfo) => {
    const { business } = await ownerWithTips(page, testInfo);
    await page.goto('/dashboard/business');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'This week, across every place.',
      }),
    ).toBeVisible();
    await expect(page.locator('.dpb .dp-chip')).toHaveText(
      'The Yellow Chilli · 2 locations',
    );
    await expect(page.getByTestId('business-status')).toHaveText(
      'Verified business',
    );
    // Three tips at Victoria Island and none at Lekki: the total is the places' own counts.
    await expect(page.getByTestId('business-week')).toHaveText('3tips');
    const stamps = page.getByTestId('business-stamps').locator('.dp-stamp');
    await expect(stamps).toHaveCount(2);
    await expect(stamps.nth(0)).toContainText('#1 Victoria Island');
    await expect(stamps.nth(0)).toContainText('3 tips');
    await expect(stamps.nth(1)).toContainText('#2 Lekki');
    await expect(stamps.nth(1)).toContainText('0 tips');
    // A verified business's places carry their codes and open their pages.
    const places = page.getByTestId('business-places').locator('.dpb-loc');
    await expect(places).toHaveCount(2);
    await expect(places.nth(1)).toHaveAttribute(
      'href',
      `/b/${business.slug}/vi`,
    );
    await expect(places.nth(1).locator('svg')).toHaveCount(1);
    // Staff: Kemi at Victoria Island, the business's accepted 10%.
    const staff = page.getByTestId('business-staff');
    await expect(staff).toContainText('Kemi');
    await expect(staff).toContainText('Victoria Island');
    await expect(staff).toContainText('10%');
    await expect(staff).toContainText('Accepted');
    // The actions lead to today's sections, where the change is made.
    await expect(
      page.getByRole('link', { name: 'Propose a split' }),
    ).toHaveAttribute('href', '#shares');
    await expect(
      page.getByRole('link', { name: 'Add a location' }),
    ).toHaveAttribute('href', '#locations');
    await expect(
      page.getByRole('region', { name: 'Share of tips' }),
    ).toBeVisible();
    // Every target is at least 44px tall.
    for (const target of [
      page.getByRole('link', { name: 'Add someone' }),
      page.getByRole('link', { name: 'Propose a split' }),
    ]) {
      const box = await target.boundingBox();
      if (!box) throw new Error('target not laid out');
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
  });

  test('@alone home: a business waiting to be verified draws no codes and says why', async ({
    page,
  }, testInfo) => {
    await ownerWithTips(page, testInfo, { status: 'pending' });
    await page.goto('/dashboard/business');
    await expect(page.getByTestId('business-status')).toHaveText(
      'Waiting to be verified',
    );
    await expect(page.getByTestId('business-preview-note')).toContainText(
      'Until TipMe verifies The Yellow Chilli',
    );
    const places = page.getByTestId('business-places').locator('.dpb-loc');
    await expect(places).toHaveCount(2);
    await expect(places.locator('svg')).toHaveCount(0);
    await expect(places.first()).toContainText(
      'Its code shows once TipMe verifies The Yellow Chilli.',
    );
  });

  test('@alone home: a failed week offers Try again, never a made-up 0', async ({
    page,
  }, testInfo) => {
    await ownerWithTips(page, testInfo);
    let fail = true;
    await page.route('**/v1/me/businesses/*/insights?*', (route) =>
      fail ? route.fulfill({ status: 500 }) : route.continue(),
    );
    await page.goto('/dashboard/business');
    const retry = page.getByRole('button', {
      name: 'Couldn’t load this week. Try again',
    });
    await expect(retry).toBeVisible();
    await expect(page.getByTestId('business-week')).toHaveCount(0);
    fail = false;
    await retry.click();
    await expect(page.getByTestId('business-week')).toHaveText('3tips');
  });

  test('@alone home: with reduced motion the count shows its final number at once', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ownerWithTips(page, testInfo);
    await page.goto('/dashboard/business');
    await expect(page.getByTestId('business-week')).toHaveText('3tips');
  });

  test('@alone no business: the create head leads to Create your business', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/business');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    await expect(page.getByText('Open up.')).toBeVisible();
    await expect(
      page.getByText('You don’t manage a business on TipMe.'),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Create your business' }).click();
    await expect(page).toHaveURL(/\/dashboard\/business\/apply$/);
    // The business home stays mounted but hidden (cacheComponents) and draws nothing off its path.
    await expect(page.locator('.dpb')).toHaveCount(1);
    await expect(
      page.getByRole('heading', { level: 2, name: 'Create your business' }),
    ).toBeVisible();
  });

  test('@alone create: the table card follows the form, and the request is today’s', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo, { live: false });
    await page.goto('/dashboard/business/apply');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    await expect(page.locator('.dpb')).toHaveCSS(
      'background-color',
      'rgb(11, 11, 11)',
    );
    await expect(
      page.getByRole('heading', { level: 1, name: 'One QR for each place.' }),
    ).toBeVisible();
    const tent = page.getByTestId('business-tent');
    await expect(tent).toContainText('Your business');
    await expect(tent).toContainText('First location');
    // The form is today's: the contact email is the account's own confirmed address.
    await expect(page.getByLabel('Contact email')).toHaveValue(who.email);
    await page.getByLabel('Business name').fill('Kemi’s Kitchen');
    await expect(
      page.getByLabel('Address on TipMe', { exact: true }),
    ).toHaveValue('kemi-s-kitchen');
    const slug = `kemi-${randomUUID().slice(0, 8)}`;
    await page.getByLabel('Address on TipMe', { exact: true }).fill(slug);
    await page.getByLabel('Location name').fill('Victoria Island');
    await expect(tent).toContainText('Kemi’s Kitchen');
    await expect(tent).toContainText('Victoria Island');
    await page
      .getByLabel('Street address')
      .fill('27 Ademola Adetokunbo, Lagos');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Create business' }).click();
    const done = page.getByTestId('business-applied');
    await expect(done).toContainText(
      'Thanks. TipMe staff will check Kemi’s Kitchen’s name, address and contact.',
    );
    await expect(
      page.getByRole('link', { name: 'Go to your business' }),
    ).toBeFocused();
    const [row] = await sql<{ status: string }>(
      `SELECT status FROM businesses WHERE slug = $1`,
      [slug],
    );
    if (!row) throw new Error(`no business ${slug}`);
    expect(row.status).toBe('pending');
    await page.getByRole('link', { name: 'Go to your business' }).click();
    await expect(page.getByTestId('business-status')).toHaveText(
      'Waiting to be verified',
    );
  });

  test('@alone create: a refusal marks the field and moves focus to it', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const taken = await seedBusiness({ owner: userId, name: 'Taken' });
    await page.goto('/dashboard/business/apply');
    await page.getByLabel('Business name').fill('Another');
    await page.getByLabel('Address on TipMe', { exact: true }).fill(taken.slug);
    await page.getByLabel('Location name').fill('Victoria Island');
    await page
      .getByLabel('Street address')
      .fill('27 Ademola Adetokunbo, Lagos');
    await page.getByRole('button', { name: 'Create business' }).click();
    await expect(
      page.getByLabel('Address on TipMe', { exact: true }),
    ).toHaveAttribute('aria-invalid', 'true');
    await expect(
      page.getByLabel('Address on TipMe', { exact: true }),
    ).toBeFocused();
  });
});
