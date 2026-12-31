import { expect, test, type Page } from '@playwright/test';
import { accountOf } from './business-fixtures';
import {
  seedGift,
  seedGifts,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures';
import { seedInvitation } from './giving-poster-forms';
import {
  allowClipboard,
  expectAccessible,
  fitsViewport,
  readClipboard,
  signUpRecipient,
} from './helpers';
import { jpegOf } from './image-picker-helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Giving, for the people who run an organisation (batch 9, approved 27 Dec 2026), on
// real organisations and gifts.

test.slow();

type TestInfo = Parameters<typeof signUpRecipient>[1];
type Extra = Omit<NonNullable<Parameters<typeof seedOrganisation>[0]>, 'owner'>;

async function running(page: Page, testInfo: TestInfo, extra: Extra = {}) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: userId,
    name: 'Bright Steps',
    ...extra,
  });
  await redesignOn(page);
  return { ...who, ...seeded, userId };
}
const main = (page: Page) => page.locator('main.dr');
const phone = (page: Page) =>
  page.evaluate(() => matchMedia('(max-width: 860px)').matches);
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};

test('every part opens, reads well, and has its own way back @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo);
  await seedOrganisationBank(organisationId);
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    status: 'successful',
    amountMinor: 1_234_500,
    giverName: 'Ngozi Eze',
  });
  await page.goto('/dashboard/giving');
  const at = main(page);
  const name = at.getByRole('heading', { level: 1, name: 'Bright Steps' });
  await expect(name).toBeVisible();
  const small = await phone(page);
  if (small) {
    // This month and the newest gift come first, and are the way to Given.
    await expect(
      at.getByRole('heading', { name: 'Given this month' }),
    ).toBeVisible();
    await expect(at.getByText('₦12,345').first()).toBeVisible();
    await expect(at.getByRole('button', { name: /^Tithe/ })).toBeVisible();
    await expect(
      at.getByRole('link', { name: /^Money.* ready/ }),
    ).toBeVisible();
    await expect(
      at.getByRole('link', { name: /^What people give to 6 showing/ }),
    ).toBeVisible();
    await reads(page);
    await at.getByRole('link', { name: 'See more' }).click();
  }
  await expect(at.getByRole('region', { name: 'Given' })).toBeVisible();
  if (small)
    await at.getByRole('link', { name: 'Bright Steps', exact: true }).click();

  const nav = at.getByRole('navigation', { name: 'Giving', exact: true });
  for (const part of [
    'Gifts',
    'Money',
    'What people give to',
    'Branches',
    'Codes',
    'People',
    'Reports',
    'What changed',
    'Plan',
    'Details',
  ]) {
    await nav.getByRole('link', { name: new RegExp(`^${part}`) }).click();
    await expect(
      at.getByRole('region', { name: part, exact: true }).first(),
    ).toBeVisible();
    await reads(page);
    if (small) {
      await expect(at.getByRole('heading', { level: 1 })).toBeFocused();
      await at.getByRole('link', { name: 'Bright Steps', exact: true }).click();
      await expect(nav).toBeVisible();
    }
  }
  // An older link still opens its part.
  await page.goto('/dashboard/giving#admins');
  await expect(
    at.getByRole('region', { name: 'People', exact: true }),
  ).toBeVisible();
});

