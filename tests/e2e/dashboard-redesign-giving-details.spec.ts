import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import {
  contrast,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// Details, the look of the giving page, what people are asked and how gifts reach you, in the
// redesigned Giving (batch 10, approved 27 Dec 2026). On our own API and real organisations, except
// the account with the payment partner, which is stood in for: nothing here moves money. Names are
// made up.

test.slow();

const main = (page: Page) => page.locator('main.dr');
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};
const details = (page: Page) =>
  main(page).getByRole('region', { name: 'Details', exact: true });
const toast = (page: Page, words: string) =>
  main(page).getByRole('status').filter({ hasText: words });

type Seed = NonNullable<Parameters<typeof seedOrganisation>[0]>;

async function running(
  page: Page,
  testInfo: TestInfo,
  {
    role = 'owner',
    ...seed
  }: Partial<Seed> & { role?: 'owner' | 'hq_admin' } = {},
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await redesignOn(page);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    name: 'Bright Steps',
    ...seed,
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role)
       VALUES (gen_random_uuid(), $1, $2, $3)`,
      [seeded.organisationId, userId, role],
    );
  return { ...who, userId, ...seeded };
}

const stored = async (organisationId: string) => {
  const [row] = await sql<Record<string, unknown>>(
    `SELECT name, description, contact_email, ask_name, other_asks_purpose, weekly_summary,
       quick_picks_minor::text[] AS picks, studio_style, studio_accent
     FROM giving_organisations WHERE id = $1`,
    [organisationId],
  );
  return row!;
};

type MakeImage = (options: {
  create: {
    width: number;
    height: number;
    channels: 3;
    background: { r: number; g: number; b: number };
  };
}) => { png(): { toBuffer(): Promise<Buffer> } };
const sharp = createRequire(resolve('apps/api/package.json'))(
  'sharp',
) as MakeImage;
const picture = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 232, g: 135, b: 90 },
    },
  })
    .png()
    .toBuffer();

async function choose(page: Page, button: Locator, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (
    await chooser
  ).setFiles({ name: 'picture.png', mimeType: 'image/png', buffer });
}

// ---------- details ----------

test('verified: what TipMe checked shows as lines, and the words and contact are saved @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, slug } = await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  await expect(at.getByText('Verified by TipMe')).toBeVisible();
  await expect(
    at.getByRole('link', { name: /^The look of your page/ }),
  ).toContainText('Classic');
  await expect(
    at.getByRole('link', { name: /^What people are asked/ }),
  ).toContainText('Their name, amounts to tap');
  // Lines, not boxes that can't be typed in.
  await expect(at.getByText(`/give/${slug}`)).toBeVisible();
  await expect(at.getByLabel('Address on TipMe')).toHaveCount(0);
  await expect(at.getByLabel('Kind of organisation')).toHaveCount(0);
  await expect(at.getByRole('link', { name: 'Ask TipMe' })).toHaveAttribute(
    'href',
    '/dashboard/help',
  );
  await expect(at.getByText('People who give don’t see this.')).toBeVisible();
  await reads(page);

  const about = at.getByLabel('About, if you like');
  const email = at.getByLabel('Email', { exact: true });
  await about.fill('We keep children in school.');
  await email.fill('hello@');
  await at.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    at.getByText('Enter an email, like name@example.com.'),
  ).toBeVisible();
  await expect(email).toBeFocused();
  await expect(about).toHaveValue('We keep children in school.');
  await reads(page);

  await email.fill('hello@brightsteps.example');
  await at.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(toast(page, 'Saved')).toBeVisible();
  await expect(
    at.getByText('Enter an email, like name@example.com.'),
  ).toHaveCount(0);
  expect(await stored(organisationId)).toMatchObject({
    description: 'We keep children in school.',
    contact_email: 'hello@brightsteps.example',
  });

  // It didn't go: said beside the button, with everything typed still there.
  await page.route('**/v1/me/giving/organisations/*', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
  );
  await about.fill('Something longer.');
  await at.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    at.getByRole('alert').filter({ hasText: 'We couldn’t save it.' }),
  ).toBeVisible();
  await expect(about).toHaveValue('Something longer.');
});

test('before it is verified the owner changes the name, address and kind; an HQ admin is told who can', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo, {
    status: 'pending',
  });
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  const name = at.getByRole('group', { name: 'Your organisation' });
  await expect(name.getByLabel('Name', { exact: true })).toHaveValue(
    'Bright Steps',
  );
  await expect(
    at.getByText('You can change these until TipMe verifies you.'),
  ).toBeVisible();
  await name.getByLabel('Name', { exact: true }).fill('');
  await at.getByLabel('Address on TipMe').fill('B');
  await at.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    at.getByText('Enter a name, up to 80 characters.'),
  ).toBeVisible();
  await expect(
    at.getByText('Use 3 to 40 small letters, numbers and hyphens.'),
  ).toBeVisible();
  await expect(name.getByLabel('Name', { exact: true })).toBeFocused();
  await reads(page);
  // Nothing reaches it before it is verified, so there is no way to say.
  await expect(at.getByText('How gifts reach you')).toHaveCount(0);

  await sql(
    `UPDATE giving_admins SET role = 'hq_admin' WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  );
  await page.reload();
  await expect(at.getByText('Only the owner can change these.')).toBeVisible();
  await expect(at.getByLabel('Address on TipMe')).toHaveCount(0);
  await at.getByLabel('About, if you like').fill('From the HQ admin.');
  await at.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(toast(page, 'Saved')).toBeVisible();
  expect((await stored(organisationId)).description).toBe('From the HQ admin.');
});

