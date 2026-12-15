import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  expect,
  request as apiRequest,
  test,
  type Locator,
  type Page,
} from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import {
  accountOf,
  payAtBusiness,
  seedAgreement,
  seedBusiness,
  seedMember,
} from './business-fixtures';
import { sql, withDatabase } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';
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

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;
// sharp is the API's dependency (resolved from there), as in business-codes.spec.ts.
type RawImage = {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => RawImage & {
  metadata(): Promise<{ width?: number; height?: number }>;
  resize(w: number, h: number, o: { kernel: 'nearest' }): RawImage;
};

/**
 * What a phone's scanner reads from a drawn code on screen: its text, or null.
 * A phone camera sees the code with far more pixels than this 195px frame, so the frame
 * is doubled (nearest-neighbour, no new detail) first: at 1x jsQR misses the dot-style
 * modules round the heart for some per-run slugs, every frame alike.
 */
async function scan(code: Locator): Promise<string | null> {
  const shot = sharp(await code.screenshot());
  const { width = 0, height = 0 } = await shot.metadata();
  const { data, info } = await shot
    .resize(width * 2, height * 2, { kernel: 'nearest' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return (
    jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? null
  );
}

/** Minor units as the page writes naira: ₦12,345, or ₦12,345.50 with kobo. */
function naira(minor: string): string {
  const value = BigInt(minor);
  const kobo = Number(value % 100n);
  const whole = new Intl.NumberFormat('en').format(value / 100n);
  return `₦${whole}${kobo ? `.${String(kobo).padStart(2, '0')}` : ''}`;
}

/** A seeded person's page, by handle. */
async function profileOf(handle: string): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `SELECT id FROM profiles WHERE handle_lower = $1`,
    [handle],
  );
  if (!row) throw new Error(`no page @${handle}`);
  return row.id;
}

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
  {
    status = 'verified',
    live = false,
  }: { status?: 'verified' | 'pending'; live?: boolean } = {},
) {
  if (!live) await quietEvents(page);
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
    // The h1 names the business, for a screen reader (M6).
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'The Yellow Chilli: This week, across every place.',
      }),
    ).toBeVisible();
    // The head's tile (today's Details section below draws its own).
    await expect(page.locator('.dpb-logo')).toHaveText('T');
    await expect(page.locator('.dpb .dp-chip')).toHaveText(
      'The Yellow Chilli · 2 locations',
    );
    await expect(page.getByTestId('business-status')).toHaveText(
      'Verified business',
    );
    // Three tips at Victoria Island and none at Lekki: the total is the places' own counts. No
    // naira: every tip is Kemi's, who doesn't share, so the total would be her amount.
    await expect(page.getByTestId('business-week')).toHaveText('3tips');
    await expect(page.getByTestId('business-week-count')).toHaveCount(0);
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
    // And each one scans to its own location page, the heart and all (M7).
    // Polled: a frame taken while the card still settles from its reveal can miss the finders.
    await expect
      .poll(() => scan(places.nth(1).locator('svg')))
      .toContain(`/b/${business.slug}/vi`);
    // Staff: Kemi at Victoria Island, the business's accepted 10%.
    const staff = page.getByTestId('business-staff');
    await expect(staff).toContainText('Kemi');
    await expect(staff).toContainText('Victoria Island');
    await expect(staff).toContainText('10%');
    await expect(staff).toContainText('Accepted');
    // Kemi doesn't share amounts: Private, never naira.
    await expect(page.getByTestId('business-staff-amount')).toHaveText(
      'This week: Private',
    );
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

  test('@alone home: the business’s naira with its count; a quiet place keeps the other place’s private', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo);
    const { userId, profileId } = await accountOf(who.email);
    const business = await seedBusiness({
      owner: userId,
      status: 'verified',
      name: 'The Yellow Chilli',
      // Lekki has no tips this week: a quiet place doesn't hold the naira back (owner, 13 Dec).
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'lekki', name: 'Lekki' },
      ],
    });
    const vi = business.locations[0];
    if (!vi) throw new Error('the business was seeded without its place');
    const { memberId } = await seedMember({
      locationId: vi.id,
      profileId,
      shownName: 'Kemi',
    });
    // Kemi shares amounts: with everyone's amount shown, the week's total is only their sum.
    await sql(
      `UPDATE business_members SET share_amounts = true WHERE id = $1`,
      [memberId],
    );
    for (let i = 0; i < 3; i += 1)
      await payAtBusiness(page.request, { handle: who.handle, memberId });
    const [row] = await sql<{ net: string }>(
      `SELECT sum(q.recipient_net_minor)::text AS net
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id
        WHERE t.business_member_id = $1 AND t.status = 'SUCCEEDED'`,
      [memberId],
    );
    if (!row) throw new Error('no tips were paid');
    await page.goto('/dashboard/business');
    await expect(page.getByTestId('business-week')).toHaveText(naira(row.net));
    // The tip count always shows under the naira.
    await expect(page.getByTestId('business-week-count')).toHaveText('3 tips');
    await expect(page.getByTestId('business-staff-amount')).toHaveText(
      `This week: ${naira(row.net)}`,
    );
    // Lekki is quiet, so Victoria Island's naira would be the business total: both stay private,
    // with their counts (owner, 13 Dec).
    const stamps = page.getByTestId('business-stamps').locator('.dp-stamp');
    await expect(stamps.nth(0)).toContainText('3 tips');
    await expect(stamps.nth(1)).toContainText('0 tips');
    await expect(page.getByTestId('business-stamps')).not.toContainText('₦');
    await expect(stamps.nth(0)).toContainText('amount private this week');
    await expect(stamps.nth(1)).toContainText('amount private this week');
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
    // Creating is free; Business Pro's live price, when it is read (I1).
    await expect(page.locator('.dpb .dp-chip')).toHaveText(
      /^Free to create( · Business Pro ₦[\d,]+ a month)?$/,
    );
    const tent = page.getByTestId('business-tent');
    await expect(tent).toContainText('Your business');
    await expect(tent).toContainText('First location');
    await expect(tent).toContainText('Sample');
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
    // C1: the card's code is a sample. It never carries the typed address, and it scans to nothing,
    // even with the "Sample" band taken off.
    expect(await tent.innerHTML()).not.toContain(slug);
    expect(await tent.innerHTML()).not.toContain('/b/');
    await tent
      .locator('.dpb-sample')
      .evaluate((band) => ((band as HTMLElement).style.visibility = 'hidden'));
    expect(await scan(tent.locator('svg'))).toBeNull();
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
    // Sent, not open: it waits for TipMe to verify it. The card is still the sample.
    await expect(page.getByTestId('business-sent')).toHaveText('SENT');
    await expect(tent.locator('svg[data-sample="true"]')).toHaveCount(1);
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

  test('@alone dark theme: Business stays ink, white on black', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await ownerWithTips(page, testInfo);
    await page.goto('/dashboard/business');
    await expect(page.locator('main.dps[data-theme="dark"]')).toBeVisible();
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    await expect(page.locator('.dpb')).toHaveCSS(
      'background-color',
      'rgb(11, 11, 11)',
    );
    await expect(page.locator('.dpb')).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(page.getByRole('region', { name: 'Details' })).toHaveCSS(
      'background-color',
      'rgb(23, 23, 23)',
    );
    await expect(page.getByTestId('business-week')).toHaveText('3tips');
  });

  test('@alone location manager: one place, no Add a location', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(who.email);
    const [ada] = await sql<{ user_id: string }>(
      `SELECT user_id FROM profiles WHERE handle = 'ada'`,
    );
    if (!ada) throw new Error('no seeded page @ada');
    const business = await seedBusiness({
      owner: ada.user_id,
      name: 'The Yellow Chilli',
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'ikoyi', name: 'Ikoyi' },
      ],
    });
    const ikoyi = business.locations[1];
    if (!ikoyi) throw new Error('the business was seeded without Ikoyi');
    await sql(
      `INSERT INTO business_managers (id, business_id, user_id, role, location_id, added_by)
       VALUES ($1, $2, $3, 'location_manager', $4, $5)`,
      [randomUUID(), business.businessId, userId, ikoyi.id, ada.user_id],
    );
    await page.goto('/dashboard/business');
    await expect(page.locator('.dpb .dp-chip')).toHaveText(
      'The Yellow Chilli · 1 location',
    );
    await expect(page.getByTestId('business-week')).toHaveText('0tips');
    const stamps = page.getByTestId('business-stamps').locator('.dp-stamp');
    await expect(stamps).toHaveCount(1);
    await expect(stamps.first()).toContainText('#1 Ikoyi');
    await expect(
      page.getByTestId('business-places').locator('.dpb-loc'),
    ).toHaveCount(1);
    await expect(
      page.getByRole('link', { name: 'Add a location' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Add location' }),
    ).toHaveCount(0);
  });

  test('@alone a share proposed below shows in the staff card at once, as a proposal', async ({
    page,
  }, testInfo) => {
    const { business } = await ownerWithTips(page, testInfo);
    const lekki = business.locations[0];
    if (!lekki) throw new Error('the business was seeded without Lekki');
    await seedMember({
      locationId: lekki.id,
      profileId: await profileOf('tobi'),
      shownName: 'Tobi',
    });
    await page.goto('/dashboard/business');
    const staff = page.getByTestId('business-staff');
    await expect(staff).toContainText('Tobi');
    const shares = page.getByRole('region', { name: 'Share of tips' });
    await shares.getByText('80/20', { exact: true }).click();
    await shares
      .getByLabel('To', { exact: true })
      .selectOption({ label: 'Tobi' });
    await shares.getByRole('button', { name: 'Send to Tobi' }).click();
    await expect(shares).toContainText(
      'Sent to Tobi. Nothing changes unless they accept.',
    );
    // No reload: today's section told the page, and the card reads it as proposed, not in force.
    const tobi = staff.locator('.dpb-row', { hasText: 'Tobi' });
    await expect(tobi).toContainText('Proposed 20%');
    await expect(tobi.locator('.dpb-pct')).toHaveCount(0);
  });

  test('@alone a staff member’s answer reaches the staff card live (owner, 13 Dec)', async ({
    page,
  }, testInfo) => {
    const { business } = await ownerWithTips(page, testInfo, { live: true });
    const lekki = business.locations[0];
    if (!lekki) throw new Error('the business was seeded without Lekki');
    const tobiProfile = await profileOf('tobi');
    const { memberId } = await seedMember({
      locationId: lekki.id,
      profileId: tobiProfile,
      shownName: 'Tobi',
    });
    await page.goto('/dashboard/business');
    const staff = page.getByTestId('business-staff');
    const shares = page.getByRole('region', { name: 'Share of tips' });
    await shares.getByText('80/20', { exact: true }).click();
    await shares
      .getByLabel('To', { exact: true })
      .selectOption({ label: 'Tobi' });
    await shares.getByRole('button', { name: 'Send to Tobi' }).click();
    const tobi = staff.locator('.dpb-row', { hasText: 'Tobi' });
    await expect(tobi).toContainText('Proposed 20%');
    // Tobi suggests 10% on his own Work page, in another session: no reload here.
    const [agreement] = await sql<{ id: string }>(
      `SELECT id FROM share_agreements WHERE member_id = $1 AND proposed_by = 'business'
        ORDER BY proposed_at DESC LIMIT 1`,
      [memberId],
    );
    if (!agreement) throw new Error('the proposal was not saved');
    const [owner] = await sql<{ user_id: string }>(
      `SELECT user_id FROM profiles WHERE id = $1`,
      [tobiProfile],
    );
    if (!owner) throw new Error('no account for @tobi');
    const token = await withDatabase(
      async (db, ops) =>
        (
          await ops.createSession(db, {
            userId: owner.user_id,
            deviceLabel: 'e2e: Tobi answers',
          })
        ).token as string,
    );
    const tobiApi = await apiRequest.newContext();
    try {
      const countered = await tobiApi.post(
        `${API_ORIGIN}/v1/me/work/shares/${agreement.id}/counter`,
        {
          headers: {
            origin: WEB_ORIGIN,
            'x-tipme-csrf': '1',
            cookie: `tipme_session=${token}`,
          },
          data: { businessBps: 1000 },
        },
      );
      expect(countered.status(), await countered.text()).toBe(201);
    } finally {
      await tobiApi.dispose();
    }
    await expect(tobi).toContainText('They suggest 10%');
  });

  test('@alone a place’s stamp shows its naira and opens that place’s week (owner, 13 Dec)', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await quietEvents(page);
    const who = await signUpRecipient(page, testInfo);
    const { userId, profileId } = await accountOf(who.email);
    const business = await seedBusiness({
      owner: userId,
      status: 'verified',
      name: 'The Yellow Chilli',
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'lekki', name: 'Lekki' },
      ],
    });
    const [vi, lekki] = business.locations;
    if (!vi || !lekki)
      throw new Error('the business was seeded without its places');
    const kemi = await seedMember({
      locationId: vi.id,
      profileId,
      shownName: 'Kemi',
    });
    const tobi = await seedMember({
      locationId: lekki.id,
      profileId: await profileOf('tobi'),
      shownName: 'Tobi',
    });
    // Both share their amounts: each place's total is only what its people show.
    await sql(
      `UPDATE business_members SET share_amounts = true WHERE id = ANY($1::uuid[])`,
      [[kemi.memberId, tobi.memberId]],
    );
    for (let i = 0; i < 3; i += 1) {
      await payAtBusiness(page.request, {
        handle: who.handle,
        memberId: kemi.memberId,
      });
      await payAtBusiness(page.request, {
        handle: 'tobi',
        memberId: tobi.memberId,
        amountMinor: '300000',
      });
    }
    const netOf = async (memberId: string) => {
      const [row] = await sql<{ net: string }>(
        `SELECT sum(q.recipient_net_minor)::text AS net
           FROM tips t JOIN payment_intents i ON i.id = t.intent_id
           JOIN tip_quotes q ON q.id = i.quote_id
          WHERE t.business_member_id = $1 AND t.status = 'SUCCEEDED'`,
        [memberId],
      );
      if (!row?.net) throw new Error('no tips were paid');
      return row.net;
    };
    const lekkiNet = await netOf(tobi.memberId);
    await page.goto('/dashboard/business');
    const stamp = page
      .getByTestId('business-stamps')
      .getByRole('button', { name: /Lekki/ });
    await expect(stamp).toContainText(naira(lekkiNet));
    await expect(stamp).toContainText('3 tips this week');
    await stamp.click();
    // Today's This week section, Lekki picked, under the place's own head.
    const head = page.getByTestId('business-place-week');
    await expect(head).toContainText('This week at Lekki.');
    await expect(head).toContainText(naira(lekkiNet));
    await expect(head).toContainText('3 tips');
    await expect(
      page.getByRole('heading', { name: 'This week at Lekki.' }),
    ).toBeFocused();
    await expect(page.locator('#this-week').getByLabel('Location')).toHaveValue(
      lekki.id,
    );
    await expect(page.locator('#this-week')).toBeInViewport();
  });
});