test('a new organisation is told the four steps, and the owner sends the details from there @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, {
    status: 'pending',
  });
  await page.goto('/dashboard/giving');
  const at = main(page);
  await expect(
    at.getByRole('heading', { name: 'Before you can take gifts' }),
  ).toBeVisible();
  await expect(at.getByText('Not verified yet')).toBeVisible();
  await expect(at.getByRole('listitem')).toHaveCount(4);
  // Nobody can have given: no amounts, and nothing to take money to.
  await expect(at.getByText('Given this month')).toHaveCount(0);
  await reads(page);
  await at.getByRole('link', { name: 'Send them' }).click();
  await expect(
    at.getByRole('heading', { name: 'Send your details' }),
  ).toBeVisible();
  await reads(page);

  // TipMe asks for something else.
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, staff_note)
     VALUES (gen_random_uuid(), $1, 'more_needed', 'The certificate is hard to read.')`,
    [organisationId],
  );
  await page.goto('/dashboard/giving');
  await expect(
    at.getByRole('heading', { name: 'TipMe needs one more thing' }),
  ).toBeVisible();
  await expect(at.getByText('The certificate is hard to read.')).toBeVisible();
  await reads(page);
});

test('verified: the bank first, then “You can take gifts now” with a page to share', async ({
  page,
}, testInfo) => {
  const { organisationId, slug } = await running(page, testInfo, {
    route: 'collect',
  });
  await page.goto('/dashboard/giving');
  const at = main(page);
  await expect(at.getByText('Bright Steps is verified')).toBeVisible();
  await reads(page);
  await at.getByRole('link', { name: 'Add it' }).click();
  await expect(
    at.getByRole('region', { name: 'Money', exact: true }),
  ).toBeVisible();

  await seedOrganisationBank(organisationId);
  await page.goto('/dashboard/giving');
  await expect(at.getByText('You can take gifts now')).toBeVisible();
  await allowClipboard(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'share', { value: undefined }),
  );
  await at.getByRole('button', { name: 'Share your giving page' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  expect(await readClipboard(page)).toContain(`/give/${slug}`);
});

test('a paused organisation says so, and a Viewer sees no money part and is told their role', async ({
  page,
}, testInfo) => {
  const { userId } = await running(page, testInfo, { status: 'suspended' });
  await page.goto('/dashboard/giving');
  const at = main(page);
  await expect(at.getByRole('alert')).toContainText(
    'TipMe paused Bright Steps.',
  );
  await expect(at.getByText('Paused by TipMe')).toBeVisible();
  await reads(page);

  const other = await seedOrganisation({ name: 'Hope House' });
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role)
     VALUES (gen_random_uuid(), $1, $2, 'viewer')`,
    [other.organisationId, userId],
  );
  // Its logo stands beside its name; one with none keeps its first letter.
  const logo = `/v1/giving-images/${other.organisationId}/logo/1.webp`;
  await sql(`UPDATE giving_organisations SET logo_path = $2 WHERE id = $1`, [
    other.organisationId,
    logo,
  ]);
  const picture = await jpegOf(88, 88);
  await page.route(`**${logo}`, (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: picture }),
  );
  await page.goto('/dashboard/giving');
  await at.getByRole('button', { name: 'Switch organisation' }).click();
  const sheet = page.getByRole('dialog', { name: 'Your organisations' });
  await expect(
    sheet.getByRole('button', { name: /^Hope House/ }).locator('img'),
  ).toHaveCount(1);
  await expect(
    sheet.getByRole('button', { name: /^Bright Steps/ }).locator('img'),
  ).toHaveCount(0);
  await expect(
    sheet.getByRole('button', { name: /^Bright Steps You own it/ }),
  ).toHaveAttribute('aria-current', 'true');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: /^Hope House Viewer/ }).click();
  await expect(
    at.getByRole('heading', { level: 1, name: 'Hope House' }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`org=${other.organisationId}`));
  await expect(at.getByText('Viewer', { exact: true })).toBeVisible();
  const nav = at.getByRole('navigation', { name: 'Giving', exact: true });
  await expect(nav.getByRole('link', { name: 'Gifts' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Money' })).toHaveCount(0);
  await reads(page);
});

test('nobody’s organisation: what it is for, and the way to add one @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/giving');
  const at = main(page);
  await expect(
    at.getByRole('heading', {
      level: 1,
      name: 'Take gifts for your organisation',
    }),
  ).toBeVisible();
  await expect(
    at.getByRole('link', { name: 'Add your organisation' }),
  ).toHaveAttribute('href', '/dashboard/giving/register');
  await reads(page);
  // Someone else's organisation: nothing says it exists.
  await page.goto('/dashboard/giving?org=00000000-0000-4000-8000-000000000000');
  await expect(
    at.getByRole('heading', { name: 'We can’t find that page' }),
  ).toBeVisible();
});

test('an invitation is answered here, and one that has ended says so', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const { organisationId, ownerId } = await seedOrganisation({
    name: 'Hope House',
  });
  const code = await seedInvitation(organisationId, ownerId);
  await page.goto(`/dashboard/giving#join=${code}`);
  const at = main(page);
  await expect(at.getByRole('heading', { level: 1 })).toHaveText(
    'You’ve been invited to help run an organisation on TipMe Giving.',
  );
  await reads(page);
  await at.getByRole('button', { name: 'Accept' }).click();
  await expect(at.getByText('You’ve joined.')).toBeVisible();
  await expect(
    at.getByRole('heading', { level: 1, name: 'Hope House' }),
  ).toBeVisible();

  // The same link again: used.
  await page.goto('/dashboard');
  await page.goto(`/dashboard/giving#join=${code}`);
  await at.getByRole('button', { name: 'Accept' }).click();
  await expect(at.getByRole('alert')).toContainText('has been used');
  await reads(page);
});