test('a logo and a cover are added without losing what was being typed @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  const about = at.getByLabel('About, if you like');
  await about.fill('Half a sentence');

  await at.getByRole('button', { name: 'Add a logo' }).click();
  const logo = page.getByRole('dialog', { name: 'Your logo' });
  await expect(
    logo.getByText(
      'TipMe removes hidden details, such as where it was taken.',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expectAccessible(page);
  await choose(
    page,
    logo.getByRole('button', { name: 'Choose a logo' }),
    Buffer.concat([await picture(600, 600), Buffer.alloc(5 * 1024 * 1024 + 1)]),
  );
  await logo.getByRole('button', { name: 'Cancel' }).click();
  await choose(
    page,
    logo.getByRole('button', { name: 'Choose a logo' }),
    await picture(600, 600),
  );
  await expectAccessible(page);
  await logo.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(logo).toHaveCount(0);
  await expect(toast(page, 'Logo saved')).toBeVisible();
  await expect(at.getByRole('button', { name: 'Change logo' })).toBeVisible();
  await expect(about).toHaveValue('Half a sentence');

  await at.getByRole('button', { name: 'Add a cover' }).click();
  const cover = page.getByRole('dialog', { name: 'Your cover' });
  await choose(
    page,
    cover.getByRole('button', { name: 'Upload a cover' }),
    await picture(1600, 900),
  );
  await cover.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(cover).toHaveCount(0);
  await expect(at.getByRole('button', { name: 'Change cover' })).toBeVisible();
  await expect(at.locator('.dr-pics__cover img')).toBeVisible();
  await expect(about).toHaveValue('Half a sentence');
  await reads(page);
  const kinds = await sql<{ kind: string }>(
    `SELECT kind FROM giving_images WHERE organisation_id = $1 ORDER BY kind`,
    [organisationId],
  );
  expect([...new Set(kinds.map(({ kind }) => kind))]).toEqual([
    'cover',
    'logo',
  ]);
});

// ---------- the look of the page ----------

test('Giving Pro: the page changes with each tap, and is saved when they say @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'pro' });
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  await at.getByRole('link', { name: /^The look of your page/ }).click();
  const heading = main(page).getByRole('heading', {
    name: 'The look of your page',
  });
  await expect(heading).toBeFocused();
  const preview = at.getByTestId('giving-look-preview');
  await expect(preview).toHaveAttribute('data-look', 'classic');
  // Drawn as wide as a real phone and shrunk to fit, so no name breaks where a phone's wouldn't.
  expect(
    await preview.evaluate(
      (el) =>
        (el.querySelector('main, section, div') as HTMLElement).offsetWidth,
    ),
  ).toBeGreaterThanOrEqual(360);
  await expect(
    at.getByText('The top of your page, as people see it.'),
  ).toBeVisible();
  const save = at.getByRole('button', { name: 'Save look' });
  await expect(save).toBeDisabled();
  const styles = at.getByRole('radiogroup', { name: 'Style' });
  await expect(styles.getByRole('radio')).toHaveCount(11);
  await reads(page);

  await styles.getByRole('radio', { name: 'Journal' }).click();
  await expect(preview).toHaveAttribute('data-look', 'journal');
  await expect(at.getByText('A well-set magazine column.')).toBeVisible();
  const colours = at.getByRole('radiogroup', { name: 'Colour' });
  await expect(
    colours.getByRole('radio', { name: 'The style’s own' }),
  ).toBeChecked();
  await colours.getByRole('radio', { name: 'Violet' }).click();
  // Unsaved, it is still chosen after looking at Details.
  await main(page).getByRole('link', { name: 'Details' }).last().click();
  await expect(
    at.getByRole('link', { name: /^The look of your page/ }),
  ).toContainText('Classic');
  await at.getByRole('link', { name: /^The look of your page/ }).click();
  await expect(preview).toHaveAttribute('data-look', 'journal');

  await save.click();
  await expect(toast(page, 'Saved. Your page shows it now')).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(save).toBeFocused();
  expect(await stored(organisationId)).toMatchObject({
    studio_style: 'journal',
    studio_accent: 'violet',
  });
  await main(page).getByRole('link', { name: 'Details' }).last().click();
  await expect(
    at.getByRole('link', { name: /^The look of your page/ }),
  ).toContainText('Journal, violet');
});

