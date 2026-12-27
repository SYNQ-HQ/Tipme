import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { accountOf } from './business-fixtures';
import { seedGift, seedOrganisation } from './giving-fixtures';
import { seedPerson } from './giving-poster-lists';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { PAPER, printedPages, sideGaps } from './printed-pages';
import { redesignOn } from './redesign-preview';

// What people give to, Branches, Codes and printing, and People, in the redesigned Giving (batch 10,
// approved 27 Dec 2026). On our own API and real organisations; nothing here moves money. Names are
// made up.

test.slow();

const main = (page: Page) => page.locator('main.dr');
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};
const part = (page: Page, name: string) =>
  main(page).getByRole('region', { name, exact: true });
const toast = (page: Page, words: string) =>
  main(page).getByRole('status').filter({ hasText: words });
const sheet = (page: Page, name: string | RegExp) =>
  page.getByRole('dialog', { name });

type Seed = NonNullable<Parameters<typeof seedOrganisation>[0]>;
type Role = 'owner' | 'hq_admin' | 'branch_admin';

const PURPOSES = [
  { slug: 'fees', name: 'School fees', icon: 'users' },
  { slug: 'books', name: 'Books', icon: 'book' },
  { slug: 'lunch', name: 'Christmas lunch', icon: 'gift', hidden: true },
] as const satisfies Seed['categories'];
const BRANCHES = [
  { slug: 'yaba', name: 'Yaba', city: 'Yaba, Lagos' },
  { slug: 'ikeja', name: 'Ikeja', city: 'Ikeja, Lagos' },
];

async function running(
  page: Page,
  testInfo: TestInfo,
  { role = 'owner', ...seed }: Partial<Seed> & { role?: Role } = {},
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await redesignOn(page);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    name: 'Bright Steps',
    categories: PURPOSES,
    ...seed,
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? Object.values(seeded.branches)[0] : null,
      ],
    );
  return { ...who, userId, ...seeded };
}

const purposes = (organisationId: string) =>
  sql<{ slug: string; name: string; hidden: boolean; gone: boolean }>(
    `SELECT slug, name, hidden, archived_at IS NOT NULL AS gone FROM giving_categories
      WHERE organisation_id = $1 ORDER BY position, id`,
    [organisationId],
  );

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;

// sharp is the API's dependency (resolved from there), as in qr.spec.ts.
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};

/** What a phone's camera reads from the drawn sheet (sent as a PNG, at the size it prints). */
async function scan(canvas: Locator): Promise<string | undefined> {
  const png = await canvas.evaluate((element) =>
    (element as HTMLCanvasElement).toDataURL('image/png'),
  );
  const { data, info } = await sharp(
    Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'),
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

// ---------- what people give to ----------

test('a purpose is renamed, given another picture and hidden, and removing one keeps its gifts @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, categories } = await running(page, testInfo);
  await seedGift({
    organisationId,
    categoryId: categories.fees!,
    status: 'successful',
  });
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await expect(
    at.getByText('2 of 6 showing on Giving Free.', { exact: false }),
  ).toBeVisible();
  await expect(
    at.getByRole('button', { name: /^Christmas lunch/ }),
  ).toContainText('Hidden');
  await reads(page);

  await at.getByRole('button', { name: 'Books' }).click();
  const books = sheet(page, 'Books');
  await expect(books.getByRole('radio', { name: 'Book' })).toBeChecked();
  // Verified: its address is settled, so it isn't asked for.
  await expect(books.getByLabel('Address')).toHaveCount(0);
  await reads(page);
  await books.getByLabel('Name').fill('Reading books');
  await books.getByRole('radio', { name: 'Star' }).check({ force: true });
  await books.getByRole('switch', { name: 'Show it to people' }).click();
  await books.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'Saved')).toBeVisible();
  await expect(books).toHaveCount(0);
  await expect(
    at.getByRole('button', { name: /^Reading books/ }),
  ).toContainText('Hidden');
  await expect
    .poll(async () => (await purposes(organisationId))[1])
    .toMatchObject({ name: 'Reading books', hidden: true });

  // It had a gift: it leaves the list, and its record stays.
  await at.getByRole('button', { name: 'School fees' }).click();
  await sheet(page, 'School fees')
    .getByRole('button', { name: 'Remove it' })
    .click();
  const ask = sheet(page, 'Remove School fees?');
  await expect(ask).toContainText('Any gifts to it stay in your records');
  await ask.getByRole('button', { name: 'Remove it' }).click();
  await expect(toast(page, 'Removed')).toBeVisible();
  const old = at.getByRole('region', { name: 'Not used any more' });
  await expect(old).toContainText('School fees');
  await old.getByRole('button', { name: 'Delete School fees' }).click();
  await sheet(page, 'Delete School fees?')
    .getByRole('button', { name: 'Delete it' })
    .click();
  await expect(
    toast(page, 'It has gifts, so it stays in your records'),
  ).toBeVisible();
  await expect(old).toContainText('School fees');

  // It never had one: it is gone.
  await at.getByRole('button', { name: /^Christmas lunch/ }).click();
  await sheet(page, 'Christmas lunch')
    .getByRole('button', { name: 'Remove it' })
    .click();
  await sheet(page, 'Remove Christmas lunch?')
    .getByRole('button', { name: 'Remove it' })
    .click();
  await expect(at.getByText('Christmas lunch')).toHaveCount(0);
  await expect
    .poll(async () => (await purposes(organisationId)).map((p) => p.gone))
    .toEqual([true, false]);
});

