import { expect, test, type Browser, type Page } from '@playwright/test';
import { accountOf, seedBusiness, seedMember } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// What a customer sees at a business (batch 4, approved 24 Dec 2026): where are you, who served you,
// and the screens for a place or a person taking no tips. The tip page itself is not redesigned yet.

test.slow();

type TestInfo = Parameters<typeof signUpRecipient>[1];

async function mamaPut(page: Page, testInfo: TestInfo, two = true) {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    locations: [
      { slug: 'yaba', name: 'Yaba' },
      ...(two ? [{ slug: 'ikeja', name: 'Ikeja' }] : []),
    ],
  });
  const member = await seedMember({
    locationId: business.locations[0]!.id,
    profileId,
    shownName: 'Ime Udo',
  });
  return { ...who, ...business, ...member, userId };
}

/** Someone who only scanned the code: signed out, in their own browser. */
async function customer(browser: Browser) {
  const context = await browser.newContext();
  await redesignOn(context);
  return context.newPage();
}
const at = (page: Page) => page.locator('main.plc');

test('a customer picks the place, then the person, and keeps the code’s mark @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { slug, handle } = await mamaPut(page, testInfo);
  const guest = await customer(browser);
  await guest.goto(`/b/${slug}?src=qr`);
  await expect(
    guest.getByRole('heading', { level: 1, name: 'Where are you?' }),
  ).toBeVisible();
  // TipMe's logo alone at the top (19 Nov 2026).
  await expect(guest.locator('header.site-header')).toBeHidden();
  await expect(guest.locator('body > .site-footer')).toBeHidden();
  await expectAccessible(guest);
  expect(await fitsViewport(guest)).toBe(true);

  await at(guest).getByRole('link', { name: /^Yaba/ }).click();
  await expect(guest).toHaveURL(new RegExp(`/b/${slug}/yaba\\?src=qr$`));
  await expect(
    guest.getByRole('heading', { level: 1, name: 'Who served you?' }),
  ).toBeVisible();
  await expect(at(guest).getByText('Mama Put, Yaba')).toBeVisible();
  await expect(
    at(guest).getByRole('link', { name: 'Not at Yaba?' }),
  ).toHaveAttribute('href', `/b/${slug}?src=qr`);
  await expectAccessible(guest);
  await guest.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(guest);
  expect(await fitsViewport(guest)).toBe(true);
  await at(guest).getByRole('link', { name: 'Ime Udo' }).click();
  await expect(guest).toHaveURL(
    new RegExp(`/b/${slug}/yaba/${handle}\\?src=qr$`),
  );
  await expect(guest.getByText('at Mama Put').first()).toBeVisible();
  await guest.context().close();
});

test('a name that isn’t here is found at the other place, once, after the typing stops', async ({
  page,
  browser,
}, testInfo) => {
  const { slug } = await mamaPut(page, testInfo);
  const guest = await customer(browser);
  let asked = 0;
  await guest.route('**/people?q=*', (route) => {
    asked += 1;
    return route.continue();
  });
  await guest.goto(`/b/${slug}/ikeja`);
  await expect(
    at(guest).getByText('Nobody is on TipMe here yet'),
  ).toBeVisible();
  const search = at(guest).getByLabel('Search a name');
  await expect(async () => {
    await search.fill('');
    await search.pressSequentially('Ime', { delay: 40 });
    await expect(at(guest).getByText(/^Not at Ikeja/)).toBeVisible({
      timeout: 4000,
    });
  }).toPass();
  await expect(
    at(guest).getByRole('link', { name: /Ime Udo/ }),
  ).toHaveAttribute('href', new RegExp(`/b/${slug}/yaba/`));
  await expectAccessible(guest);
  const before = asked;
  await search.fill('Zzqx');
  await expect(at(guest).getByText('Nobody here by that name')).toBeVisible();
  expect(asked).toBe(before + 1);
  await guest.context().close();
});

test('nobody is told why: a business still waiting for TipMe, and one that isn’t there @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const { slug } = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    status: 'pending',
    locations: [{ slug: 'yaba', name: 'Yaba' }],
  });
  const guest = await customer(browser);
  for (const path of [`/b/${slug}/yaba`, `/b/${slug}`, `/b/no-${slug}/yaba`]) {
    await guest.goto(path);
    await expect(
      guest.getByRole('heading', {
        name: 'This business isn’t taking tips right now',
      }),
    ).toBeVisible();
    await expect(at(guest).getByText(/^Ask a member of staff/)).toBeVisible();
  }
  await expectAccessible(guest);
  expect(await fitsViewport(guest)).toBe(true);
  await guest.context().close();
  // Its owner is told what customers see, and only they are.
  await redesignOn(page);
  await page.goto(`/b/${slug}`);
  await expect(page.getByRole('note')).toContainText('until TipMe verifies');
});

const setLimits = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['business_pro', 'business_free_limits']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );

// The real switches, which every business on the lane feels: alone, and off again after.
test('after Business Pro, a paused person and a paused place say so without a reason @alone', async ({
  page,
  browser,
}, testInfo) => {
  const { slug, businessId, locations, handle } = await mamaPut(page, testInfo);
  const other = await browser.newContext();
  const second = await signUpRecipient(await other.newPage(), testInfo);
  const { profileId } = await accountOf(second.email);
  await seedMember({
    locationId: locations[1]!.id,
    profileId,
    shownName: 'Tunde Bello',
  });
  await other.close();
  // Business Pro ended 8 days ago, and the owner kept Ikeja: Yaba, and the person there, are paused.
  await sql(
    `INSERT INTO business_free_choices (business_id, location_id, member_ids, updated_at)
     SELECT $1, l.id, ARRAY[m.id], now() FROM business_locations l
       JOIN business_members m ON m.location_id = l.id WHERE l.id = $2`,
    [businessId, locations[1]!.id],
  );
  await sql(
    `UPDATE businesses SET pro_lapsed_at = now() - interval '8 days',
       free_limit_starts_at = now() - interval '1 day' WHERE id = $1`,
    [businessId],
  );
  try {
    await setLimits(true);
    const guest = await customer(browser);
    // The API reads its switches every 15 seconds, and the page is kept for 30.
    await expect(async () => {
      await guest.goto(`/b/${slug}/yaba/${handle}`);
      await expect(
        guest.getByRole('heading', {
          name: 'Ime Udo isn’t taking tips here right now',
        }),
      ).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 70_000, intervals: [3000] });
    await expect(at(guest)).not.toContainText(/Pro|plan|limit/);
    await expectAccessible(guest);
    await expect(async () => {
      await guest.goto(`/b/${slug}/yaba`);
      await expect(
        guest.getByRole('heading', {
          name: 'This place isn’t taking tips right now',
        }),
      ).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 70_000, intervals: [3000] });
    await at(guest).getByRole('link', { name: 'See the other places' }).click();
    await expect(guest).toHaveURL(new RegExp(`/b/${slug}(/ikeja)?$`));
    await guest.context().close();
  } finally {
    await setLimits(false);
  }
});

test('with the redesign off, the customer pages are today’s', async ({
  page,
  browser,
}, testInfo) => {
  const { slug } = await mamaPut(page, testInfo);
  const guest = await (await browser.newContext()).newPage();
  for (const path of [`/b/${slug}`, `/b/${slug}/yaba`, '/b/no-such-business']) {
    await guest.goto(path);
    await expect(guest.locator('main')).toBeVisible();
    await expect(guest.locator('main.plc')).toHaveCount(0);
  }
  await guest.context().close();
});
