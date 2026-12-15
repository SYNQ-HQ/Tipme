import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's Staff group in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-staff): Staff members (/ops/staff/people), Roles (/ops/staff/roles) and Your
// access (/ops/staff). Behaviour only: how they look is checked by eye on the PR's screenshots.
// People and roles are seeded as ops-staff.spec.ts seeds them; removing a person is answered here
// with page.route, so nobody seeded is really removed by the poster.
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

// Owners granted by a test go when it ends (ops-staff.spec.ts): exactly the addresses it granted.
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

const poster = (page: Page) => page.locator('main.dps.ops-dps');
const head = (page: Page, title: string) =>
  poster(page).getByRole('region', { name: title, exact: true });

/** Holds a control with the mouse: 0.9 s opens what it opens. */
async function hold(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

/** A role of the test's own, holding these permissions. */
async function seedRole(name: string, permissions: string[]): Promise<string> {
  const [role] = await sql<{ id: string }>(
    `INSERT INTO roles (id, name, description) VALUES ($1, $2, '') RETURNING id`,
    [`r-${randomUUID().slice(0, 8)}`, name],
  );
  for (const permission of permissions)
    await sql(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
      [role!.id, permission],
    );
  return role!.id;
}

/** A set-up staff member on this role (as ops-staff.spec.ts, plus a confirmed authenticator), taken off staff by `done`. */
async function seedPerson(roleId: string, email: string) {
  const [user] = await sql<{ id: string }>(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [email],
  );
  await sql(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, $2, now(), now())`,
    [user!.id, roleId],
  );
  // Set up: their authenticator confirmed (the secret is never used: they never sign in).
  await sql(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, 'e2e-unused', now())`,
    [user!.id],
  );
  return {
    id: user!.id,
    done: () =>
      sql(`UPDATE staff SET revoked_at = now() WHERE user_id = $1`, [user!.id]),
  };
}