test('an organisation that didn’t load can be tried again; with amounts hidden none shows @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo, {
    name: 'Living Waters Assembly, Ikorodu, and All Its Outreach Fellowships',
  });
  await seedOrganisationBank(organisationId);
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    status: 'successful',
    amountMinor: 123_456_700,
  });
  const detail = `**/v1/me/giving/organisations/${organisationId}`;
  await page.route(detail, (route) => route.abort());
  await page.goto('/dashboard/giving');
  const at = main(page);
  await expect(at.getByText('That didn’t load.')).toBeVisible();
  await reads(page);
  await page.unroute(detail);
  await at.getByRole('button', { name: 'Try again' }).click();
  await expect(
    at.getByRole('heading', { level: 1, name: /^Living Waters/ }),
  ).toBeVisible();
  await reads(page);
  if (!(await phone(page))) return;
  await expect(at.getByText('₦1,234,567').first()).toBeVisible();
  // As the eye on Home leaves it.
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto('/dashboard/giving');
  await expect(at.getByText('Amount hidden').first()).toBeAttached();
  await expect(at).not.toContainText('1,234,567');
});

test('what was typed is still there after looking at another part', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  const at = main(page);
  const nav = at.getByRole('navigation', { name: 'Giving', exact: true });
  const about = at.getByLabel('About, if you like');
  await about.fill('We feed forty families every Friday.');
  await nav.getByRole('link', { name: 'Gifts' }).click();
  await expect(about).toBeHidden();
  await nav.getByRole('link', { name: 'Details' }).click();
  await expect(about).toHaveValue('We feed forty families every Friday.');
});

test('a notice opens its own organisation and part, from the very page it is part of', async ({
  page,
}, testInfo) => {
  const { userId } = await running(page, testInfo);
  const other = await seedOrganisation({ owner: userId, name: 'Hope House' });
  // Without one, the notice's address opens the bank form over the page.
  await seedOrganisationBank(other.organisationId);
  await page.route('**/v1/me/notifications*', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: '6f4be1fb-0000-4000-8000-000000000003',
            kind: 'giving_bank_approved',
            tipId: null,
            momentId: null,
            reportId: null,
            invitationId: null,
            givingOrganisationId: other.organisationId,
            businessId: null,
            title: 'Your bank account is ready',
            body: 'Hope House can take gifts.',
            read: true,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    }),
  );
  await page.goto('/dashboard/giving');
  const at = main(page);
  const name = at.getByRole('heading', { level: 1 });
  await expect(name).toHaveText('Bright Steps');
  const bell = async () => {
    await page
      .getByRole('button', { name: /notifications/i })
      .first()
      .click();
    await page
      .getByRole('dialog', { name: 'Notifications' })
      .getByRole('link', { name: /Your bank account is ready/ })
      .click();
  };
  await bell();
  await expect(name).toHaveText('Hope House');
  const money = at.getByRole('region', { name: 'Money', exact: true });
  await expect(money).toBeVisible();
  // The same organisation this time: only the part changes.
  await at
    .getByRole('navigation', { name: 'Giving', exact: true })
    .getByRole('link', { name: 'Gifts' })
    .click();
  await expect(money).toBeHidden();
  await bell();
  await expect(money).toBeVisible();
  // Back is the part before, still Hope House's.
  await page.goBack();
  await expect(at.getByRole('region', { name: 'Gifts' })).toBeVisible();
  await expect(name).toHaveText('Hope House');
});