test('a purpose is added at one branch, and an address already used is refused beside it', async ({
  page,
}, testInfo) => {
  const { organisationId, branches } = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await at.getByRole('button', { name: 'Add a purpose' }).click();
  const add = sheet(page, 'Add a purpose');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(
    add.getByText('Enter a name, up to 40 characters.'),
  ).toBeVisible();
  await add.getByLabel('Name').fill('Reading room');
  await expect(add.getByLabel('Address')).toHaveValue('reading-room');
  await add.getByLabel('Address').fill('books');
  await add.getByLabel('Where it shows').selectOption('Only at Yaba');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(add.getByText('You already use that address.')).toBeVisible();
  await expect(add.getByLabel('Address')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await reads(page);
  await add.getByLabel('Address').fill('reading-room');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(toast(page, 'Added')).toBeVisible();
  await expect(at.getByRole('button', { name: /^Reading room/ })).toContainText(
    'Only at Yaba',
  );
  const [row] = await sql<{ branch_id: string }>(
    `SELECT branch_id FROM giving_categories WHERE organisation_id = $1 AND slug = 'reading-room'`,
    [organisationId],
  );
  expect(row!.branch_id).toBe(branches.yaba);
});

test('the order is changed from the keyboard, and the button keeps the focus', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await at.getByRole('button', { name: 'Reorder' }).click();
  await expect(
    at.getByRole('button', { name: 'Move School fees up' }),
  ).toBeDisabled();
  const down = at.getByRole('button', { name: 'Move School fees down' });
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(toast(page, 'Saved')).toBeVisible();
  await expect(down).toBeFocused();
  await reads(page);
  await page.keyboard.press('Enter');
  // Last now: the only way left is up.
  await expect(down).toBeDisabled();
  await expect(
    at.getByRole('button', { name: 'Move School fees up' }),
  ).toBeFocused();
  await expect
    .poll(async () => (await purposes(organisationId)).map((p) => p.slug))
    .toEqual(['books', 'lunch', 'fees']);
  await at.getByRole('button', { name: 'Done' }).click();
  await expect(at.getByRole('button', { name: /^Books/ })).toBeVisible();
});

test('Giving Free is full: adding says what to do, and so does showing one more', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, {
    categories: [
      ...['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((name) => ({
        slug: name.toLowerCase(),
        name,
        icon: 'heart' as const,
      })),
      { slug: 'seven', name: 'Seven', icon: 'star', hidden: true },
    ],
  });
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await at.getByRole('button', { name: 'Add a purpose' }).click();
  const full = sheet(page, 'Giving Free shows 6');
  await expect(full).toContainText('Hide or remove one first');
  await expect(
    full.getByRole('link', { name: 'See Giving Pro' }),
  ).toBeVisible();
  await reads(page);
  await full.getByRole('button', { name: 'Not now' }).click();
  await at.getByRole('button', { name: /^Seven/ }).click();
  const seven = sheet(page, 'Seven');
  await seven.getByRole('switch', { name: 'Show it to people' }).click();
  await seven.getByRole('button', { name: 'Save' }).click();
  await expect(seven.getByRole('alert').last()).toContainText(
    'Giving Free shows 6.',
  );
});

