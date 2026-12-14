import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's Record group in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-record): Audit log, Changelog and Announcements. Behaviour only: how they
// look is checked by eye on the PR's screenshots. The audit log is held with page.route in the
// server's shape; changelog entries are seeded as ops-changelog.spec.ts does; an announcement is
// written for real, but asking to send it is answered here (202, waiting), so nothing is ever sent.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, so nothing may run
// beside these. Serial in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial' });

const REASON = 'January review: agreed with the owner today';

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

/** One audit entry in the server's shape (OpsAuditEntry). */
const entry = (seq: number, over: Record<string, unknown> = {}) => ({
  seq,
  staffUserId: '0b6c5d1e-1111-2222-3333-444455a1b2c3',
  action: 'user.view',
  permission: 'users.view',
  subjectType: 'user',
  subjectId: '9f8e7d6c-1111-2222-3333-4444550d0e0f',
  reason: null,
  traceId: null,
  createdAt: new Date(
    Date.UTC(2026, 11, 1, 21, 9) - seq * 60_000,
  ).toISOString(),
  ...over,
});

/**
 * The audit log: a full first page (so Show older shows), then one older entry. With
 * `failOlderOnce`, the first Show older fails (500) and the next one answers.
 */
async function holdAudit(page: Page, { failOlderOnce = false } = {}) {
  const cursors: (string | null)[] = [];
  let failed = false;
  await page.route('**/v1/ops/audit**', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    cursors.push(cursor);
    if (cursor && failOlderOnce && !failed) {
      failed = true;
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'x' } },
      });
    }
    if (cursor)
      return route.fulfill({
        json: {
          data: [
            entry(1000, {
              action: 'staff.add',
              subjectType: 'staff',
              reason: 'New support hire.',
            }),
          ],
        },
      });
    return route.fulfill({
      json: {
        data: [
          entry(1, {
            action: 'feature_switch.set',
            permission: 'switches.manage',
            subjectType: 'feature_switch',
            subjectId: 'page_studio',
            staffUserId: null,
            reason: 'Launch for the pilot.',
          }),
          ...Array.from({ length: 49 }, (_, i) => entry(i + 2)),
        ],
      },
    });
  });
  return cursors;
}

/** A changelog entry, as ops-changelog.spec.ts seeds them: a year ahead, so it heads the list. */
async function seedEntry(
  staffText: string,
  userText: string | null,
): Promise<number> {
  const number = randomInt(100_000, 2_000_000_000);
  await sql(
    `INSERT INTO changelog_entries
       (pr_number, merge_sha, merged_at, pr_title, staff_text, user_text, audience)
     VALUES ($1, $2, now() + interval '1 year', $3, $3, $4, $5)`,
    [
      number,
      randomBytes(20).toString('hex'),
      staffText,
      userText,
      userText === null ? 'staff' : 'everyone',
    ],
  );
  return number;
}