/** The Lagos day some days ago, as a date field takes it. */
const dayAgo = (days: number) =>
  new Date(Date.now() + 3_600_000 - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

test('what was given: how much, what for, where and how, for any length of time @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, categories, branches } = await running(
    page,
    testInfo,
    {
      plan: 'pro',
      branchesOn: true,
      branches: [
        { slug: 'yaba', name: 'Yaba' },
        { slug: 'ikeja', name: 'Ikeja' },
      ],
    },
  );
  const gift = (more: Partial<Parameters<typeof seedGift>[0]>) =>
    seedGift({
      organisationId,
      categoryId: categories.tithe!,
      status: 'successful',
      ...more,
    });
  await gift({
    amountMinor: 2_000_000,
    branchId: branches.yaba!,
    method: 'card',
    source: 'qr',
  });
  await gift({
    amountMinor: 500_000,
    categoryId: categories.offering!,
    branchId: branches.ikeja!,
    method: 'bank_transfer',
  });
  await gift({
    amountMinor: 1_000_000,
    branchId: branches.yaba!,
    method: 'card',
    createdAt: new Date(Date.now() - 80 * 86_400_000),
  });
  // Not paid: in no total.
  await gift({ amountMinor: 9_900_000, status: 'failed' });

  await page.goto('/dashboard/giving#given');
  const given = main(page).getByRole('region', { name: 'Given', exact: true });
  const card = (title: string) =>
    given.locator('.dr-card').filter({
      has: page.getByRole('heading', { name: title, exact: true }),
    });
  await expect(
    given.getByText('Given this month', { exact: true }),
  ).toBeVisible();
  await expect(given.getByText('₦25,000', { exact: true })).toBeVisible();
  await expect(given.getByText('2 gifts, ₦12,500 each')).toBeVisible();
  await expect(
    given.getByRole('img', { name: /^Given this month, one bar for each day/ }),
  ).toBeVisible();
  await expect(card('What it was for').getByRole('listitem')).toContainText([
    /Tithe.*₦20,000.*1 gift/,
    /Offering.*₦5,000.*1 gift/,
  ]);
  await expect(card('Where')).toContainText(/Yaba.*₦20,000/);
  await expect(card('How people gave')).toContainText(
    /QR code₦20,0001 gift.*Bank transfer₦5,0001 gift/,
  );
  await reads(page);

  await given.getByRole('button', { name: '3 months' }).click();
  await expect(
    given.getByText('Given in the last 3 months', { exact: true }),
  ).toBeVisible();
  await expect(given.getByText('₦35,000', { exact: true })).toBeVisible();
  await reads(page);

  await given.getByRole('button', { name: 'Dates' }).click();
  await given
    .getByRole('textbox', { name: 'From', exact: true })
    .fill(dayAgo(80));
  await given
    .getByRole('textbox', { name: 'To', exact: true })
    .fill(dayAgo(80));
  await given.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(given.getByText(/^Given on [^:]+$/)).toBeVisible();
  await expect(
    given.getByText('₦10,000', { exact: true }).first(),
  ).toBeVisible();
  await reads(page);
  // Days with nothing.
  await given
    .getByRole('textbox', { name: 'From', exact: true })
    .fill(dayAgo(60));
  await given
    .getByRole('textbox', { name: 'To', exact: true })
    .fill(dayAgo(50));
  await given.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(given.getByText('No gifts on those dates.')).toBeVisible();
  await reads(page);
});

test('Giving Free: too many days is refused beside the dates, with the way to the plan', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  await page.goto('/dashboard/giving#given');
  const given = main(page).getByRole('region', { name: 'Given', exact: true });
  await given.getByRole('button', { name: 'Dates' }).click();
  await given
    .getByRole('textbox', { name: 'From', exact: true })
    .fill(dayAgo(120));
  await given.getByRole('textbox', { name: 'To', exact: true }).fill(dayAgo(1));
  await given.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(given.getByRole('alert')).toContainText(
    'Giving Free shows up to 92 days at a time.',
  );
  await reads(page);
  await given.getByRole('link', { name: 'see the plan' }).click();
  await expect(
    main(page).getByRole('region', { name: 'Plan', exact: true }),
  ).toBeVisible();
});