test('a branch admin looks after only their branch’s purposes, and its codes', async ({
  page,
}, testInfo) => {
  const { slug } = await running(page, testInfo, {
    role: 'branch_admin',
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
    categories: [
      ...PURPOSES,
      { slug: 'reading', name: 'Reading room', icon: 'leaf', branch: 'yaba' },
    ],
  });
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await expect(
    at.getByText('People giving at Yaba choose one of these.'),
  ).toBeVisible();
  await expect(
    at
      .getByRole('region', { name: 'Only at Yaba' })
      .getByRole('button', { name: 'Reading room' }),
  ).toBeVisible();
  const every = at.getByRole('region', { name: 'At every branch' });
  await expect(every).toContainText('School fees');
  await expect(every.getByRole('button')).toHaveCount(0);
  await expect(at.getByText('Christmas lunch')).toHaveCount(0);
  await expect(at.getByRole('button', { name: 'Reorder' })).toHaveCount(0);
  await reads(page);
  await page.goto('/dashboard/giving#codes');
  const codes = part(page, 'Codes');
  await expect(codes.getByRole('heading', { name: 'Yaba' })).toBeVisible();
  await expect(codes.getByLabel('Codes for')).toHaveCount(0);
  await expect(codes).toContainText(`/give/${slug}/yaba`);
  await expect(
    codes.getByRole('link', { name: 'Print them all' }),
  ).toBeVisible();
});

// ---------- branches ----------

test('branches: added, edited, closed for good, and turned off for givers @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, slug } = await running(page, testInfo, {
    plan: 'pro',
  });
  await page.goto('/dashboard/giving#branches');
  const at = part(page, 'Branches');
  await expect(at.getByText('No branches yet')).toBeVisible();
  await reads(page);
  await at.getByRole('button', { name: 'Add a branch' }).click();
  const add = sheet(page, 'Add a branch');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(
    add.getByText('Enter a name, up to 60 characters.'),
  ).toBeVisible();
  await expect(
    add.getByText('Enter a city, up to 60 characters.'),
  ).toBeVisible();
  await add.getByLabel('Name').fill('Yaba');
  await add.getByLabel('City').fill('Lagos');
  await expect(add.getByLabel('Address')).toHaveValue('yaba');
  await reads(page);
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(toast(page, 'Added')).toBeVisible();

  const choose = at.getByRole('switch', { name: 'People choose a branch' });
  await expect(choose).not.toBeChecked();
  await choose.click();
  await expect(choose).toBeChecked();
  await expect
    .poll(async () => {
      const [row] = await sql<{ branches_on: boolean }>(
        `SELECT branches_on FROM giving_organisations WHERE id = $1`,
        [organisationId],
      );
      return row!.branches_on;
    })
    .toBe(true);

  await at.getByRole('button', { name: /^Yaba/ }).click();
  const yaba = sheet(page, 'Yaba');
  await expect(yaba).toContainText(`/give/${slug}/yaba`);
  await yaba.getByLabel('City').fill('Yaba, Lagos');
  await yaba.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page, 'Saved')).toBeVisible();
  await expect(at.getByRole('button', { name: /^Yaba/ })).toContainText(
    'Yaba, Lagos',
  );
  await reads(page);

  await at.getByRole('button', { name: /^Yaba/ }).click();
  await yaba.getByRole('button', { name: 'Close this branch' }).click();
  const ask = sheet(page, 'Close Yaba?');
  await expect(ask).toContainText('You can’t open it again.');
  await ask.getByRole('button', { name: 'Keep it open' }).click();
  await expect(ask).toHaveCount(0);
  await at.getByRole('button', { name: /^Yaba/ }).click();
  await yaba.getByRole('button', { name: 'Close this branch' }).click();
  await ask.getByRole('button', { name: 'Close it' }).click();
  await expect(toast(page, 'Yaba is closed')).toBeVisible();
  await expect(at.getByRole('region', { name: 'Closed' })).toContainText(
    'Its page and codes open your main page',
  );
  await expect(at.getByRole('button', { name: /^Yaba/ })).toHaveCount(0);
});