test('Giving Free: any style can be looked at, and only Classic is theirs', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo);
  await page.goto('/dashboard/giving#look');
  const at = details(page);
  const preview = at.getByTestId('giving-look-preview');
  await at.getByRole('radio', { name: /^Journal/ }).click();
  await expect(preview).toHaveAttribute('data-look', 'journal');
  const slip = at
    .getByRole('status')
    .filter({ hasText: 'Journal comes with Giving Pro.' });
  await expect(slip).toContainText('You can look, but it won’t be saved.');
  await expect(at.getByRole('button', { name: 'Save look' })).toHaveCount(0);
  await expect(at.getByRole('radiogroup', { name: 'Colour' })).toHaveCount(0);
  await expect(at.getByText('Colours come with Giving Pro.')).toBeVisible();
  await reads(page);
  await slip.getByRole('link', { name: 'See Giving Pro' }).click();
  await expect(
    main(page).getByRole('region', { name: 'Plan', exact: true }),
  ).toBeVisible();

  // An HQ admin can't get it, so isn't sent there.
  await sql(
    `UPDATE giving_admins SET role = 'hq_admin' WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  );
  await page.goto('/dashboard/giving#look');
  await page.reload();
  await at.getByRole('radio', { name: /^Stage/ }).click();
  await expect(at.getByText('Stage comes with Giving Pro.')).toBeVisible();
  await expect(at.getByRole('link', { name: 'See Giving Pro' })).toHaveCount(0);
});

test('not verified yet: the page is drawn as it will be, and says when people see it', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, { status: 'pending' });
  await page.goto('/dashboard/giving#look');
  const at = details(page);
  await expect(
    at.getByText('People see it once TipMe verifies you.'),
  ).toBeVisible();
  const preview = at.getByTestId('giving-look-preview');
  await expect(preview).toContainText('Offering');
  await expect(preview).not.toContainText('Verified');
  // The longest name TipMe starts them with is on one line, as on a phone.
  const lines = await preview
    .getByText('Thanksgiving', { exact: true })
    .evaluate((name) => {
      const words = document.createRange();
      words.selectNodeContents(name);
      return words.getClientRects().length;
    });
  expect(lines).toBe(1);
});

// ---------- what people are asked ----------

test('a switch saves by itself, and never loses the amounts being typed @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'pro' });
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  await at.getByRole('link', { name: /^What people are asked/ }).click();
  await expect(
    main(page).getByRole('heading', { name: 'What people are asked' }),
  ).toBeFocused();
  const names = at.getByRole('switch', { name: 'Ask people their name' });
  const purpose = at.getByRole('switch', { name: 'Ask what a gift is for' });
  const weekly = at.getByRole('switch', {
    name: 'Summary by email each week',
  });
  await expect(names).not.toBeChecked();
  const summary = (await stored(organisationId)).weekly_summary;
  await expect(at.getByText('Each is at least ₦2,000.')).toBeVisible();
  await reads(page);

  const second = at.getByLabel('Second');
  await second.fill('7,000');
  await names.click();
  await purpose.click();
  await weekly.click();
  await expect(names).toBeChecked();
  await expect(toast(page, 'Saved')).toBeVisible();
  await expect
    .poll(async () => {
      const row = await stored(organisationId);
      return [row.ask_name, row.other_asks_purpose, row.weekly_summary];
    })
    .toEqual([true, true, !summary]);
  await expect(second).toHaveValue('7,000');

  // The amounts wait for their own button.
  expect((await stored(organisationId)).picks).toEqual([
    '200000',
    '500000',
    '1000000',
  ]);
  await at.getByLabel('First').fill('500');
  await at.getByLabel('Third').fill('ten thousand');
  await at.getByRole('button', { name: 'Save amounts' }).click();
  await expect(at.getByText('At least ₦2,000.', { exact: true })).toBeVisible();
  await expect(at.getByText('Use numbers, like 5,000.')).toBeVisible();
  await expect(at.getByLabel('First')).toBeFocused();
  await reads(page);
  await at.getByLabel('First').fill('2,500');
  await at.getByLabel('Third').fill('20,000');
  await at.getByRole('button', { name: 'Save amounts' }).click();
  await expect
    .poll(async () => (await stored(organisationId)).picks)
    .toEqual(['250000', '700000', '2000000']);
  await expect(at.getByText('Use numbers, like 5,000.')).toHaveCount(0);
});

test('a switch that didn’t save goes back and says so; two quick ones both land', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'pro' });
  await page.goto('/dashboard/giving#settings');
  const at = details(page);
  const names = at.getByRole('switch', { name: 'Ask people their name' });
  const purpose = at.getByRole('switch', { name: 'Ask what a gift is for' });
  await expect(names).not.toBeChecked();
  const one = '**/v1/me/giving/organisations/*';
  await page.route(one, (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
  );
  await names.click();
  await expect(
    at.getByRole('alert').filter({ hasText: 'We couldn’t save that.' }),
  ).toBeVisible();
  await expect(names).not.toBeChecked();
  await reads(page);
  await page.unroute(one);

  // On, then off, then the other: the first answer comes back last asked, and changes nothing.
  let release: () => void = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(one, async (route) => {
    if (route.request().method() === 'PATCH') await held;
    await route.fallback();
  });
  await names.click();
  await expect(names).toBeChecked();
  await names.click();
  await purpose.click();
  await expect(names).not.toBeChecked();
  await expect(purpose).toBeChecked();
  release();
  await expect
    .poll(async () => {
      const row = await stored(organisationId);
      return [row.ask_name, row.other_asks_purpose];
    })
    .toEqual([false, true]);
  await expect(names).not.toBeChecked();
  await expect(purpose).toBeChecked();
  await expect(at.getByText('We couldn’t save that.')).toHaveCount(0);
});

test('pressed twice, only the last press is spoken for; a late answer never puts old amounts back', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'pro' });
  const one = '**/v1/me/giving/organisations/*';
  await page.goto('/dashboard/giving#settings');
  const at = details(page);
  const names = at.getByRole('switch', { name: 'Ask people their name' });
  let presses = 0;
  let release: () => void = () => {};
  let held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(one, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    presses += 1;
    if (presses > 1) return route.fallback();
    await held;
    return route.abort();
  });
  await names.click();
  await names.click();
  const second = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  release();
  await second;
  expect(presses).toBe(2);
  await expect(names).not.toBeChecked();
  await expect(at.getByText('We couldn’t save that.')).toHaveCount(0);
  await page.unroute(one);

  // The switch is stored first and answers last, after the amounts were saved.
  held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(one, async (route) => {
    const sent = route.request();
    if (sent.method() !== 'PATCH' || !sent.postData()?.includes('askName'))
      return route.fallback();
    const response = await route.fetch();
    await held;
    return route.fulfill({ response });
  });
  await names.click();
  await expect
    .poll(async () => (await stored(organisationId)).ask_name)
    .toBe(true);
  const amount = at.getByLabel('Second');
  await amount.fill('7,000');
  await at.getByRole('button', { name: 'Save amounts' }).click();
  // Long enough for the amounts to go ahead of the switch, if they were going to.
  await page.waitForTimeout(1500);
  release();
  await expect
    .poll(async () => (await stored(organisationId)).picks)
    .toEqual(['200000', '700000', '1000000']);
  await expect(
    at.getByRole('button', { name: 'Save amounts' }),
  ).toHaveAttribute('aria-busy', 'false');
  await page.waitForTimeout(500);
  await expect(amount).toHaveValue('7,000');
  await expect(names).toBeChecked();
});

test('Giving Free: the weekly email comes with Pro', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  await page.goto('/dashboard/giving#settings');
  const at = details(page);
  await expect(at.getByRole('switch')).toHaveCount(2);
  await expect(at.getByText('Comes with Giving Pro')).toBeVisible();
  await expect(
    at.getByRole('link', { name: 'See Giving Pro' }),
  ).toHaveAttribute('href', '#plan');
  await reads(page);
});

// ---------- how gifts reach you ----------

type Account = 'none' | 'setting_up' | 'needs_action' | 'ready';
type Now = { route: 'direct' | 'collect'; account: Account | null };

/** Answers the route's reads with `now()`; setting an account up is refused. */
async function standIn(page: Page, now: () => Now | 'error') {
  const calls = { start: 0, refresh: 0 };
  await page.route(
    '**/v1/me/giving/organisations/*/route**',
    (route: Route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.endsWith('/direct-account')) {
        calls.start += 1;
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: 'GIVING_ROUTE_UNAVAILABLE',
              message: 'Setting up your own account isn’t open here yet.',
              reference: 'r',
            },
          },
        });
      }
      if (pathname.endsWith('/refresh')) calls.refresh += 1;
      const answer = now();
      if (answer === 'error')
        return route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL', message: 'x', reference: 'r' } },
        });
      const taking = answer.route === 'collect' || answer.account === 'ready';
      return route.fulfill({
        json: {
          data: {
            route: answer.route,
            takingGifts: taking,
            notTakingReason: taking ? null : 'account_not_ready',
            directAccount: answer.account
              ? { state: answer.account, requirementsDue: 0 }
              : null,
            canSetUp: answer.account === 'none',
          },
        },
      });
    },
  );
  return calls;
}
const ROW = /^How gifts reach you/;

test('how gifts reach you: collected by TipMe, or an account of its own and its next step @mobile', async ({
  page,
}, testInfo) => {
  let now: Now | 'error' = { route: 'collect', account: null };
  const calls = await standIn(page, () => now);
  await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  const row = at.getByRole('button', { name: ROW });
  await expect(row).toContainText('TipMe collects them, then you withdraw');
  await row.click();
  let sheet = page.getByRole('dialog', { name: 'How gifts reach you' });
  await expect(sheet).toContainText('Gifts go into your TipMe balance first.');
  await expect(
    sheet.getByRole('link', { name: 'Contact TipMe' }),
  ).toBeVisible();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row).toBeFocused();

  // Its own account, which needs more: said in the row, and on the way to it.
  now = { route: 'direct', account: 'needs_action' };
  await page.goto('/dashboard/giving');
  await page.reload();
  await expect(
    main(page).getByRole('link', { name: /^Details.*Needs your attention/ }),
  ).toBeVisible();
  await page.goto('/dashboard/giving#details');
  await expect(row).toContainText('Our payment partner needs more from you');
  await expect(row).toContainText('Needs your attention');
  await row.click();
  sheet = page.getByRole('dialog', {
    name: 'Our payment partner needs more from you',
  });
  await sheet.getByRole('button', { name: 'Check again' }).click();
  await expect(sheet.getByRole('status')).toHaveText('Nothing new yet.');
  expect(calls.refresh).toBe(1);
  await sheet.getByRole('button', { name: 'Add it' }).click();
  await expect(sheet.getByRole('alert')).toContainText(
    'Setting up your own account isn’t open here yet.',
  );
  expect(calls.start).toBe(1);
  await expectAccessible(page);
  now = { route: 'direct', account: 'ready' };
  await sheet.getByRole('button', { name: 'Check again' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Your account is ready' }),
  ).toBeVisible();
});

test('back from the payment partner’s page, how it stands is open; a read that fails can be tried again', async ({
  page,
}, testInfo) => {
  let now: Now | 'error' = { route: 'direct', account: 'setting_up' };
  const calls = await standIn(page, () => now);
  const { organisationId } = await running(page, testInfo);
  await page.goto(
    `/dashboard/giving?org=${organisationId}&direct-account=return#route`,
  );
  const at = details(page);
  const sheet = page.getByRole('dialog', {
    name: 'Finish setting up your account',
  });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Carry on' })).toBeVisible();
  expect(calls.refresh).toBe(1);
  expect(page.url()).not.toContain('direct-account');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(at.getByRole('button', { name: ROW })).toBeVisible();

  now = 'error';
  await page.goto('/dashboard/giving#details');
  await page.reload();
  const row = at.getByRole('button', { name: ROW });
  await expect(row).toContainText('That didn’t load. Try again');
  now = { route: 'collect', account: null };
  await row.click();
  await expect(row).toContainText('TipMe collects them, then you withdraw');
});