test('a new length of time never shows the last one’s total, waiting or failed', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo, {
    plan: 'pro',
  });
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    status: 'successful',
    amountMinor: 2_500_000,
  });
  await page.goto('/dashboard/giving#given');
  const given = main(page).getByRole('region', { name: 'Given', exact: true });
  const total = given.getByText('₦25,000', { exact: true }).first();
  await expect(total).toBeVisible();
  let answer: 'hold' | 'fail' | 'go' = 'hold';
  await page.route('**/overview?*', async (route) => {
    if (answer === 'fail') return route.abort();
    if (answer === 'go') return route.continue();
  });
  await given.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(given.getByText('Loading what was given')).toBeAttached();
  await expect(total).toBeHidden();
  answer = 'fail';
  await given.getByRole('button', { name: '3 months' }).click();
  await expect(given.getByText('That didn’t load.')).toBeVisible();
  await expect(total).toBeHidden();
  answer = 'go';
  await given.getByRole('button', { name: 'Try again' }).click();
  await expect(
    given.getByText('Given in the last 3 months', { exact: true }),
  ).toBeVisible();
  await expect(total).toBeVisible();
  await expect(
    given.getByText('Given in the last 3 months: 1 gift.'),
  ).toBeAttached();

  // More days than anyone may ask for: said beside the dates, never asked.
  await given.getByRole('button', { name: 'Dates' }).click();
  await given
    .getByRole('textbox', { name: 'From', exact: true })
    .fill('2020-01-01');
  await given.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(given.getByRole('alert')).toContainText(
    'That’s more than 3 years. Choose closer dates.',
  );
  await expect(total).toBeHidden();
  await reads(page);
});

test('a very large amount stays on one line on the narrowest phone', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo);
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    status: 'successful',
    amountMinor: 1_234_567_890_00,
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/dashboard/giving#given');
  const given = main(page).getByRole('region', { name: 'Given', exact: true });
  const how = given.locator('.dr-given__how b');
  await expect(how).toHaveText(['₦0', '₦1,234,567,890']);
  const heights = await how.evaluateAll((all) =>
    all.map((amount) => amount.getBoundingClientRect().height),
  );
  expect(heights[1]).toBe(heights[0]);
  await reads(page);
});

test('with amounts hidden Given shows none, not even as the length of a bar', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo);
  for (const [key, amountMinor] of [
    ['tithe', 123_456_700],
    ['offering', 1_000_000],
  ] as const)
    await seedGift({
      organisationId,
      categoryId: categories[key]!,
      status: 'successful',
      amountMinor,
    });
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto('/dashboard/giving');
  const given = main(page).getByRole('region', { name: 'Given', exact: true });
  await expect(given.getByText('Amount hidden').first()).toBeAttached();
  await expect(given.getByText('What it was for')).toBeVisible();
  await expect(given).not.toContainText(/₦\s?\d/);
  await expect(given.getByRole('img')).not.toHaveAttribute('aria-label', /₦/);
  const lengths = await given
    .locator('.dr-chart i, .dr-shares i i')
    .evaluateAll((bars) => [
      ...new Set(bars.map((bar) => (bar as HTMLElement).style.cssText)),
    ]);
  expect(lengths.sort()).toEqual(['height: 3px;', 'width: 0%;']);
  await reads(page);
});

/** Four gifts, one of each standing, the newest first. */
async function fourGifts(page: Page, testInfo: TestInfo) {
  const seeded = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [
      { slug: 'yaba', name: 'Yaba' },
      { slug: 'ikeja', name: 'Ikeja' },
    ],
  });
  const { organisationId, categories, branches } = seeded;
  const gift = (more: Partial<Parameters<typeof seedGift>[0]>) =>
    seedGift({
      organisationId,
      categoryId: categories.tithe!,
      status: 'successful',
      route: 'collect',
      ...more,
    });
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  const paid = await gift({
    amountMinor: 2_000_000,
    branchId: branches.yaba!,
    giverName: 'Ngozi Eze',
    method: 'card',
    source: 'qr',
  });
  const guest = await gift({
    amountMinor: 500_000,
    categoryId: categories.offering!,
    branchId: branches.ikeja!,
    giverName: null,
    method: 'bank_transfer',
    status: 'pending',
    // Recent: one that waits too long is marked failed.
    createdAt: ago(0.00002),
  });
  const failed = await gift({
    amountMinor: 700_000,
    status: 'failed',
    createdAt: ago(1),
  });
  const refunded = await gift({
    amountMinor: 900_000,
    status: 'refunded',
    createdAt: ago(1.001),
  });
  return { ...seeded, paid, guest, failed, refunded };
}