test('on Giving Free, branches say what Giving Pro adds; only the owner is sent to it', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, { role: 'hq_admin' });
  await page.goto('/dashboard/giving#branches');
  const at = part(page, 'Branches');
  await expect(at.getByText('Branches come with Giving Pro')).toBeVisible();
  await expect(
    at.getByText('Only the owner can get Giving Pro.'),
  ).toBeVisible();
  await expect(at.getByRole('link', { name: 'See Giving Pro' })).toHaveCount(0);
  await reads(page);
});

// ---------- codes ----------

test('codes: the whole organisation first, then a branch, and one purpose in a sheet @mobile', async ({
  page,
}, testInfo) => {
  const { slug } = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  await page.goto('/dashboard/giving#codes');
  const at = part(page, 'Codes');
  await expect(at.getByRole('link', { name: 'Print all 9' })).toHaveAttribute(
    'href',
    /\/dashboard\/giving\/codes\/print\?org=/,
  );
  await expect(at.getByText('People choose what to give to.')).toBeVisible();
  await reads(page);
  const saved = page.waitForEvent('download');
  await at.getByRole('button', { name: /^Download/ }).click();
  expect((await saved).suggestedFilename()).toBe(`tipme-give-${slug}.png`);
  await expect(toast(page, 'Code saved')).toBeVisible();

  await at.getByLabel('Codes for').selectOption('Yaba');
  await expect(at.getByRole('heading', { name: 'Yaba' })).toBeVisible();
  await at.getByRole('button', { name: 'Books' }).click();
  const books = sheet(page, 'Books');
  await expect(books).toContainText('At Yaba');
  await expect(books).toContainText(`/give/${slug}/yaba/books`);
  await expect(
    books.getByRole('img', { name: 'Code for Yaba, Books' }),
  ).toBeVisible();
  await reads(page);
  await expect(books.getByRole('link', { name: 'Print' })).toHaveAttribute(
    'href',
    new RegExp(`code=${encodeURIComponent(`/give/${slug}/yaba/books`)}`),
  );
});

test('before TipMe verifies them, codes say so and lead to sending the details', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, { status: 'pending' });
  await page.goto('/dashboard/giving#codes');
  const at = part(page, 'Codes');
  await expect(
    at.getByText('Your codes come once TipMe verifies you'),
  ).toBeVisible();
  await reads(page);
  await at.getByRole('link', { name: 'Send your details' }).click();
  await expect(page).toHaveURL(/#verification$/);
});

test('printing: one page for each code, in two sizes and colours, or just one', async ({
  page,
}, testInfo) => {
  const { organisationId, slug } = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [BRANCHES[0]!],
  });
  await page.goto(`/dashboard/giving/codes/print?org=${organisationId}`);
  const at = main(page);
  await expect(
    at.getByRole('heading', { name: 'Print your codes' }),
  ).toBeVisible();
  const sheets = at.getByRole('list').getByRole('img');
  await expect(sheets).toHaveCount(6);
  await expect(sheets.nth(5)).toHaveAccessibleName(/^Sign for Yaba, Books/);
  await expect(at.getByRole('button', { name: 'Print 6 pages' })).toBeEnabled();
  await reads(page);
  await expect
    .poll(() => scan(sheets.nth(5)))
    .toMatch(new RegExp(`/give/${slug}/yaba/books\\?src=qr$`));
  await at.getByRole('button', { name: 'Purple' }).click();
  await expect
    .poll(() => scan(sheets.nth(0)))
    .toMatch(new RegExp(`/give/${slug}\\?src=qr$`));
  expect(await printedPages(page)).toEqual(Array(6).fill(PAPER.A5));
  expect(await sideGaps(at.getByRole('list').locator('canvas'))).toEqual(
    Array(6).fill([0, 0]),
  );
  await at.getByRole('radio', { name: /Table card/ }).check();
  expect(await printedPages(page)).toEqual(Array(6).fill(PAPER.A6));

  await page.goto(
    `/dashboard/giving/codes/print?${new URLSearchParams({ org: organisationId, code: `/give/${slug}/books` })}`,
  );
  await expect(sheets).toHaveCount(1);
  await expect(at.getByRole('button', { name: 'Print 1 page' })).toBeVisible();
  await at.getByRole('link', { name: 'Print all 6 instead' }).click();
  await expect(sheets).toHaveCount(6);
  await at.getByRole('link', { name: 'Codes' }).click();
  await expect(part(page, 'Codes')).toBeVisible();
});