test('an answer that comes after they moved on opens nothing over the next page', async ({
  page,
}, testInfo) => {
  await standIn(page, () => ({ route: 'direct', account: 'setting_up' }));
  let release: () => void = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/route/direct-account/refresh', async (route) => {
    await held;
    await route.fallback();
  });
  const { organisationId } = await running(page, testInfo);
  await page.goto(
    `/dashboard/giving?org=${organisationId}&direct-account=return#route`,
  );
  const at = details(page);
  await expect(at.getByRole('button', { name: ROW })).toContainText('Loading');
  await at.getByRole('link', { name: /^The look of your page/ }).click();
  const journal = at.getByRole('radio', { name: /^Journal/ });
  await expect(journal).toBeVisible();
  const answered = page.waitForResponse('**/route/direct-account/refresh');
  release();
  await answered;
  // Told, behind this page: the row has it once they are back, and nothing opened by itself.
  await expect(
    main(page).locator('.dr-row', { hasText: 'How gifts reach you' }),
  ).not.toContainText('Loading');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await journal.click({ timeout: 5000 });
  await expect(journal).toBeChecked();
  await main(page).getByRole('link', { name: 'Details' }).last().click();
  await expect(at.getByRole('button', { name: ROW })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Back from the payment partner’s page, the sheet can be closed or carried on with', async ({
  page,
}, testInfo) => {
  await standIn(page, () => ({ route: 'direct', account: 'setting_up' }));
  let started = 0;
  await page.route('**/route/direct-account', (route) => {
    started += 1;
    return route.fulfill({
      json: { data: { onboardingUrl: 'https://partner.example/set-up' } },
    });
  });
  // No page comes back, so the browser stays on this one, left as it was: on its way out.
  await page.route('https://partner.example/**', (route) =>
    route.fulfill({ status: 204 }),
  );
  await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  await details(page).getByRole('button', { name: ROW }).click();
  const sheet = page.getByRole('dialog', {
    name: 'Finish setting up your account',
  });
  const carryOn = sheet.getByRole('button', { name: 'Carry on' });
  await carryOn.click();
  await expect.poll(() => started).toBe(1);
  await expect(carryOn).toHaveAttribute('aria-busy', 'true');
  // What a browser sends when Back brings a page it had kept.
  await page.evaluate(() =>
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(carryOn).toHaveAttribute('aria-busy', 'false');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
});