test('gifts: every gift by day, found by reference, filtered and downloaded @mobile', async ({
  page,
}, testInfo) => {
  const { guest, categories, branches } = await fourGifts(page, testInfo);
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  const rows = gifts.locator('[data-gift]');
  await expect(rows).toHaveCount(4);
  await expect(gifts.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(gifts.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
  await expect(rows.first()).toContainText(/Tithe.*Ngozi Eze, Yaba.*₦20,000/);
  await expect(rows.nth(1)).toContainText(
    /Offering.*Guest, Ikeja.*Not confirmed yet.*₦5,000/,
  );
  await expect(rows.nth(2)).toContainText('Didn’t go through');
  await expect(rows.nth(3)).toContainText('Refunded');
  await reads(page);

  const search = gifts.getByRole('searchbox', { name: 'Search by reference' });
  await search.fill(guest.reference.slice(-6).toLowerCase());
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Offering');
  await search.fill('nothing like it');
  await expect(gifts.getByText('No gift matches')).toBeVisible();
  await reads(page);
  await gifts.getByRole('button', { name: 'Clear' }).click();
  await expect(rows).toHaveCount(4);
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();

  await gifts.getByRole('button', { name: 'Filter' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter gifts' });
  await sheet.getByLabel('What it was for').selectOption('Tithe');
  await sheet.getByLabel('Branch').selectOption('Yaba');
  await sheet.getByLabel('Status').selectOption('Paid');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Show gifts' }).click();
  await expect(sheet).toBeHidden();
  await expect(rows).toHaveCount(1);
  for (const chip of ['Tithe', 'Yaba', 'Paid'])
    await expect(
      gifts.getByRole('button', { name: `${chip}, remove` }),
    ).toBeVisible();
  await reads(page);
  // The file has what is shown.
  const asked = page.waitForRequest('**/gifts.csv?*');
  const file = page.waitForEvent('download');
  let files = 0;
  page.on('request', (one) => {
    if (one.url().includes('/gifts.csv')) files += 1;
  });
  // Pressed twice, one file.
  await gifts.getByRole('button', { name: 'Download' }).dblclick();
  const wanted = new URL((await asked).url()).searchParams;
  expect(wanted.get('categoryId')).toBe(categories.tithe);
  expect(wanted.get('branchId')).toBe(branches.yaba);
  expect(wanted.get('status')).toBe('successful');
  expect((await file).suggestedFilename()).toMatch(/^tipme-giving-.*\.csv$/);
  await expect(gifts.getByText(/^Downloaded\./)).toBeVisible();
  expect(files).toBe(1);
  await gifts.getByRole('button', { name: 'Yaba, remove' }).click();
  await gifts.getByRole('button', { name: 'Paid, remove' }).click();
  await expect(rows).toHaveCount(3);
  await expect(search).toBeFocused();
});

test('one gift opens over the list, says how far its money got, and has a receipt @mobile', async ({
  page,
}, testInfo) => {
  const { paid, failed, organisationId } = await fourGifts(page, testInfo);
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  const row = gifts.locator(`[data-gift="${paid.giftId}"]`);
  await row.click();
  const sheet = page.getByTestId('gift-sheet');
  await expect(sheet.getByRole('heading', { name: 'Tithe' })).toBeVisible();
  await expect(sheet).toContainText('₦20,000');
  for (const line of [
    /From.*Ngozi Eze/,
    /Branch.*Yaba/,
    /Email.*They didn’t share one/,
    /Paid with.*Card/,
    /Came from.*QR code/,
    new RegExp(`Reference.*${paid.reference}`),
    /TipMe’s fee.*₦600/,
    /To Bright Steps.*₦19,400/,
    /Example private note/,
    /Not paid out yet/,
  ])
    await expect(sheet).toContainText(line);
  await expect(page).toHaveURL(new RegExp(`gift=${paid.giftId}`));
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  // Closing goes back over the entry that opened it, to the row.
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/gift=/);
  await expect(row).toBeFocused();
  await expect(gifts).toBeVisible();

  // Its receipt stays open: the sheet left behind doesn't go back over it.
  await row.click();
  await sheet.getByRole('link', { name: 'Get the receipt' }).click();
  await expect(main(page).locator('.gkp')).toContainText('₦20,000');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/receipt/);
  await page.goBack();
  await expect(sheet.getByRole('heading', { name: 'Tithe' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).not.toHaveURL(/gift=/);
  await expect(gifts).toBeVisible();

  // One that never arrived: no fee, no part, no receipt.
  await gifts.locator(`[data-gift="${failed.giftId}"]`).click();
  await expect(sheet).toContainText('No money reached you.');
  await expect(sheet).not.toContainText('TipMe’s fee');
  await expect(
    sheet.getByRole('link', { name: 'Get the receipt' }),
  ).toBeHidden();
  await page.goBack();
  await expect(sheet).toBeHidden();

  // The old addresses lead here.
  await page.goto(`/dashboard/giving/transactions?org=${organisationId}`);
  await expect(page).toHaveURL(/\/dashboard\/giving\?org=.*#gifts$/);
  await expect(row).toBeVisible();
  await page.goto(
    `/dashboard/giving/gifts/${paid.giftId}?org=${organisationId}`,
  );
  await expect(sheet.getByRole('heading', { name: 'Tithe' })).toBeVisible();

  await sheet.getByRole('link', { name: 'Get the receipt' }).click();
  const paper = main(page).locator('.gkp');
  await expect(paper).toContainText('₦20,000');
  await expect(paper).toContainText(paid.reference);
  // The receipt never carries the giver's contact.
  await expect(paper).not.toContainText('@');
  await reads(page);
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', '');
  });
  await main(page).getByRole('button', { name: 'Print or save' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', '');
  // Only the paper prints.
  await page.emulateMedia({ media: 'print' });
  await expect(paper).toBeVisible();
  await expect(
    main(page).getByRole('button', { name: 'Print or save' }),
  ).toBeHidden();
  // From the top of the sheet, with none of the page's colour round it.
  expect(
    await paper.evaluate((node) => {
      const painted: string[] = [];
      for (let up = node.parentElement; up; up = up.parentElement) {
        const { backgroundColor } = getComputedStyle(up);
        if (!/^rgba\(.*, 0\)$|^rgb\(255, 255, 255\)$/.test(backgroundColor))
          painted.push(`${up.tagName}.${up.className}: ${backgroundColor}`);
      }
      return { painted, top: node.getBoundingClientRect().top + scrollY };
    }),
  ).toEqual({ painted: [], top: 0 });
  await page.emulateMedia({ media: null });
  await main(page).getByRole('link', { name: 'Back to the gift' }).click();
  await expect(sheet.getByRole('heading', { name: 'Tithe' })).toBeVisible();
});

test('Back with the filter open closes it: the page takes taps again @mobile', async ({
  page,
}, testInfo) => {
  await fourGifts(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard/giving');
  const list = main(page).getByRole('navigation', { name: 'Giving' });
  await list.getByRole('link', { name: /^Gifts/ }).click();
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  await gifts.getByRole('button', { name: 'Filter' }).click();
  const filter = page.getByRole('dialog', { name: 'Filter gifts' });
  await expect(filter).toBeVisible();
  await page.goBack();
  await expect(filter).toBeHidden();
  await list.getByRole('link', { name: /^Gifts/ }).click({ timeout: 5000 });
  await expect(gifts).toBeVisible();
  // Not open again by itself either.
  await expect(filter).toBeHidden();
});

test('a very large gift to a very long name stays inside its sheet on the narrowest phone', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo, {
    name: 'Living Waters Assembly, Ikorodu, and All Its Outreach Fellowships',
  });
  const { giftId } = await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    amountMinor: 123_456_789_000,
    status: 'successful',
    route: 'collect',
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/dashboard/giving?gift=${giftId}#gifts`);
  const sheet = page.getByTestId('gift-sheet');
  await expect(sheet).toContainText('₦1,234,567,890');
  await expect(sheet).toContainText('₦1,197,530,853.30');
  expect(
    await sheet.locator('.dr-pairs').evaluate((list) => {
      const edge = list.getBoundingClientRect().right + 1;
      return [...list.querySelectorAll('.money')]
        .filter((money) => money.getBoundingClientRect().right > edge)
        .map((money) => money.textContent);
    }),
  ).toEqual([]);
});

test('gifts: more pages, a page that fails, none yet, and a gift that is not there', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo);
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  await expect(gifts.getByText('No gifts yet')).toBeVisible();
  await expect(gifts.getByRole('button', { name: 'Filter' })).toBeHidden();
  await reads(page);

  await seedGifts({
    organisationId,
    categoryId: categories.tithe!,
    count: 55,
  });
  await page.reload();
  const rows = gifts.locator('[data-gift]');
  await expect(rows.first()).toBeVisible();
  const first = await rows.count();
  expect(first).toBeLessThan(55);
  await page.route('**/gifts?*cursor=*', (route) => route.abort());
  await gifts.getByRole('button', { name: 'Show more' }).click();
  await expect(gifts.getByText('The rest didn’t load.')).toBeVisible();
  await page.unroute('**/gifts?*cursor=*');
  await gifts.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => rows.count()).toBeGreaterThan(first);
  await expect(gifts.getByText('The rest didn’t load.')).toBeHidden();
  // The last of them takes the button away: the keyboard goes on from the first new gift.
  const more = gifts.getByRole('button', { name: 'Show more' });
  let before = first;
  while (await more.isVisible()) {
    before = await rows.count();
    await more.click();
    await expect.poll(() => rows.count()).toBeGreaterThan(before);
  }
  await expect(rows).toHaveCount(55);
  await expect(rows.nth(before)).toBeFocused();

  await page.goto(
    '/dashboard/giving?gift=00000000-0000-4000-8000-000000000009#gifts',
  );
  const sheet = page.getByTestId('gift-sheet');
  await expect(
    sheet.getByRole('heading', { name: 'We couldn’t find that gift' }),
  ).toBeVisible();
  await sheet.getByRole('button', { name: 'See all gifts' }).click();
  await expect(sheet).toBeHidden();
  await expect(rows.first()).toBeVisible();

  await page.route('**/gifts?*', (route) => route.abort());
  await page.route('**/gifts', (route) => route.abort());
  await page.reload();
  await expect(gifts.getByText('That didn’t load.')).toBeVisible();
  await reads(page);
});

test('gifts left open: new ones come in, and yesterday’s stop saying Today', async ({
  page,
  context,
}, testInfo) => {
  const { organisationId, categories } = await fourGifts(page, testInfo);
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  const rows = gifts.locator('[data-gift]');
  await expect(rows).toHaveCount(4);
  await context.setOffline(true);
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    status: 'successful',
    giverName: 'Halima Yusuf',
  });
  await context.setOffline(false);
  await expect(rows).toHaveCount(5, { timeout: 20_000 });
  await expect(rows.first()).toContainText('Halima Yusuf');

  await expect(gifts.getByRole('heading', { name: 'Today' })).toBeVisible();
  await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(gifts.getByRole('heading', { name: 'Today' })).toBeHidden();
  await expect(gifts.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
});

