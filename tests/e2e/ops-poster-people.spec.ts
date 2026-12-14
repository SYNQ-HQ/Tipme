import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { seedBusiness } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { enrolOwner, secondOwner, sql, takeGrantedOwners } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's People group in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-people): People, Businesses, Pages, Usernames and Referrals. Behaviour only:
// how they look is checked by eye on the PR's screenshots.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, so nothing may run
// beside these. Serial in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial' });

const REASON = 'Checked with the person on a call today';

/** As ops-poster.spec.ts: written directly, then waited for (the API keeps it 15 s). */
async function setPosterSwitch(on: boolean) {
  if (on)
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('dashboard_poster', true, 'staff', now(), 'e2e: the poster admin')
       ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
    );
  else await sql(`DELETE FROM feature_switches WHERE key = 'dashboard_poster'`);
  await expect
    .poll(
      async () => {
        const response = await fetch(`${API_ORIGIN}/health/release`);
        return (
          (await response.json()) as { data: { dashboardPoster: boolean } }
        ).data.dashboardPoster;
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on);
}

// Every pending request mails everyone who could decide it, so a test's owners go when it ends
// (ops-staff.spec.ts): exactly the addresses it granted.
test.beforeEach(() => {
  takeGrantedOwners();
});
test.afterEach(async () => {
  const emails = takeGrantedOwners();
  if (emails.length === 0) return;
  await sql(
    `UPDATE staff s SET revoked_at = now() FROM users u
      WHERE u.id = s.user_id AND s.revoked_at IS NULL
        AND lower(u.email) = ANY($1::text[])`,
    [emails.map((email) => email.toLowerCase())],
  );
});

/** Two accounts with live pages, their handles carrying `token`. */
async function seedPeople(token: string) {
  await sql(
    `WITH made AS (
       INSERT INTO users (id, email, created_at)
       SELECT gen_random_uuid(), $1 || g || '@example.com', now() - make_interval(secs => g + 60)
         FROM generate_series(0, 1) g
       RETURNING id, email
     )
     INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
     SELECT gen_random_uuid(), made.id, $1 || substring(made.email FROM length($1) + 1 FOR 1),
            $1 || substring(made.email FROM length($1) + 1 FOR 1),
            'Person ' || $1, 'live', 'free'
       FROM made`,
    [token],
  );
}

/** A business owner who is nobody's staff: the business's own account. */
async function ownerAccount(): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`owner.${randomUUID().slice(0, 8)}@example.com`],
  );
  return row!.id;
}

const poster = (page: Page) => page.locator('main.dps.ops-dps');
const head = (page: Page, title: string) =>
  poster(page).getByRole('region', { name: title });