// ---------- people ----------

test('people: who can withdraw, removing someone, and cancelling an invitation @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, userId, branches } = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  await seedPerson(organisationId, { name: 'Kemi Adebisi', role: 'hq_admin' });
  await seedPerson(organisationId, {
    name: 'Chioma Eze',
    role: 'branch_admin',
    branchId: branches.yaba,
  });
  await seedPerson(organisationId, {
    name: 'Musa Garba',
    role: 'finance',
    paused: true,
  });
  await sql(
    `INSERT INTO giving_invitations (id, organisation_id, role, target, email_lower, code_sha256, invited_by, expires_at)
     VALUES (gen_random_uuid(), $1, 'viewer', 'email', 'ngozi@example.com', $3, $2, now() + interval '3 days')`,
    [organisationId, userId, `code-${organisationId}`],
  );
  await page.goto('/dashboard/giving#people');
  const at = part(page, 'People');
  await expect(at.getByRole('button', { name: /^Chioma Eze/ })).toContainText(
    'Branch admin at Yaba',
  );
  await expect(
    at.getByRole('region', { name: 'Can’t get in now' }),
  ).toContainText('Musa Garba');
  await expect(
    at.getByRole('region', { name: 'Waiting to join' }),
  ).toContainText(/ngozi@example\.com\s*Viewer\. Works until \d+ [A-Z]/);
  await reads(page);

  await at.getByRole('button', { name: /^Kemi Adebisi/ }).click();
  const kemi = sheet(page, 'Kemi Adebisi');
  const may = kemi.getByRole('switch', { name: 'Can withdraw' });
  await expect(may).not.toBeChecked();
  await may.click();
  await expect(may).toBeChecked();
  await expect(toast(page, 'Saved')).toBeAttached();
  await reads(page);
  await kemi.getByRole('button', { name: 'Close' }).click();
  await expect(at.getByRole('button', { name: /^Kemi Adebisi/ })).toContainText(
    'HQ admin, can withdraw',
  );

  await at.getByRole('button', { name: /^Chioma Eze/ }).click();
  await sheet(page, 'Chioma Eze')
    .getByRole('button', { name: 'Remove' })
    .click();
  const ask = sheet(page, 'Remove Chioma Eze?');
  await expect(ask).toContainText('They can’t open Bright Steps any more.');
  await ask.getByRole('button', { name: 'Remove them' }).click();
  await expect(toast(page, 'Removed')).toBeVisible();
  await expect(at.getByText('Chioma Eze')).toHaveCount(0);

  await at.getByRole('button', { name: /^Cancel.*ngozi/ }).click();
  await sheet(page, 'Cancel this invitation?')
    .getByRole('button', { name: 'Cancel it' })
    .click();
  await expect(toast(page, 'Invitation cancelled')).toBeVisible();
  await expect(at.getByText('ngozi@example.com')).toHaveCount(0);
});