test("@alone with the switch off, Staff members, Roles and Your access are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  const main = page.getByRole('main');

  await page.goto('/ops/staff/people');
  await expect(
    main.getByRole('heading', { name: 'Staff members', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByText(
      'Effective access is the role’s permissions, plus additions, minus removals. You can’t give what you don’t hold, or change your own access.',
    ),
  ).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'Add a person…' }),
  ).toBeVisible();
  await expect(main.getByRole('article').first()).toBeVisible();
  await expect(
    main.getByRole('article').first().getByRole('button', { name: 'Remove…' }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();

  await page.goto('/ops/staff/roles');
  await expect(
    main.getByRole('heading', { name: 'Roles', level: 1 }),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: 'New role…' })).toBeVisible();
  await expect(
    main.getByRole('article').filter({ hasText: 'Built in' }).first(),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/staff');
  await expect(
    main.getByRole('heading', { name: 'Your access', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Your role: Owner', level: 2 }),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: 'People' })).toBeVisible();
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

  test('@alone Staff members: the count, a person’s sheet, held Remove (answered here) and Reset', async ({
    page,
  }, testInfo) => {
    const roleName = `Support ${randomUUID().slice(0, 6)}`;
    const roleId = await seedRole(roleName, ['issues.view', 'search.view']);
    const email = `staff.${randomUUID().slice(0, 8)}@example.com`;
    const person = await seedPerson(roleId, email);
    // One permission beyond their role, as Adjust access saves it.
    await sql(
      `INSERT INTO staff_permission_overrides (user_id, permission, effect, granted_by) VALUES ($1, 'analytics.view', 'add', $1)`,
      [person.id],
    );
    const resets: unknown[] = [];
    await page.route('**/v1/ops/staff/*/reset-authenticator', (route) => {
      resets.push(route.request().postDataJSON());
      return route.fulfill({
        status: 202,
        json: { data: { requestId: randomUUID() } },
      });
    });
    const removed: unknown[] = [];
    await page.route('**/v1/ops/staff/*/remove', (route) => {
      removed.push(route.request().postDataJSON());
      return route.fulfill({ json: { data: { removed: true } } });
    });
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await enrolOwner(page, testInfo);
      await page.goto('/ops/staff/people');
      await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
      const top = head(page, 'Staff members');
      await expect(top.getByText('Staff:', { exact: true })).toBeVisible();
      await expect(top.locator('.ops-big .dp-sr')).toHaveText(
        /^Staff: [1-9]\d*$/,
      );
      await expect(top).toContainText(
        'Effective access is the role’s permissions, plus additions, minus removals.',
      );
      // Today's rule line, kept under the head.
      await expect(
        poster(page).getByText(
          'You can’t give what you don’t hold, or change your own access.',
        ),
      ).toBeVisible();
      const table = poster(page).getByRole('table', { name: 'Staff members' });
      await expect(table.getByRole('columnheader')).toHaveText([
        'Name',
        'Role',
        'Additions',
        'Removals',
        'On staff since',
      ]);
      const row = table.locator('tbody tr').filter({ hasText: email });
      await expect(row).toContainText(roleName);
      await expect(row.getByTestId('staff-state')).toHaveText('Set up');
      await expect(row.locator('td').nth(2)).toHaveText('analytics.view');
      await expect(row.locator('td').nth(3)).toHaveText('—');
      // The tape counts roles; it never carries an address.
      await expect(poster(page).locator('.dp-tape')).not.toContainText('@');
      await expectAccessible(page);
      expect(await fitsViewport(page)).toBe(true);

      // A row opens the person: today's card and actions, Remove and Reset as held pills.
      await row.getByRole('button', { name: `Open ${email}` }).click();
      const sheet = page.getByTestId('staff-sheet');
      await expect(sheet.getByRole('heading', { name: email })).toHaveCount(2);
      await expect(
        sheet.getByRole('button', { name: 'Change role…' }),
      ).toBeVisible();
      await expect(
        sheet.getByRole('button', { name: 'Adjust access…' }),
      ).toBeVisible();
      await expect(
        sheet.getByRole('button', {
          name: `Hold to reset the authenticator of ${email}`,
        }),
      ).toBeVisible();
      // Destructive holds are red (owner, 14 Dec: "pills should be red"; reference .pill.bad).
      for (const name of [
        `Hold to reset the authenticator of ${email}`,
        `Hold to remove ${email} from staff`,
      ]) {
        const pill = sheet.getByRole('button', { name });
        await expect(pill).toHaveAttribute('data-tone', 'bad');
        await expect(pill).toHaveCSS('background-color', 'rgb(192, 38, 45)');
        await expect(pill).toHaveCSS('color', 'rgb(255, 255, 255)');
      }
      await expectAccessible(page);

      // Reset authenticator, held: today's Why and request; it waits for a second person (answered
      // here), said and focused inside the person's sheet.
      await hold(
        page,
        sheet.getByRole('button', {
          name: `Hold to reset the authenticator of ${email}`,
        }),
      );
      const confirm = page.getByTestId('staff-confirm');
      const why = confirm.getByLabel('Why reset their authenticator?');
      await expect(why).toBeFocused();
      await why.fill(REASON);
      await confirm
        .getByRole('button', { name: 'Reset authenticator' })
        .click();
      await expect(confirm).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
      expect(resets).toEqual([{ reason: REASON }]);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId('action-outcome')).toContainText(
        'Waiting for a second person',
      );
      await expect(sheet.getByTestId('action-outcome')).toBeFocused();

      // A short press does nothing.
      const remove = sheet.getByRole('button', {
        name: `Hold to remove ${email} from staff`,
      });
      await remove.click();
      await expect(confirm).toBeHidden();

      // Held: the Are you sure? with today's Why, the cursor in it; nothing sent yet.
      await hold(page, remove);
      await expect(confirm).toBeVisible();
      await expect(confirm.getByLabel('Why remove them?')).toBeFocused();
      expect(removed).toEqual([]);
      await confirm.getByLabel('Why remove them?').fill(REASON);
      await confirm.getByRole('button', { name: 'Remove from staff' }).click();
      await expect(confirm).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveText('REMOVED');
      expect(removed).toEqual([{ reason: REASON }]);
      // Today's words on the page, focused, with every sheet closed.
      await expect(sheet).toBeHidden();
      const said = poster(page).getByTestId('action-outcome');
      await expect(said).toContainText(
        `${email} is off staff, and their admin sessions ended.`,
      );
      await expect(said).toBeFocused();
    } finally {
      await person.done();
    }
  });

  test('@alone Staff members: Enter opens the Are you sure?; after Remove’s own 503 the list is read again, the person changed, so the confirm closes and its refusal is said in their sheet', async ({
    page,
  }, testInfo) => {
    const roleId = await seedRole(`Stale ${randomUUID().slice(0, 6)}`, [
      'issues.view',
    ]);
    const email = `stale.${randomUUID().slice(0, 8)}@example.com`;
    const person = await seedPerson(roleId, email);
    // An answer that could mean it happened: today's page reads the list again.
    await page.route('**/v1/ops/staff/*/remove', (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'x' } },
      }),
    );
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await enrolOwner(page, testInfo);
      await page.goto('/ops/staff/people');
      const table = poster(page).getByRole('table', { name: 'Staff members' });
      await table
        .locator('tbody tr')
        .filter({ hasText: email })
        .getByRole('button', { name: `Open ${email}` })
        .click();
      const sheet = page.getByTestId('staff-sheet');
      await sheet
        .getByRole('button', { name: `Hold to remove ${email} from staff` })
        .focus();
      await page.keyboard.press('Enter');
      const confirm = page.getByTestId('staff-confirm');
      await expect(confirm.getByLabel('Why remove them?')).toBeFocused();
      // Someone else makes them an owner meanwhile.
      await sql(`UPDATE staff SET role_id = 'owner' WHERE user_id = $1`, [
        person.id,
      ]);
      await confirm.getByLabel('Why remove them?').fill(REASON);
      await confirm.getByRole('button', { name: 'Remove from staff' }).click();
      // The 503 could mean it happened, so today's page reads the list again (the only re-read
      // here); it shows them changed, and the confirm closes rather than ask about who they were.
      await expect(confirm).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveCount(0);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole('article')).toContainText('Owner');
      // The refusal isn't lost with the confirm: said, and focused, in their sheet.
      const note = sheet.getByTestId('staff-stale');
      await expect(note).toContainText('Not done');
      await expect(note).toContainText(
        'They changed meanwhile; nothing more was sent.',
      );
      await expect(note).toBeFocused();
    } finally {
      await person.done();
    }
  });

  test('@alone Roles: the matrix, a tick opens today’s editor with it made, New role… and a held Delete', async ({
    page,
  }, testInfo) => {
    const name = `Impact ${randomUUID().slice(0, 6)}`;
    const roleId = await seedRole(name, ['search.view']);
    const email = `affected.${randomUUID().slice(0, 8)}@example.com`;
    const person = await seedPerson(roleId, email);
    const created = `Fresh ${randomUUID().slice(0, 6)}`;
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await enrolOwner(page, testInfo);
      await page.goto('/ops/staff/roles');
      await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
      const top = head(page, 'Roles');
      await expect(top.getByText('Roles:', { exact: true })).toBeVisible();
      await expect(top.locator('.ops-big .dp-sr')).toHaveText(/^Roles: \d+$/);
      await expect(top).toContainText(
        'A new role starts with nothing ticked. A role can’t be deleted while anyone has it.',
      );
      const matrix = poster(page).getByRole('table', {
        name: 'Who can do what',
      });
      await expect(matrix.getByRole('columnheader').first()).toHaveText(
        'Permission',
      );
      // Built-in roles can't be edited: the Owner's column is ticked and locked.
      const ownerTick = matrix.getByRole('checkbox', {
        name: 'Owner can analytics.view',
      });
      await expect(ownerTick).toBeChecked();
      await expect(ownerTick).toBeDisabled();
      await expect(
        matrix.getByRole('checkbox', { name: `${name} can search.view` }),
      ).toBeChecked();
      expect(await fitsViewport(page)).toBe(true);

      // A tick opens the role's sheet, its editor started with the tick; nothing is sent yet.
      const tick = matrix.getByRole('checkbox', {
        name: `${name} can analytics.view`,
      });
      await expect(tick).not.toBeChecked();
      // Nothing is sent by a tick: only Review reads the impact, and only Save role changes it.
      const sent: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith('/v1/ops/staff/roles/'))
          sent.push(`${request.method()} ${url.pathname}`);
      });
      const saves = () =>
        sent.filter((r) => /^PATCH \/v1\/ops\/staff\/roles\/[^/]+$/.test(r));
      const impacts = () =>
        sent.filter((r) =>
          /^POST \/v1\/ops\/staff\/roles\/[^/]+\/impact$/.test(r),
        );
      await tick.click();
      const sheet = page.getByTestId('role-sheet');
      await expect(sheet.getByRole('heading', { name })).toHaveCount(2);
      await expect(
        sheet.getByRole('checkbox', { name: /^analytics\.view/ }),
      ).toBeChecked();
      await expect(tick).not.toBeChecked();
      expect(saves()).toEqual([]);
      expect(impacts()).toEqual([]);
      await sheet
        .getByRole('button', { name: 'Review who is affected' })
        .click();
      await expect(sheet.getByLabel('Why change this role?')).toBeVisible();
      expect(impacts()).toHaveLength(1);
      expect(saves()).toEqual([]);
      await expect(sheet.getByText(email)).toBeVisible();
      await expect(sheet.getByText('Gains: analytics.view')).toBeVisible();
      await sheet.getByLabel('Why change this role?').fill(REASON);
      await sheet.getByRole('button', { name: 'Save role' }).click();
      await expect(
        sheet.getByText('The role is saved', { exact: true }),
      ).toBeVisible();
      expect(saves()).toHaveLength(1);
      expect(impacts()).toHaveLength(1);
      await expect(page.locator('.ops-slam')).toHaveText('SAVED');
      // Focus lands on the outcome inside the open sheet.
      await expect(sheet.getByTestId('action-outcome')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(tick).toBeChecked();
      // Held by someone: no Delete, today's words instead.
      await matrix
        .getByRole('button', { name: `Open the role ${name}` })
        .click();
      await expect(
        sheet.getByText('Move everyone off this role to delete it.'),
      ).toBeVisible();
      await expect(sheet.getByRole('button', { name: /^Hold to/ })).toHaveCount(
        0,
      );
      await page.keyboard.press('Escape');

      // New role…: today's form in a sheet.
      await poster(page).getByRole('button', { name: 'New role…' }).click();
      const create = page.getByTestId('role-new-sheet');
      await create.getByLabel('Role name').fill(created);
      await create.getByRole('checkbox', { name: /^search\.view/ }).check();
      await create.getByLabel('Why this role?').fill(REASON);
      await create.getByRole('button', { name: 'Create role' }).click();
      await expect(create).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveText('CREATED');
      const said = poster(page).getByTestId('action-outcome');
      await expect(said).toContainText('The role is created.');
      await expect(said).toBeFocused();
      await expect(
        matrix.getByRole('checkbox', { name: `${created} can search.view` }),
      ).toBeChecked();
      await expectAccessible(page);

      // Nobody holds it: Hold to delete, Enter → Are you sure? with today's Why → DELETED.
      await matrix
        .getByRole('button', { name: `Open the role ${created}` })
        .click();
      const del = sheet.getByRole('button', {
        name: `Hold to delete the role ${created}`,
      });
      await expect(del).toHaveAttribute('data-tone', 'bad');
      await expect(del).toHaveCSS('background-color', 'rgb(192, 38, 45)');
      await hold(page, del);
      const confirm = page.getByTestId('role-confirm');
      await expect(confirm.getByLabel('Why delete this role?')).toBeFocused();
      await confirm.getByLabel('Why delete this role?').fill(REASON);
      await confirm.getByRole('button', { name: 'Delete role' }).click();
      await expect(confirm).toBeHidden();
      await expect(sheet).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveText('DELETED');
      await expect(
        matrix.getByRole('button', { name: `Open the role ${created}` }),
      ).toHaveCount(0);
    } finally {
      await person.done();
      await sql(
        `UPDATE staff SET revoked_at = now() WHERE role_id IN (SELECT id FROM roles WHERE name = $1)`,
        [created],
      );
    }
  });

  test('@alone Your access: Owner., every permission and what it lets you do', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/staff');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    const top = head(page, 'Your access');
    await expect(top.getByText('Your role:', { exact: true })).toBeVisible();
    await expect(top.getByText('Owner.', { exact: true })).toBeVisible();
    await expect(top).toContainText(
      'You can do everything. Serious actions still wait for a second person.',
    );
    const table = poster(page).getByRole('table', { name: 'Your permissions' });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Permission',
      'What it lets you do',
    ]);
    const rows = table.locator('tbody tr');
    await expect(rows.first()).toContainText('accounts.reset');
    await expect(rows.filter({ hasText: 'audit.view' })).toHaveCount(1);
    // Today's links for those who manage staff.
    await expect(
      poster(page).getByRole('link', { name: 'Roles' }),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
  });

  test('@alone a role without staff permissions sees no invite, remove, role-change or role-edit actions', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { email } = await enrolOwner(page, testInfo);
    const roleId = await seedRole(`rc-${randomUUID().slice(0, 8)}`, [
      'audit.view',
    ]);
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [roleId, email],
    );

    await page.goto('/ops/staff/people');
    await expect(poster(page).getByText('Not part of your role')).toBeVisible();
    await expect(poster(page).getByRole('table')).toHaveCount(0);
    await expect(
      poster(page).getByRole('button', { name: /^Add…/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', {
        name: /^Hold to|Change role…|Adjust access…/,
      }),
    ).toHaveCount(0);

    await page.goto('/ops/staff/roles');
    await expect(poster(page).getByText('Not part of your role')).toBeVisible();
    await expect(
      poster(page).getByRole('button', { name: 'New role…' }),
    ).toHaveCount(0);
    await expect(poster(page).getByRole('checkbox')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /^Hold to|Edit…|Open the role/ }),
    ).toHaveCount(0);

    // Your access: their own role, as today names it; no links to manage staff.
    await page.goto('/ops/staff');
    await expect(
      head(page, 'Your access').getByText(`${roleId}.`, { exact: true }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('link', { name: 'Roles', exact: true }),
    ).toHaveCount(0);
    await expect(
      poster(page)
        .getByRole('table', { name: 'Your permissions' })
        .locator('tbody tr'),
    ).toHaveText([/^audit\.view/]);
  });
});