test('a notice about the account opens how it stands now, not when the page opened', async ({
  page,
}, testInfo) => {
  let now: Now = { route: 'direct', account: 'setting_up' };
  await standIn(page, () => now);
  await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  const row = details(page).getByRole('button', { name: ROW });
  await expect(row).toContainText('Needs your attention');
  now = { route: 'direct', account: 'ready' };
  await page.evaluate(() => {
    location.hash = '#route';
  });
  const sheet = page.getByRole('dialog');
  await expect(sheet).toHaveAccessibleName('Your account is ready');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row).not.toContainText('Needs your attention');
});

test('Check again: ready at last, the way on has the focus', async ({
  page,
}, testInfo) => {
  let now: Now = { route: 'direct', account: 'needs_action' };
  await standIn(page, () => now);
  await running(page, testInfo);
  await page.goto('/dashboard/giving#details');
  await details(page).getByRole('button', { name: ROW }).click();
  now = { route: 'direct', account: 'ready' };
  await page.getByRole('button', { name: 'Check again' }).press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Your account is ready' });
  await expect(sheet.getByRole('button', { name: 'Done' })).toBeFocused();
});

test('an HQ admin is told the owner sets the account up', async ({
  page,
}, testInfo) => {
  await standIn(page, () => ({ route: 'direct', account: 'none' }));
  await running(page, testInfo, { role: 'hq_admin' });
  await page.goto('/dashboard/giving#details');
  await details(page).getByRole('button', { name: ROW }).click();
  const sheet = page.getByRole('dialog', { name: 'Set up your account' });
  await expect(sheet).toContainText('The owner sets this up.');
  await expect(sheet.getByRole('button', { name: 'Set it up' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Done' })).toBeVisible();
});

// ---------- the narrowest phone, and the dark look ----------

test('long names fit the narrowest phone, and every page reads in the dark', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await running(page, testInfo, {
    plan: 'pro',
    name: 'The Redeemed Fellowship of Everlasting Kindness and Hope, Port Harcourt',
    slug: `redeemed-fellowship-${Date.now().toString(36)}`,
    studioStyle: 'professional',
    studioAccent: 'lagoon',
  });
  await page.goto('/dashboard/giving#details');
  const at = details(page);
  await expect(at.getByText('Professional, lagoon')).toBeVisible();
  await reads(page);
  for (const [hash, seen] of [
    ['#details', 'Contact for TipMe'],
    ['#look', 'Clean, composed, easy to trust.'],
    ['#settings', 'Amounts to tap'],
  ] as const) {
    await page.goto(`/dashboard/giving${hash}`);
    await page.reload();
    const words = at.getByText(seen, { exact: true });
    await expect(words).toBeVisible();
    await main(page).evaluate((node) => node.setAttribute('data-look', 'dark'));
    await reads(page);
    expect(await contrast(words)).toBeGreaterThanOrEqual(4.5);
  }
});