test('inviting by email, then for a branch by a link shown once', async ({
  page,
}, testInfo) => {
  const { organisationId, branches } = await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  await page.goto('/dashboard/giving#people');
  const at = part(page, 'People');
  await at.getByRole('button', { name: 'Invite someone' }).click();
  const invite = sheet(page, 'Invite someone');
  await expect(invite.getByRole('radio')).toHaveCount(4);
  await invite.getByLabel('Their email').fill('ngozi@');
  await invite.getByRole('button', { name: 'Send invitation' }).click();
  await expect(
    invite.getByText('Enter an email, like name@example.com.'),
  ).toBeVisible();
  await reads(page);
  await invite.getByRole('radio', { name: /^Viewer/ }).check();
  await invite.getByLabel('Their email').fill('ngozi@example.com');
  await invite.getByRole('button', { name: 'Send invitation' }).click();
  const sent = sheet(page, 'Invitation sent');
  await expect(sent).toContainText('ngozi@example.com has 7 days to answer.');
  const another = sent.getByRole('button', { name: 'Invite someone else' });
  await expect(another).toBeFocused();
  await another.click();
  await expect(invite.getByRole('radio', { name: /^Viewer/ })).toBeFocused();

  await invite.getByRole('radio', { name: /^Branch admin/ }).check();
  await invite.getByRole('button', { name: 'Link', exact: true }).click();
  await invite.getByRole('button', { name: 'Make a link' }).click();
  await expect(invite.getByText('Choose a branch.')).toBeVisible();
  await invite.getByLabel('Which branch').selectOption('Ikeja');
  // Reading the list again fails: the link is shown only once, so it stays.
  await page.route('**/v1/me/giving/organisations/*/admins', (route) =>
    route.abort(),
  );
  const read = page.waitForRequest('**/v1/me/giving/organisations/*/admins');
  await invite.getByRole('button', { name: 'Make a link' }).click();
  await read;
  const link = sheet(page, 'Your link is ready');
  await expect(link).toContainText(/\/dashboard\/giving#join=/);
  await expect(link.getByRole('button', { name: 'Share' })).toBeFocused();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('no')) },
    }),
  );
  await link.getByRole('button', { name: 'Copy link' }).click();
  await expect(link.getByRole('status')).toHaveText(
    'We couldn’t copy it. Please try again.',
  );
  await page.unroute('**/v1/me/giving/organisations/*/admins');
  await reads(page);
  await link.getByRole('button', { name: 'Close' }).click();
  // The part is read again when it is opened again.
  await page.goto('/dashboard/giving#branches');
  await expect(part(page, 'Branches').getByText('Ikeja').first()).toBeVisible();
  await page.goto('/dashboard/giving#people');
  const waiting = at.getByRole('region', { name: 'Waiting to join' });
  await expect(waiting).toContainText('A link you made');
  await expect(waiting).toContainText('Branch admin at Ikeja');
  const rows = await sql<{ role: string; branch_id: string | null }>(
    `SELECT role, branch_id FROM giving_invitations WHERE organisation_id = $1 ORDER BY role`,
    [organisationId],
  );
  expect(rows).toEqual([
    { role: 'branch_admin', branch_id: branches.ikeja },
    { role: 'viewer', branch_id: null },
  ]);
});

test('a link made as they leave, or left on screen, is there on the way back', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const INVITE = '**/v1/me/giving/organisations/*/invitations';
  await page.route(INVITE, async (route) => {
    if (route.request().method() === 'POST') await held;
    return route.continue();
  });
  const hash = (to: string) =>
    page.evaluate((next) => {
      location.hash = next;
    }, to);
  await page.goto('/dashboard/giving#people');
  const at = part(page, 'People');
  await at.getByRole('button', { name: 'Invite someone' }).click();
  const invite = sheet(page, 'Invite someone');
  await invite.getByRole('button', { name: 'Link', exact: true }).click();
  const answer = page.waitForResponse(
    (response) =>
      response.url().endsWith('/invitations') &&
      response.request().method() === 'POST',
  );
  await invite.getByRole('button', { name: 'Make a link' }).click();
  // Back while it is being made: nothing opens over the other part.
  await hash('details');
  await expect(part(page, 'Details')).toBeVisible();
  release();
  await answer;
  const link = sheet(page, 'Your link is ready');
  await expect(link).toHaveCount(0);
  await hash('people');
  await expect(link).toContainText(/\/dashboard\/giving#join=/);
  const shown = await link.locator('.dr-biz__url').textContent();
  await hash('details');
  await expect(part(page, 'Details')).toBeVisible();
  await expect(link).toHaveCount(0);
  await hash('people');
  await expect(link.locator('.dr-biz__url')).toHaveText(shown!);
  await link.getByRole('button', { name: 'Close' }).click();
  await hash('details');
  await hash('people');
  await expect(
    at.getByRole('region', { name: 'Waiting to join' }),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
});

test('Giving Free covers one HQ admin: the next invitation says what to do', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  await page.goto('/dashboard/giving#people');
  const at = part(page, 'People');
  await at.getByRole('button', { name: 'Invite someone' }).click();
  const invite = sheet(page, 'Invite someone');
  await expect(invite.getByRole('radio')).toHaveCount(1);
  await expect(
    invite.getByText('Giving Pro adds Branch admin, Finance and Viewer.'),
  ).toBeVisible();
  await invite.getByRole('button', { name: 'Close' }).click();
  await seedPerson(organisationId, { name: 'Kemi Adebisi', role: 'hq_admin' });
  await page.reload();
  await at.getByRole('button', { name: 'Invite someone' }).click();
  await expect(sheet(page, 'Giving Free covers one HQ admin')).toContainText(
    'Remove them or cancel an invitation first',
  );
});