test('a long branch name stays inside its filter button on the narrowest phone', async ({
  page,
}, testInfo) => {
  const branch = 'Ikeja, beside the general hospital, upstairs, the back door';
  const { organisationId, categories, branches } = await running(
    page,
    testInfo,
    {
      plan: 'pro',
      branchesOn: true,
      branches: [{ slug: 'ikeja', name: branch }],
    },
  );
  await seedGift({
    organisationId,
    categoryId: categories.tithe!,
    branchId: branches.ikeja!,
    status: 'successful',
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  await gifts.getByRole('button', { name: 'Filter' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter gifts' });
  await sheet.getByLabel('Branch').selectOption(branch);
  await sheet.getByRole('button', { name: 'Show gifts' }).click();
  const chip = gifts.getByRole('button', { name: `${branch}, remove` });
  await expect(chip).toBeVisible();
  expect(
    await chip.evaluate((node) => {
      const words = document.createRange();
      words.selectNodeContents(node);
      const [inside, box] = [words, node].map((one) =>
        one.getBoundingClientRect(),
      );
      return (
        inside!.left >= box!.left &&
        inside!.right <= box!.right &&
        box!.right <= innerWidth
      );
    }),
  ).toBe(true);
  await reads(page);
});

test('with amounts hidden no gift shows one, and its receipt asks first', async ({
  page,
}, testInfo) => {
  const { paid, organisationId } = await fourGifts(page, testInfo);
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto('/dashboard/giving#gifts');
  const gifts = main(page).getByRole('region', { name: 'Gifts', exact: true });
  await expect(gifts.getByText('Amount hidden').first()).toBeAttached();
  await expect(gifts).not.toContainText(/₦\s?\d/);
  await gifts.locator(`[data-gift="${paid.giftId}"]`).click();
  const sheet = page.getByTestId('gift-sheet');
  await expect(sheet).toContainText('TipMe’s fee');
  await expect(sheet).not.toContainText(/₦\s?\d/);
  await page.goto(
    `/dashboard/giving/gifts/${paid.giftId}/receipt?org=${organisationId}`,
  );
  await expect(
    main(page).getByText('A receipt shows its amount'),
  ).toBeVisible();
  await expect(main(page)).not.toContainText(/₦\s?\d/);
  await reads(page);
  await main(page).getByRole('button', { name: 'Show the receipt' }).click();
  await expect(main(page).locator('.gkp')).toContainText('₦20,000');
});