test("@alone with the switch off, People, Businesses, Pages, Usernames and Referrals are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  await page.goto('/ops/users');
  await expect(
    page.getByRole('heading', { name: 'People', level: 1 }),
  ).toBeVisible();
  await expect(page.getByTestId('ops-people')).toBeVisible();
  await expect(page.getByRole('group', { name: 'View' })).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();

  await page.goto('/ops/businesses');
  await expect(
    page.getByRole('heading', { name: 'Businesses', level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel('Show')).toHaveValue('pending');
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/pages');
  await expect(
    page.getByRole('heading', { name: 'Pages', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find page' })).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/usernames');
  await expect(
    page.getByRole('heading', { name: 'Usernames', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Check a name', level: 2 }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/referrals');
  await expect(
    page.getByRole('heading', { name: 'Referrals', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'BRMs', level: 2 }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails: today's admin for the lane's later tests.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone People: the giant count, a row opens the person, and the email needs a reason', async ({
    page,
  }, testInfo) => {
    const token = `pp${randomUUID().slice(0, 6)}`;
    await seedPeople(token);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto(`/ops/users?q=${token}`);
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    const top = head(page, 'People');
    await expect(top.getByText('Accounts that match: 2')).toBeAttached();
    await expect(top.getByText(/Contacts stay hidden/)).toBeVisible();
    // The Owner holds analytics.view: the Overview's health read says how many pages are live.
    await expect(top.getByText(/^\d+ pages? (are|is) live\.$/)).toBeVisible();

    const row = page
      .getByTestId('ops-people')
      .getByRole('row')
      .filter({ hasText: `@${token}0` });
    await expect(row).toContainText('Live');
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    await row.getByRole('button', { name: /Open$/ }).click();
    const sheet = page.getByTestId('person-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(`@${token}0`);
    await expect(sheet).toContainText('•••@example.com');
    await expect(sheet.getByText(`${token}0@example.com`)).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Reveal…' }).click();
    await sheet.getByLabel('Why do you need it?').fill(REASON);
    await sheet.getByRole('button', { name: 'Reveal for this visit' }).click();
    await expect(sheet.getByText(`${token}0@example.com`)).toBeVisible();
    await expect(
      sheet.getByText(
        'Shown because you gave a reason. It is in the audit log.',
      ),
    ).toBeVisible();
    const [audit] = await sql<{ reason: string }>(
      `SELECT reason FROM audit_events WHERE action = 'people.email_revealed'
        ORDER BY created_at DESC LIMIT 1`,
    );
    expect(audit?.reason).toBe(REASON);
    await expect(
      sheet.getByRole('link', { name: 'Open their page' }),
    ).toHaveAttribute('href', `/ops/pages?handle=${token}0`);
    await page.keyboard.press('Escape');

    await page
      .getByRole('group', { name: 'View' })
      .getByRole('button', { name: 'Grid' })
      .click();
    const card = page
      .getByTestId('ops-people')
      .getByRole('listitem')
      .filter({ hasText: `@${token}1` });
    // A card is one button; a heading inside a button is not allowed.
    await expect(card.locator('button h1, button h2, button h3')).toHaveCount(
      0,
    );
    await card.getByRole('button').click();
    await expect(page.getByTestId('person-sheet')).toContainText(`@${token}1`);
  });

  test('@alone Businesses: the waiting count, a row opens the business, verify is held, then waits', async ({
    page,
    browser,
  }, testInfo) => {
    const name = `Poster ${randomUUID().slice(0, 6)}`;
    const { slug } = await seedBusiness({
      owner: await ownerAccount(),
      status: 'pending',
      name,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    // A second person who could decide: verifying waits for them.
    await secondOwner(browser, testInfo);
    await page.goto('/ops/businesses');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    await expect(
      head(page, 'Businesses').getByText('Waiting to be verified:', {
        exact: true,
      }),
    ).toBeVisible();
    await page.getByLabel('Name or web address').fill(slug);
    const row = poster(page).getByRole('row').filter({ hasText: name });
    await expect(row).toContainText(`/b/${slug}`);
    await expect(row).toContainText('Waiting');
    await expectAccessible(page);
    await row.getByRole('button', { name: `${name}. Open` }).click();
    const sheet = page.getByTestId('business-sheet');
    await expect(sheet.getByText('Address on TipMe')).toBeVisible();
    await expect(sheet).toContainText('•••@example.com');
    await expect(sheet.getByRole('button', { name: 'Reveal…' })).toBeVisible();

    const hold = sheet.getByRole('button', { name: `Hold to verify ${name}` });
    await hold.focus();
    await page.keyboard.press('Enter');
    await sheet.getByLabel('What did you check?').fill(REASON);
    await sheet.getByRole('button', { name: 'Verify this business' }).click();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(
      sheet.getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();
  });

  test('@alone Pages: the head, and a page opened from a link shows today’s cards in its sheet', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(
      await (await browser.newContext()).newPage(),
      testInfo,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto(`/ops/pages?handle=${handle}`);
    await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
    await expect(
      head(page, 'Pages').getByText('Live pages now:', { exact: true }),
    ).toBeVisible();
    await expect(head(page, 'Pages')).toContainText('Never below ₦2,000.');
    const sheet = page.getByTestId('page-sheet');
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: 'Make Pro…' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    const row = poster(page)
      .getByRole('row')
      .filter({ hasText: `@${handle}` });
    await expect(row).toContainText('Free');
    await row.getByRole('button', { name: `@${handle}. Open` }).click();
    await expect(sheet).toBeVisible();
    await expectAccessible(page);
  });

  test('@alone Usernames: check a name in the sheet, reserve it, and release it from its row', async ({
    page,
  }, testInfo) => {
    const name = `pposter${Date.now().toString().slice(-6)}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/usernames');
    // The reference's OSC leaves Usernames out: the base scene.
    await expect(poster(page)).not.toHaveAttribute('data-scene', /.+/);
    const top = head(page, 'Usernames');
    await expect(top.getByText('Usernames · needs a fresh code')).toBeVisible();
    await expect(
      top.getByText('Reserved names:', { exact: true }),
    ).toBeVisible();

    await poster(page).getByRole('button', { name: 'Check a name…' }).click();
    const check = page.getByTestId('username-check-sheet');
    await check.getByLabel('Name', { exact: true }).fill(name);
    await check.getByRole('button', { name: 'Check' }).click();
    await check.getByRole('button', { name: 'Reserve…' }).click();
    await check.getByLabel('Why reserve this username?').fill(REASON);
    await check.getByRole('button', { name: 'Reserve this username' }).click();
    await expect(check.getByText('Reserved.')).toBeVisible();
    // Focus goes to what happened, inside the sheet that is still open, not behind it.
    await expect(page.locator(':focus')).toContainText(
      `Nobody can claim @${name}`,
    );
    await page.keyboard.press('Escape');

    await poster(page).getByLabel('Starts with').fill(name);
    await poster(page)
      .getByRole('button', { name: 'Show', exact: true })
      .click();
    const row = poster(page)
      .getByRole('row')
      .filter({ hasText: `@${name}` });
    await expect(row).toContainText(REASON);
    await row.getByRole('button', { name: `@${name}. Open` }).click();
    const reserved = page.getByTestId('reserved-sheet');
    await reserved.getByRole('button', { name: `Release @${name}…` }).click();
    await reserved.getByLabel(`Why release @${name}?`).fill(REASON);
    await reserved
      .getByRole('button', { name: 'Release this username' })
      .click();
    await expect(reserved).toBeHidden();
    await expect(
      poster(page).getByText('Released', { exact: true }),
    ).toBeVisible();
    // The sheet closed first, so focus is on the outcome on the page.
    await expect(page.locator(':focus')).toContainText('Released');
  });

  test('@alone Referrals: the BRM head and table, and Make someone a BRM opens its sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/referrals');
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    await expect(
      head(page, 'Referrals').getByText('Brand relationship managers:', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('region', { name: 'BRMs' }),
    ).toBeVisible();
    // Today's referrer card, flags and rule, below the table.
    await expect(
      poster(page).getByRole('heading', { name: 'Flags to look at', level: 2 }),
    ).toBeVisible();
    await poster(page)
      .getByRole('button', { name: 'Make someone a BRM…' })
      .click();
    const make = page.getByTestId('make-brm-sheet');
    await expect(make.getByLabel('Their email address')).toBeVisible();
    await make.getByRole('button', { name: 'Cancel' }).click();
    await expect(make).toBeHidden();
    await expectAccessible(page);
  });

  test('@alone a role without businesses.manage, referrals.manage or private.view sees no way to verify, make a BRM or reveal', async ({
    page,
  }, testInfo) => {
    const token = `pl${randomUUID().slice(0, 6)}`;
    await seedPeople(token);
    const name = `Limited ${randomUUID().slice(0, 6)}`;
    const { slug } = await seedBusiness({
      owner: await ownerAccount(),
      status: 'pending',
      name,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    const person = await enrolOwner(page, testInfo);
    const [role] = await sql<{ id: string }>(
      `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
      [`pp-${randomUUID().slice(0, 8)}`],
    );
    for (const permission of ['search.view', 'referrals.view'])
      await sql(
        'INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)',
        [role!.id, permission],
      );
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [role!.id, person.email],
    );

    await page.goto(`/ops/users?q=${token}`);
    const row = page
      .getByTestId('ops-people')
      .getByRole('row')
      .filter({ hasText: `@${token}0` });
    await row.getByRole('button', { name: /Open$/ }).click();
    const sheet = page.getByTestId('person-sheet');
    await expect(sheet).toContainText('•••@example.com');
    await expect(sheet.getByRole('button', { name: 'Reveal…' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/ops/businesses');
    await page.getByLabel('Name or web address').fill(slug);
    await poster(page)
      .getByRole('row')
      .filter({ hasText: name })
      .getByRole('button', { name: `${name}. Open` })
      .click();
    const business = page.getByTestId('business-sheet');
    await expect(business.getByText('Address on TipMe')).toBeVisible();
    await expect(
      business.getByRole('button', { name: /Hold to verify/ }),
    ).toHaveCount(0);
    await expect(business.getByRole('button', { name: 'Reveal…' })).toHaveCount(
      0,
    );
    await page.keyboard.press('Escape');

    await page.goto('/ops/referrals');
    await expect(
      head(page, 'Referrals').getByText('Brand relationship managers:', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('region', { name: 'BRMs' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Make someone a BRM/ }),
    ).toHaveCount(0);
  });
});