test('branches kept but not in use: nobody is invited or added to one', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, { plan: 'pro', branches: BRANCHES });
  await page.goto('/dashboard/giving#people');
  await part(page, 'People')
    .getByRole('button', { name: 'Invite someone' })
    .click();
  const invite = sheet(page, 'Invite someone');
  await invite.getByRole('radio', { name: /^Branch admin/ }).check();
  await expect(
    invite.getByText('Turn on “People choose a branch” in Branches first.'),
  ).toBeVisible();
  await reads(page);
});

test('a branch admin whose branch isn’t open to givers can’t add a purpose', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, {
    role: 'branch_admin',
    plan: 'pro',
    branches: BRANCHES,
  });
  await page.goto('/dashboard/giving#cats');
  const at = part(page, 'What people give to');
  await expect(
    at.getByText('Your branch isn’t open to people who give', { exact: false }),
  ).toBeVisible();
  await expect(at.getByRole('button', { name: 'Add a purpose' })).toHaveCount(
    0,
  );
});

test('a hidden purpose of a closed branch says why it can’t be shown', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [BRANCHES[0]!, { ...BRANCHES[1]!, closed: true }],
    categories: [
      PURPOSES[0],
      {
        slug: 'reading',
        name: 'Reading room',
        icon: 'leaf',
        branch: 'ikeja',
        hidden: true,
      },
    ],
  });
  await page.goto('/dashboard/giving#cats');
  await part(page, 'What people give to')
    .getByRole('button', { name: /^Reading room/ })
    .click();
  const room = sheet(page, 'Reading room');
  await room.getByRole('switch', { name: 'Show it to people' }).click();
  await room.getByRole('button', { name: 'Save' }).click();
  await expect(
    room.getByText(
      'Its branch isn’t open to people who give, so it can’t be shown.',
    ),
  ).toBeVisible();
});

// ---------- all four ----------

test('a list already on screen stays when reading it again fails', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  const lists = [
    ['cats', 'What people give to', 'School fees', 'categories'],
    ['branches', 'Branches', 'Ikeja', 'branches'],
    ['people', 'People', 'Owner', 'admins'],
  ] as const;
  for (const [hash, name, seen] of lists) {
    await page.goto(`/dashboard/giving#${hash}`);
    await expect(part(page, name).getByText(seen).first()).toBeVisible();
  }
  for (const [hash, name, seen, path] of lists) {
    const url = `**/v1/me/giving/organisations/*/${path}`;
    await page.route(url, (route) => route.abort());
    const failed = page.waitForEvent('requestfailed');
    await page.goto(`/dashboard/giving#${hash}`);
    await failed;
    await page.waitForTimeout(300);
    await expect(part(page, name).getByText(seen).first()).toBeVisible();
    await expect(part(page, name).getByText('didn’t load')).toHaveCount(0);
    await page.unroute(url);
  }
});

test('an answer that comes after they went back opens nothing', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  await page.goto('/dashboard/giving');
  const here = main(page).getByRole('link', { name: /^What people give to/ });
  await here.click();
  let release: () => void = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(
    '**/v1/me/giving/organisations/*/categories',
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await held;
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: 'GIVING_CATEGORY_LIMIT',
            message: 'x',
            reference: 'r',
          },
        },
      });
    },
  );
  await part(page, 'What people give to')
    .getByRole('button', { name: 'Add a purpose' })
    .click();
  const add = sheet(page, 'Add a purpose');
  await add.getByLabel('Name').fill('Transport');
  await add.getByRole('button', { name: 'Add it' }).click();
  await page.goBack();
  await page.goto('/dashboard/giving#branches');
  await expect(part(page, 'Branches')).toBeVisible();
  const answered = page.waitForResponse(
    (response) => response.request().method() === 'POST',
  );
  release();
  await answered;
  await page.waitForTimeout(300);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await part(page, 'Branches')
    .getByRole('link', { name: 'See Giving Pro' })
    .click({ timeout: 5000 });
});