test("@alone with the switch off, Audit log, Changelog and Announcements are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  const main = page.getByRole('main');

  await page.goto('/ops/audit');
  await expect(
    main.getByRole('heading', { name: 'Audit log', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByText(
      'Who did what, when and why. Entries cannot be changed or removed.',
    ),
  ).toBeVisible();
  await expect(
    main.getByRole('region', { name: 'Audit entries' }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();

  await page.goto('/ops/changelog');
  await expect(
    main.getByRole('heading', { name: 'Changelog', level: 1 }),
  ).toBeVisible();
  await expect(main.getByRole('group', { name: 'Show' })).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/announcements');
  await expect(
    main.getByRole('heading', { name: 'Announcements', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'New announcement' }),
  ).toBeVisible();
  await expect(main.getByLabel('Subject')).toBeVisible();
  await expect(main.getByTestId('announcement-daily-limit')).toBeVisible();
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

  test('@alone Audit log: Kept., the newest first, a row’s sheet and Show older', async ({
    page,
  }, testInfo) => {
    const cursors = await holdAudit(page, { failOlderOnce: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/audit');
    // The base scene: the reference's OSC leaves the Audit log out.
    await expect(poster(page)).not.toHaveAttribute('data-scene');
    const top = head(page, 'Audit log');
    await expect(top.getByText('Who did what, when and why.')).toBeVisible();
    await expect(top.getByText('Kept.', { exact: true })).toBeVisible();
    await expect(top).toContainText(
      'Entries cannot be changed or removed. Not by owners either.',
    );
    const table = poster(page).getByRole('table', {
      name: 'Audit entries, newest first',
    });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Did',
      'What',
      'Who',
      'When',
      'Why',
    ]);
    await expect(table.locator('tbody tr')).toHaveCount(50);
    const first = table.locator('tbody tr').first();
    await expect(first).toContainText('Set the “Page Studio” switch');
    await expect(first).toContainText('feature_switch …studio');
    await expect(first).toContainText('System');
    await expect(first).toContainText('Launch for the pilot.');
    await expect(table.locator('tbody tr').nth(1)).toContainText(
      'Staff …a1b2c3',
    );
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    // A row opens its sheet: every field of today's row.
    await first
      .getByRole('button', { name: /^feature_switch\.set, .+\. Open$/ })
      .click();
    const sheet = page.getByTestId('audit-sheet');
    await expect(
      sheet.getByRole('heading', { name: 'feature_switch.set' }),
    ).toBeVisible();
    await expect(sheet).toContainText('Set the “Page Studio” switch');
    await expect(sheet).toContainText('System');
    await expect(sheet).toContainText('Launch for the pilot.');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // Show older that fails: as today, the notice shows above the rows, which stay with the pager.
    const older = poster(page).getByRole('button', {
      name: 'Show older entries',
    });
    await older.click();
    await expect(
      poster(page).getByText('Couldn’t load the audit log'),
    ).toBeVisible();
    await expect(table.locator('tbody tr')).toHaveCount(50);
    // Show older again: today's cursor, the last entry's seq; the notice goes.
    await older.click();
    await expect(table.locator('tbody tr')).toHaveCount(51);
    await expect(table.locator('tbody tr').last()).toContainText(
      'New support hire.',
    );
    await expect(
      poster(page).getByText('Couldn’t load the audit log'),
    ).toHaveCount(0);
    expect(cursors.filter(Boolean)).toEqual(['50', '50']);
    await expect(
      poster(page).getByRole('button', { name: 'Show older entries' }),
    ).toHaveCount(0);

    // A first read that fails shows only today's notice: there are no rows yet.
    await page.unroute('**/v1/ops/audit**');
    await page.route('**/v1/ops/audit**', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'x' } },
      }),
    );
    await page.reload();
    await expect(
      poster(page).getByText('Couldn’t load the audit log'),
    ).toBeVisible();
    await expect(poster(page).getByRole('table')).toHaveCount(0);
  });

  test('@alone Changelog: the drafts count, the views, a row’s sheet and its entry on the card', async ({
    page,
  }, testInfo) => {
    const draft = await seedEntry(
      `Hold your balance to withdraw ${randomUUID().slice(0, 6)}\nMore for staff.`,
      'Press and hold the number on Home.',
    );
    const staffOnly = await seedEntry(
      `Faster first load ${randomUUID().slice(0, 6)}`,
      null,
    );
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await enrolOwner(page, testInfo);
      await page.goto('/ops/changelog');
      await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
      const top = head(page, 'Changelog');
      await expect(
        top.getByText('Drafts waiting to be published:', { exact: true }),
      ).toBeVisible();
      // Today's Drafts read: at least the one seeded here.
      await expect(top.locator('.ops-big .dp-sr')).toHaveText(
        /^Drafts waiting to be published: [1-9]\d*\+?$/,
      );
      const table = poster(page).getByRole('table', { name: 'Entries' });
      await expect(table.getByRole('columnheader')).toHaveText([
        'Change',
        'For users',
        'State',
        'Merged',
      ]);
      const row = (n: number) =>
        table.locator('tbody tr').filter({ hasText: `#${n}` });
      await expect(row(draft)).toContainText('Hold your balance to withdraw');
      await expect(row(draft)).toContainText('Everyone');
      await expect(row(draft).getByTestId('changelog-state')).toHaveText(
        'Draft',
      );
      await expect(row(staffOnly).locator('td').nth(1)).toHaveText('—');
      await expectAccessible(page);
      expect(await fitsViewport(page)).toBe(true);

      // Today's views, as the segment: Staff only.
      const views = poster(page).getByRole('group', { name: 'Show' });
      await views.getByRole('button', { name: 'Staff only' }).click();
      await expect(page).toHaveURL(/\/ops\/changelog\?view=staff$/);
      await expect(
        views.getByRole('button', { name: 'Staff only' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(row(staffOnly)).toBeVisible();
      await expect(row(draft)).toHaveCount(0);
      await views.getByRole('button', { name: 'All' }).click();
      await expect(page).toHaveURL(/\/ops\/changelog$/);

      // A row opens its sheet, and the sheet opens the entry: today's page on the card.
      await row(draft)
        .getByRole('button', { name: /\. Open$/ })
        .click();
      const sheet = page.getByTestId('changelog-sheet');
      await expect(sheet).toContainText('Draft');
      await expect(sheet).toContainText('More for staff.');
      await expect(sheet).toContainText('Everyone');
      await sheet.getByRole('link', { name: 'Open the entry' }).click();
      await expect(page).toHaveURL(new RegExp(`/ops/changelog/${draft}$`));
      await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
      await expect(
        poster(page)
          .locator('.ops-dps-page')
          .getByRole('heading', { level: 1, name: new RegExp(`^#${draft} `) }),
      ).toBeVisible();
      await expect(
        poster(page).getByRole('button', { name: 'Approve…' }),
      ).toBeVisible();
      // Next keeps the list mounted, hidden: its sheet closed with it, so this page takes clicks.
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      await poster(page)
        .getByRole('button', { name: 'Approve…' })
        .click({ trial: true, timeout: 5000 });
    } finally {
      await sql('DELETE FROM changelog_entries WHERE pr_number = ANY($1)', [
        [draft, staffOnly],
      ]);
    }
  });

  test('@alone Announcements: one written in the sheet, held to ask (answered here: nothing is sent), Enter to cancel', async ({
    page,
  }, testInfo) => {
    const asked: unknown[] = [];
    await page.route('**/v1/ops/announcements/*/send', (route) => {
      asked.push(route.request().postDataJSON());
      return route.fulfill({
        status: 202,
        json: { data: { requestId: randomUUID() } },
      });
    });
    const subject = `Pro is now cheaper ${randomUUID().slice(0, 6)}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/announcements');
    await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
    const top = head(page, 'Announcements');
    await expect(top.getByText('One email to', { exact: true })).toBeVisible();
    await expect(top).toContainText(
      'Such as a change to fees. Sending needs a second person.',
    );
    await expect(
      poster(page).getByTestId('announcement-daily-limit'),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    // Add…: today's form, in a sheet.
    await poster(page).getByRole('button', { name: /^Add…/ }).click();
    const sheet = page.getByTestId('announcement-sheet');
    await expect(
      sheet.getByRole('heading', { name: 'New announcement' }),
    ).toBeVisible();
    await sheet.getByLabel('Subject').fill(subject);
    await sheet.getByLabel('Preview line').fill('A lower price for Pro.');
    await sheet
      .getByLabel('Text', { exact: true })
      .fill('From 1 January, Pro costs less.');
    await sheet.getByRole('button', { name: 'Save draft' }).click();
    await expect(sheet.getByText('Draft saved.')).toBeVisible();
    await expect(sheet.getByRole('heading', { name: subject })).toBeVisible();
    await expect(sheet.getByTestId('announcement-progress')).toHaveText(
      'Draft',
    );
    await expectAccessible(page);

    // Hold to ask: the Are you sure? with today's Why, the cursor in it.
    await hold(
      page,
      sheet.getByRole('button', { name: /^Hold to ask to send/ }),
    );
    const confirm = page.getByTestId('announcement-confirm');
    await expect(confirm).toBeVisible();
    await expect(confirm.getByLabel('Why send this now?')).toBeFocused();
    expect(asked).toEqual([]);
    await confirm.getByLabel('Why send this now?').fill(REASON);
    await confirm.getByRole('button', { name: 'Ask for approval' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    expect(asked).toEqual([
      expect.objectContaining({ reason: REASON, revision: 1 }),
    ]);
    await expect(
      sheet.getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();

    // Enter on the cancel pill opens the same sheet at once; cancelling is real (nothing is sent).
    await sheet.getByRole('button', { name: /^Hold to cancel/ }).focus();
    await page.keyboard.press('Enter');
    await expect(confirm).toBeVisible();
    await confirm
      .getByLabel('Why stop it?')
      .fill('Enough for this test run, stopping here');
    await confirm.getByRole('button', { name: 'Cancel it' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText('CANCELLED');
    await expect(sheet.getByTestId('announcement-progress')).toHaveText(
      'Cancelled',
    );
    await page.keyboard.press('Escape');
    const table = poster(page).getByRole('table', { name: 'Announcements' });
    await expect(
      table
        .locator('tbody tr')
        .filter({ hasText: subject })
        .getByTestId('announcement-state'),
    ).toHaveText('Cancelled');
  });

  test('@alone Changelog: a failed Show older keeps the rows and the pager under today’s words', async ({
    page,
  }, testInfo) => {
    const number = await seedEntry(
      `Older entries fail ${randomUUID().slice(0, 6)}`,
      null,
    );
    try {
      // Today's list, said to have more; the next page fails once.
      let olderAsked = 0;
      await page.route(/\/v1\/ops\/changelog\?view=all/, async (route) => {
        if (new URL(route.request().url()).searchParams.get('before')) {
          olderAsked += 1;
          return route.fulfill({
            status: 500,
            json: { error: { code: 'INTERNAL', message: 'x' } },
          });
        }
        const real = await route.fetch();
        const body = (await real.json()) as {
          data: { rows: { number: number }[]; nextBefore: number | null };
        };
        body.data.nextBefore = body.data.rows.at(-1)!.number;
        return route.fulfill({ json: body });
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      await enrolOwner(page, testInfo);
      await page.goto('/ops/changelog');
      const table = poster(page).getByRole('table', { name: 'Entries' });
      await expect(
        table.locator('tbody tr').filter({ hasText: `#${number}` }),
      ).toBeVisible();
      const count = await table.locator('tbody tr').count();
      const older = poster(page).getByRole('button', {
        name: 'Show older entries',
      });
      await older.click();
      await expect(
        poster(page).getByText('Couldn’t load the changelog'),
      ).toBeVisible();
      expect(olderAsked).toBe(1);
      await expect(table.locator('tbody tr')).toHaveCount(count);
      // The pager stays, so it can be tried again.
      await expect(older).toBeEnabled();
      await older.click();
      await expect.poll(() => olderAsked).toBe(2);
    } finally {
      await sql('DELETE FROM changelog_entries WHERE pr_number = $1', [number]);
    }
  });

  test('@alone Announcements: asking before the saved draft’s reload lands still opens, closes and reopens the sheet', async ({
    page,
  }, testInfo) => {
    const subject = `Early ask ${randomUUID().slice(0, 6)}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/announcements');
    await poster(page).getByRole('button', { name: /^Add…/ }).click();
    const sheet = page.getByTestId('announcement-sheet');
    await sheet.getByLabel('Subject').fill(subject);
    await sheet.getByLabel('Text', { exact: true }).fill('Some words.');

    // The list's read after saving is held until the confirm is open.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holding = true;
    await page.route(/\/v1\/ops\/announcements$/, async (route) => {
      if (route.request().method() === 'GET' && holding) await held;
      return route.continue();
    });
    await sheet.getByRole('button', { name: 'Save draft' }).click();
    await expect(sheet.getByRole('heading', { name: subject })).toBeVisible();
    await sheet.getByRole('button', { name: /^Hold to ask to send/ }).focus();
    await page.keyboard.press('Enter');
    const confirm = page.getByTestId('announcement-confirm');
    await expect(confirm.getByLabel('Why send this now?')).toBeFocused();
    holding = false;
    release();
    await expect(
      poster(page)
        .getByRole('table', { name: 'Announcements' })
        .locator('tbody tr')
        .filter({ hasText: subject }),
    ).toBeVisible();
    // The saved draft is still the one asked about: the confirm stays.
    await expect(confirm).toBeVisible();

    // Escape closes the confirm, then the sheet; the row opens it again at once.
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(sheet.getByRole('heading', { name: subject })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await poster(page)
      .getByRole('button', { name: `Open ${subject}` })
      .click();
    await expect(sheet.getByRole('heading', { name: subject })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('@alone Announcements: the Are you sure? closes when someone else changed the announcement', async ({
    page,
  }, testInfo) => {
    const subject = `Stale ask ${randomUUID().slice(0, 6)}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/announcements');
    await poster(page).getByRole('button', { name: /^Add…/ }).click();
    const sheet = page.getByTestId('announcement-sheet');
    await sheet.getByLabel('Subject').fill(subject);
    await sheet.getByLabel('Text', { exact: true }).fill('Some words.');
    await sheet.getByRole('button', { name: 'Save draft' }).click();
    await expect(sheet.getByRole('heading', { name: subject })).toBeVisible();
    const [row] = await sql<{ id: string }>(
      'SELECT id FROM announcements WHERE subject = $1',
      [subject],
    );

    await sheet.getByRole('button', { name: /^Hold to ask to send/ }).focus();
    await page.keyboard.press('Enter');
    const confirm = page.getByTestId('announcement-confirm');
    await expect(confirm.getByLabel('Why send this now?')).toBeFocused();
    // Someone else drops it meanwhile (the same request as today's Cancel): the live signal reads
    // the list again, and the confirm closes rather than ask about a cancelled draft.
    // From the page, as the app sends it (cookies, CSRF header and origin).
    const status = await page.evaluate(
      async ({ api, id }) =>
        (
          await fetch(`${api}/v1/ops/announcements/${id}/cancel`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'content-type': 'application/json',
              'x-tipme-csrf': '1',
            },
            body: JSON.stringify({
              reason: 'Dropped elsewhere while confirming',
            }),
          })
        ).status,
      { api: API_ORIGIN, id: row!.id },
    );
    expect(status).toBe(200);
    await expect(confirm).toBeHidden({ timeout: 35_000 });
    await expect(sheet.getByTestId('announcement-progress')).toHaveText(
      'Cancelled',
    );
  });

  test('@alone a role without the Record permissions sees no change actions', async ({
    page,
  }, testInfo) => {
    await holdAudit(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const person = await enrolOwner(page, testInfo);
    const [role] = await sql<{ id: string }>(
      `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
      [`rc-${randomUUID().slice(0, 8)}`],
    );
    await sql(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, 'audit.view')`,
      [role!.id],
    );
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [role!.id, person.email],
    );

    // The log reads: it has nothing to change.
    await page.goto('/ops/audit');
    await expect(
      poster(page).getByRole('table', { name: 'Audit entries, newest first' }),
    ).toBeVisible();

    // Changelog: today's refusal, no rows and no way into an entry.
    await page.goto('/ops/changelog');
    await expect(poster(page).getByText('Not part of your role')).toBeVisible();
    await expect(poster(page).getByRole('table')).toHaveCount(0);
    await expect(poster(page).getByRole('group', { name: 'Show' })).toHaveCount(
      0,
    );

    // Announcements: the server refuses the read; nothing to add, ask or stop.
    await page.goto('/ops/announcements');
    await expect(
      poster(page).getByText('Couldn’t load announcements'),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('button', { name: /^Add…/ }),
    ).toHaveCount(0);
    await expect(
      poster(page).getByRole('button', { name: /^Hold to/ }),
    ).toHaveCount(0);
  });
});
