import { randomBytes, randomInt } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { codeFor, codeWentStale, enrolOwner, sql } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin in the poster style behind the dashboard_poster switch (plan 2026-12-14-ops-poster-shell).
// Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, and these tests
// switch all withdrawals off and on, so nothing may run beside them. Serial in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

const REASON = 'e2e: checking the poster Overview switch';

/** As dashboard-poster-home.spec.ts: written directly, then waited for (the API keeps it 15 s). */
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

test("@alone with the switch off, /ops is today's admin", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  await page.goto('/ops');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.locator('.ops-frame')).toBeVisible();
  await expect(page.locator('.ops-frame__side')).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.dp')).toHaveCount(0);
  await expect(
    page.getByTestId('withdrawals-switch').getByText('Withdrawals: on.'),
  ).toBeVisible();
  await expect(
    page.getByTestId('withdrawals-switch').getByRole('button', {
      name: 'Switch off all withdrawals…',
    }),
  ).toBeVisible();
  await page.goto('/ops/audit');
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails: today's admin, and withdrawals on, for the lane's later tests.
  test.afterAll(async () => {
    await sql(`UPDATE withdrawals_switch SET paused = false`);
    await setPosterSwitch(false);
  });

  test('@alone the admin draws the poster frame: strip, pill tabs, ink scene, All screens', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops');
    const main = page.locator('main.dps.ops-dps');
    await expect(main).toHaveAttribute('data-scene', 'ink');
    await expect(page.locator('.ops-frame')).toHaveCount(0);
    await expect(page.locator('.site-header')).toBeHidden();
    await expect(main.getByRole('note')).toHaveText(
      'AdminStaff area · every view and action is recorded',
    );
    const nav = page.getByRole('navigation', { name: 'Admin' }).first();
    await expect(nav.getByRole('link')).toHaveText([
      'Overview',
      // Pending approvals left by other specs add the badge's sr-only words.
      /^Approvals( \(needs your attention\))?$/,
      'Issues',
      'People',
      'Money',
      'Switches',
      'Audit log',
    ]);
    await expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The giant tipme at the foot: the landing's band since #486 (fix batch A).
    await expect(main.locator('.dps-foot .mega .mword')).toBeAttached();
    // Every page, grouped: Now, People, Money, Platform, Record, Staff.
    await nav.getByRole('button', { name: /^All \d+$/ }).click();
    const sheet = page.getByRole('dialog', { name: /^All \d+ screens$/ });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
      'Now',
      'People',
      'Money',
      'Platform',
      'Record',
      'Staff',
    ]);
    await expect(
      sheet.getByRole('button', { name: 'Leave admin' }),
    ).toBeVisible();
    await sheet.getByRole('link', { name: 'Audit log' }).click();
    await expect(page).toHaveURL(/\/ops\/audit$/);
    // The Audit log is a poster since plan 2026-12-14-ops-poster-record.
    await expect(
      main.getByRole('region', { name: 'Audit log', exact: true }),
    ).toBeVisible();
    // A page not drawn as a poster: today's page, on the card, on the base scene. Giving is a
    // poster since plan 2026-12-14-ops-poster-giving: the admin's own missing page stands in.
    await page.goto('/ops/no-such-page');
    await expect(main).not.toHaveAttribute('data-scene');
    await expect(
      main
        .locator('.ops-dps-page')
        .getByRole('heading', { name: 'Not found', level: 1 }),
    ).toBeVisible();
    await expect(
      main.locator('.ops-dps-page').getByText('There’s no admin page here'),
    ).toBeVisible();
    // A changelog entry isn't drawn either: today's page with today's heading, on the card, on
    // the scene of Changelog, which it sits under (lilac).
    const number = randomInt(100_000, 2_000_000_000);
    await sql(
      `INSERT INTO changelog_entries (pr_number, merge_sha, merged_at, pr_title, staff_text, user_text, audience)
       VALUES ($1, $2, now() + interval '1 year', 'Undrawn check', 'Undrawn check', 'You can pin a note.', 'everyone')`,
      [number, randomBytes(20).toString('hex')],
    );
    await page.goto(`/ops/changelog/${number}`);
    await expect(main).toHaveAttribute('data-scene', 'lilac');
    await expect(
      main
        .locator('.ops-dps-page')
        .getByRole('heading', { name: `#${number} Undrawn check`, level: 1 }),
    ).toBeVisible();
    // A page not drawn in the reference keeps today's content on the card, on the scene of the
    // page it sits under: the provider test confirm page under Providers (ink). Your access is a
    // poster since plan 2026-12-14-ops-poster-staff. With no token, it only says the link doesn't
    // work.
    await page.goto('/ops/providers/confirm');
    await expect(main).toHaveAttribute('data-scene', 'ink');
    await expect(
      main
        .locator('.ops-dps-page')
        .getByRole('heading', { name: 'Provider test', level: 1 }),
    ).toBeVisible();
    await expect(
      main.locator('.ops-dps-page').getByText('This link doesn’t work'),
    ).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    await expectAccessible(page);
  });

  test('@alone Overview: the giant word is the real switch, held or Entered, with Why and a fresh code', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = await enrolOwner(page, testInfo);
    await page.goto('/ops');
    const head = page.getByTestId('withdrawals-switch');
    const word = page.getByTestId('withdrawals-word');
    await expect(
      head.getByText('Withdrawals are', { exact: true }),
    ).toBeVisible();
    await expect(word).toHaveText('On.');
    await expect(
      head.getByText('Hold the word to switch off all withdrawals'),
    ).toBeVisible();
    // The numbers of today's Overview are there, for those who may read them.
    await expect(
      page.getByRole('region', { name: 'Tipping funnel' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Reliability' }),
    ).toBeVisible();
    await expect(
      page.getByRole('table', { name: /^Money this week/ }),
    ).toBeVisible();

    // A short press does nothing.
    const box = (await word.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(400);
    await page.mouse.up();
    const confirm = page.getByRole('dialog', { name: 'Are you sure?' });
    await expect(confirm).toBeHidden();
    // Held for 1.4 s: the confirm sheet with today's Why box. Cancel leaves everything as it was.
    await page.mouse.down();
    await expect(confirm).toBeVisible({ timeout: 4000 });
    await page.mouse.up();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await expect(word).toHaveText('On.');

    // Off: no code needed, works first time, even on a stale session.
    await codeWentStale(owner);
    await word.focus();
    await page.keyboard.press('Enter');
    await confirm.getByLabel('Why stop all withdrawals?').fill(REASON);
    await confirm.getByRole('button', { name: 'Switch off' }).click();
    await expect(confirm).toBeHidden();
    await expect(word).toHaveText('Off.');
    await expect(head.getByText('Nobody can withdraw.')).toBeVisible();
    await page.reload();
    await expect(word).toHaveText('Off.');

    // On: asks for a fresh code, as today.
    await codeWentStale(owner);
    await word.focus();
    await page.keyboard.press('Enter');
    await confirm
      .getByLabel(
        'Why is it safe to start again? Queued withdrawals start at once.',
      )
      .fill(REASON);
    await confirm.getByRole('button', { name: 'Switch on' }).click();
    const prompt = page.getByRole('dialog', { name: 'Enter a fresh code' });
    await expect(prompt).toBeVisible();
    await prompt.getByLabel('Authenticator code').fill(await codeFor(owner));
    await prompt.getByRole('button', { name: 'Continue' }).click();
    await expect(word).toHaveText('On.');
    await page.reload();
    await expect(word).toHaveText('On.');
    // Both changes went the same way as today's: in the audit log, with the reason.
    const rows = await sql<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_events WHERE reason = $1`,
      [REASON],
    );
    expect(Number(rows[0]?.n)).toBeGreaterThanOrEqual(2);
  });

  test('@alone Overview: an unread switch only switches off; a held Enter types nothing; a send in flight keeps the sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    // Today's read fails: the word says so, and holding it can only switch withdrawals off.
    await page.route('**/v1/ops/withdrawals-switch', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 'INTERNAL', message: 'e2e: unread' },
            }),
          })
        : route.fallback(),
    );
    const sent: unknown[] = [];
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/v1/ops/withdrawals-switch', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent.push(route.request().postDataJSON());
      await held;
      await route.continue();
    });
    await page.goto('/ops');
    const head = page.getByTestId('withdrawals-switch');
    const word = page.getByTestId('withdrawals-word');
    await expect(word).toHaveText('Unknown.');
    await expect(
      head.getByText('Hold the word to switch off all withdrawals'),
    ).toBeVisible();
    const confirm = page.getByRole('dialog', { name: 'Are you sure?' });
    const why = confirm.getByLabel('Why stop all withdrawals?');

    // The hold opens the confirm, asking today's switch-off question.
    const box = (await word.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(why).toBeVisible({ timeout: 4000 });
    await page.mouse.up();
    await expect(
      confirm.getByRole('button', { name: 'Switch off' }),
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();

    // Enter held down: its repeats land in the sheet but type nothing into the Why box.
    await word.focus();
    await page.keyboard.down('Enter');
    await expect(why).toBeFocused();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(why).toHaveValue('');

    // While the send is in flight, Escape and the backdrop leave the sheet open.
    await why.fill(REASON);
    await confirm.getByRole('button', { name: 'Switch off' }).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(confirm).toBeVisible();
    release();
    await expect(confirm).toBeHidden();
    expect(sent).toEqual([{ paused: true, reason: REASON }]);
    await expect(word).toHaveText('Off.');
    // Back on for the tests after this one, as afterAll does.
    await sql(`UPDATE withdrawals_switch SET paused = false`);
  });

  // The live payments hold (#481): the poster Overview asks with ?states=held, as today's /ops does,
  // so a hold reads "held", never "closed". Closed directly (the API keeps the switch 15 s).
  test('@alone Overview: with live payments held, Reliability says checkout is held', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('live_payments', false, 'staff', now(), 'e2e: the hold')
         ON CONFLICT (key) DO UPDATE SET enabled = false, source = 'staff'`,
    );
    try {
      const reliability = page.getByRole('region', { name: 'Reliability' });
      await expect(async () => {
        await page.goto('/ops');
        await expect(reliability.getByTestId('live-now')).toHaveText(
          'Live payments: held. Checkout closed for everyone.',
          { timeout: 3_000 },
        );
      }).toPass({ timeout: 60_000 });
      await expectAccessible(page);
    } finally {
      await sql(
        `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('live_payments', true, 'staff', now(), 'e2e: the hold')
         ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
      );
    }
  });

  test('@alone phone: the tab bar with the raised Approvals, nothing sideways, lite and reduced motion', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enrolOwner(page, testInfo);
    await page.goto('/ops?lite=1');
    const bar = page.locator('.dps-tabbar');
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'Issues' })).toBeVisible();
    await expect(bar.getByRole('link', { name: /^Approvals/ })).toBeVisible();
    await expect(bar.getByRole('link', { name: 'People' })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'More' })).toBeVisible();
    await expect(page.getByTestId('withdrawals-word')).toHaveText('On.');
    // Lite: the still poster, and the 3D scene is never tried.
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    await expect(page.locator('.dp-stage[data-tried]')).toHaveCount(0);
    await expect(page.locator('.dp-stage canvas')).toHaveCount(0);
    expect(await fitsViewport(page)).toBe(true);
  });
});