test('paused by TipMe: everything can be seen, and only people can be stopped', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, {
    status: 'suspended',
    plan: 'pro',
    branchesOn: true,
    branches: BRANCHES,
  });
  for (const [hash, name, seen] of [
    ['cats', 'What people give to', 'School fees'],
    ['branches', 'Branches', 'Ikeja'],
  ] as const) {
    await page.goto(`/dashboard/giving#${hash}`);
    const at = part(page, name);
    await expect(at.getByText(seen).first()).toBeVisible();
    await expect(
      at.getByText(/while TipMe has paused Bright Steps/),
    ).toBeVisible();
    await expect(at.getByRole('button')).toHaveCount(0);
    await expect(at.getByRole('switch', { disabled: false })).toHaveCount(0);
    await reads(page);
  }
  // Nobody new, but someone can still be stopped, as the API has it.
  await seedPerson(organisationId, { name: 'Kemi Adebisi', role: 'hq_admin' });
  await page.goto('/dashboard/giving#people');
  const people = part(page, 'People');
  await expect(
    people.getByText(
      'You can’t invite people while TipMe has paused Bright Steps.',
    ),
  ).toBeVisible();
  await expect(
    people.getByRole('button', { name: 'Invite someone' }),
  ).toHaveCount(0);
  await people.getByRole('button', { name: /^Kemi Adebisi/ }).click();
  await sheet(page, 'Kemi Adebisi')
    .getByRole('button', { name: 'Remove' })
    .click();
  await sheet(page, 'Remove Kemi Adebisi?')
    .getByRole('button', { name: 'Remove them' })
    .click();
  await expect(people.getByText('Kemi Adebisi')).toHaveCount(0);
  await page.goto('/dashboard/giving#codes');
  await expect(
    part(page, 'Codes').getByText('No codes while you’re paused'),
  ).toBeVisible();
  await page.goto(`/dashboard/giving/codes/print?org=${organisationId}`);
  await expect(
    main(page).getByText('No codes while you’re paused'),
  ).toBeVisible();
});

test('a read that fails says so and tries again; the longest names fit the narrowest phone', async ({
  page,
}, testInfo) => {
  const long = 'Thanksgiving for everything done in 2026';
  await running(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    slug: `living-waters-${Date.now().toString(36)}`.slice(0, 30),
    name: 'Living Waters Assembly, Ikorodu, and All Its Outreach Fellowships',
    branches: [
      {
        slug: 'ikorodu',
        name: 'Ikorodu and every town along the Lagos to Sagamu road',
      },
    ],
    categories: [
      { slug: 'thanks', name: long, icon: 'sun' },
      { slug: 'word', name: 'W'.repeat(40), icon: 'star' },
    ],
  });
  await page.setViewportSize({ width: 320, height: 640 });
  let fail = true;
  await page.route('**/v1/me/giving/organisations/*/categories', (route) =>
    fail ? route.fulfill({ status: 503, json: {} }) : route.continue(),
  );
  for (const [hash, name] of [
    ['cats', 'What people give to'],
    ['codes', 'Codes'],
  ] as const) {
    fail = true;
    await page.goto(`/dashboard/giving#${hash}`);
    const at = part(page, name);
    await expect(at.getByRole('alert')).toContainText('didn’t load');
    fail = false;
    await at.getByRole('button', { name: 'Try again' }).click();
    await expect(at.getByRole('button', { name: long })).toBeVisible();
    await reads(page);
    await at.getByRole('button', { name: long }).click();
    await expect(sheet(page, long)).toBeVisible();
    await reads(page);
    await sheet(page, long).getByRole('button', { name: 'Close' }).click();
  }
  for (const hash of ['branches', 'people']) {
    await page.goto(`/dashboard/giving#${hash}`);
    await reads(page);
  }
});
