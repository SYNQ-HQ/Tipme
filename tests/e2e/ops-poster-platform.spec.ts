import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { codeFor, enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's Platform group in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-platform): Switches, Providers, Email, Visibility and Market. Behaviour
// only: how they look is checked by eye on the PR's screenshots. Every change these pages make is
// held with page.route in the server's shapes (a switch, a provider), so nothing real changes;
// Market's observation is added and archived for real, as today's spec does.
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

type Switches = {
  switches: {
    key: string;
    label: string;
    on: boolean;
    money: boolean;
    notBuilt: boolean;
    waitingRequestId: string | null;
  }[];
  display: unknown[];
};

/**
 * The switches: today's real read once, then held here. A change answers as the server does (done
 * with the new list, or 202 waiting for a money switch) and is remembered, so nothing real flips.
 */
async function holdSwitches(page: Page) {
  const asked: { key: string; body: unknown }[] = [];
  let held: Switches | null = null;
  await page.route('**/v1/ops/switches**', async (route) => {
    const url = new URL(route.request().url());
    if (!held) {
      const real = await route.fetch({ method: 'GET' });
      held = ((await real.json()) as { data: Switches }).data;
    }
    const data = held;
    if (route.request().method() === 'POST') {
      const key = url.pathname.split('/').pop()!;
      const body = route.request().postDataJSON() as { on: boolean };
      asked.push({ key, body });
      const item = data.switches.find((s) => s.key === key)!;
      if (item.money) {
        item.waitingRequestId = randomUUID();
        return route.fulfill({
          status: 202,
          json: { data: { requestId: item.waitingRequestId } },
        });
      }
      item.on = body.on;
      return route.fulfill({ json: { data } });
    }
    return route.fulfill({ json: { data } });
  });
  return asked;
}

const NOW = new Date().toISOString();

/**
 * Email providers in the server's shapes: one active, one tested and ready to be made active. A
 * change waits for a second person, or with `lost`, goes through but its answer never arrives.
 */
async function holdProviders(page: Page, { lost = false } = {}) {
  const asked: unknown[] = [];
  let live = 'zeptomail';
  const card = (name: string, label: string, active: boolean) => ({
    name,
    label,
    active,
    sandbox: false,
    statusDetail: null,
    lastTest: active
      ? null
      : {
          status: 'confirmed',
          startedAt: NOW,
          confirmedAt: NOW,
          targetHint: 'o•••@example.com',
          messageStatus: 'sent',
          failureCode: null,
        },
    canActivate: !active,
    last24h: { sent: active ? 412 : 0, failed: 0, bounced: 0, complained: 0 },
    health: null,
  });
  await page.route('**/v1/ops/providers/mail**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/providers/mail/active')) {
      const body = route.request().postDataJSON() as { provider: string };
      asked.push(body);
      if (lost) {
        live = body.provider;
        return route.abort('connectionreset');
      }
      return route.fulfill({
        status: 202,
        json: { data: { requestId: randomUUID() } },
      });
    }
    if (url.pathname.endsWith('/providers/mail'))
      return route.fulfill({
        json: {
          data: {
            providers: [
              card('zeptomail', 'ZeptoMail', live === 'zeptomail'),
              card('brevo', 'Brevo', live === 'brevo'),
            ],
            overrides: [],
            changedAt: null,
            reason: null,
            failover: {
              configured: true,
              fixed: false,
              live,
              backup: live === 'zeptomail' ? 'brevo' : 'zeptomail',
            },
          },
        },
      });
    return route.continue();
  });
  return asked;
}

test("@alone with the switch off, Switches, Providers, Email, Visibility and Market are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  const main = page.getByRole('main');

  await page.goto('/ops/switches');
  await expect(
    main.getByRole('heading', { name: 'Switches', level: 1 }),
  ).toBeVisible();
  await expect(
    main
      .getByTestId('switch-page_studio')
      .getByRole('button', { name: /^Turn Page Studio (on|off)…$/ }),
  ).toBeVisible();
  await expect(main.getByRole('switch')).toHaveCount(0);
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();

  await page.goto('/ops/providers');
  await expect(
    main.getByRole('heading', { name: 'Providers', level: 1 }),
  ).toBeVisible();
  await expect(main.getByTestId('failover')).toBeVisible();
  await expect(main.getByTestId('payment-providers')).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/email');
  await expect(
    main.getByRole('heading', { name: 'Email', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Every email created in this period' }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/visibility');
  await expect(
    main.getByRole('heading', { name: 'Visibility', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('figure', { name: /How visitors arrive/ }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/market');
  await expect(
    main.getByRole('heading', { name: 'Market', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Add an observation' }),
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

  test('@alone Switches: the count, a switch held to Why and ON, a money switch sent for approval, Enter, and one that can’t be turned on', async ({
    page,
  }, testInfo) => {
    const asked = await holdSwitches(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/switches');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    const top = head(page, 'Switches');
    await expect(top.getByText('Switches · needs a fresh code')).toBeVisible();
    await expect(top.getByText('Switched on:', { exact: true })).toBeVisible();
    await expect(top.locator('.ops-big .dp-sr')).toHaveText(
      /^Switched on: \d+ of \d+$/,
    );
    const card = poster(page).getByRole('region', { name: 'Every switch' });
    // Today's display settings and limits stay as they are, below.
    await expect(
      poster(page).getByRole('heading', { name: 'What the web app shows' }),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    // Page Studio: holding asks for the other state.
    const studio = card.getByRole('switch', { name: 'Page Studio' });
    const wasOn = (await studio.getAttribute('aria-checked')) === 'true';
    await hold(page, studio);
    const confirm = page.getByTestId('switch-confirm');
    await expect(confirm).toBeVisible();
    const field = `Why turn Page Studio ${wasOn ? 'off' : 'on'}?`;
    await expect(confirm.getByLabel(field)).toBeFocused();
    expect(asked).toEqual([]);
    await confirm.getByLabel(field).fill(REASON);
    await confirm
      .getByRole('button', {
        name: `Turn ${wasOn ? 'off' : 'on'}`,
        exact: true,
      })
      .click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText(wasOn ? 'OFF' : 'ON');
    await expect(studio).toHaveAttribute('aria-checked', String(!wasOn));
    expect(asked).toEqual([
      { key: 'page_studio', body: { on: !wasOn, reason: REASON } },
    ]);

    // A money switch, from the keyboard: Enter opens the same sheet; it waits for a second person.
    const moneyRow = card
      .getByTestId(/^switch-/)
      .filter({ has: page.locator('.ops-tag.ops-bad') })
      .filter({ hasNot: page.getByText('Not built yet') })
      .first();
    const moneySwitch = moneyRow.getByRole('switch');
    const moneyLabel = (await moneySwitch.getAttribute('aria-label'))!;
    await moneySwitch.focus();
    await page.keyboard.press('Enter');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      'This moves money, so another qualified person approves.',
    );
    await confirm.getByRole('textbox').fill(REASON);
    await confirm.getByRole('button', { name: 'Ask for approval' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(card.getByText('Waiting for a second person')).toBeVisible();
    expect(asked[1]).toMatchObject({ body: { reason: REASON } });
    expect(asked[1]?.key).not.toBe('page_studio');
    expect(moneyLabel).not.toBe('');

    // Nothing built behind it: the switch can't be held, and says why.
    const team = card.getByTestId('switch-team_tips');
    await expect(team.getByRole('switch')).toBeDisabled();
    await expect(card.getByTestId('switch-not-built').first()).toHaveText(
      'Nothing is built behind this switch yet, so it can’t be turned on.',
    );

    // A switch's name opens its facts and history.
    await card.getByRole('button', { name: /^Page Studio/ }).click();
    const sheet = page.getByTestId('switch-sheet');
    await expect(sheet.getByTestId('switch-state')).toHaveText(
      wasOn ? 'Off' : 'On',
    );
    await expect(sheet).toContainText('setting.');
  });

  test('@alone Switches: a lost answer that went through, or a failed re-read, closes the sheet; a fresh code goes through the same sheet', async ({
    page,
  }, testInfo) => {
    // The real read once, then held here. Each POST does what `next` says; a GET answers `reads`.
    const asked: { key: string; body: { on: boolean } }[] = [];
    let held: Switches | null = null;
    let next: 'lost' | 'fresh' | 'done' = 'lost';
    let reads: 'ok' | 'fail' = 'ok';
    await page.route('**/v1/ops/switches**', async (route) => {
      if (!held) {
        const real = await route.fetch({ method: 'GET' });
        held = ((await real.json()) as { data: Switches }).data;
      }
      const data = held;
      if (route.request().method() === 'POST') {
        const key = new URL(route.request().url()).pathname.split('/').pop()!;
        const body = route.request().postDataJSON() as { on: boolean };
        asked.push({ key, body });
        if (next === 'fresh') {
          next = 'done';
          return route.fulfill({
            status: 403,
            json: {
              error: {
                code: 'FRESH_CODE_REQUIRED',
                message: 'Enter a code from your authenticator to do this.',
              },
            },
          });
        }
        data.switches.find((s) => s.key === key)!.on = body.on;
        // It went through, but the answer never arrives.
        if (next === 'lost') return route.abort('connectionreset');
        return route.fulfill({ json: { data } });
      }
      if (reads === 'fail')
        return route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL', message: 'e2e: unread' } },
        });
      return route.fulfill({ json: { data } });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = await enrolOwner(page, testInfo);
    await page.goto('/ops/switches');
    const card = poster(page).getByRole('region', { name: 'Every switch' });
    const confirm = page.getByTestId('switch-confirm');
    const studio = card.getByRole('switch', { name: 'Page Studio' });
    const turn = async (to: boolean) => {
      await hold(page, studio);
      await expect(confirm).toBeVisible();
      await confirm.getByRole('textbox').fill(REASON);
      await confirm
        .getByRole('button', { name: `Turn ${to ? 'on' : 'off'}`, exact: true })
        .click();
    };

    // A: the answer is lost; the re-read shows it changed. The sheet can't send it again.
    const wasOn = (await studio.getAttribute('aria-checked')) === 'true';
    await turn(!wasOn);
    await expect(studio).toHaveAttribute('aria-checked', String(!wasOn));
    await expect(confirm).toBeHidden();
    await page.waitForTimeout(500);
    expect(asked).toEqual([
      { key: 'page_studio', body: { on: !wasOn, reason: REASON } },
    ]);

    // B: the answer is lost and the re-read fails: only the error shows, and the sheet goes.
    reads = 'fail';
    await turn(wasOn);
    await expect(
      poster(page).getByText('Couldn’t load the switches'),
    ).toBeVisible();
    await expect(confirm).toBeHidden();
    expect(asked).toHaveLength(2);

    // A refusal asking for a fresh code: today's prompt, then the same sheet's change sent once more.
    reads = 'ok';
    await poster(page).getByRole('button', { name: 'Try again' }).click();
    await expect(card).toBeVisible();
    const now = (await studio.getAttribute('aria-checked')) === 'true';
    next = 'fresh';
    await turn(!now);
    const prompt = page.getByRole('dialog', { name: 'Enter a fresh code' });
    await expect(prompt).toBeVisible();
    await prompt.getByLabel('Authenticator code').fill(await codeFor(owner));
    await prompt.getByRole('button', { name: 'Continue' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText(now ? 'OFF' : 'ON');
    await expect(studio).toHaveAttribute('aria-checked', String(!now));
    expect(asked.slice(2)).toEqual([
      { key: 'page_studio', body: { on: !now, reason: REASON } },
      { key: 'page_studio', body: { on: !now, reason: REASON } },
    ]);
  });

  // The live payments hold (#481): the row says what today's Switches card says. Off is real (it
  // closes alone, at once); on is only opened and cancelled. Reopened directly in finally.
  test('@alone Switches: Live payments turns off at once, then asks for approval to turn on, and replaces no setting', async ({
    page,
  }, testInfo) => {
    const HINT =
      'Turning this off closes checkout at once. Turning it back on asks a second person when one is available.';
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    try {
      await page.goto('/ops/switches');
      const card = poster(page).getByRole('region', { name: 'Every switch' });
      const live = card.getByRole('switch', { name: 'Live payments' });
      const confirm = page.getByTestId('switch-confirm');
      await expect(live).toHaveAttribute('aria-checked', 'true');

      // Its facts: no "Replaces the null setting" (it replaced no variable).
      await card.getByRole('button', { name: /^Live payments/ }).click();
      const sheet = page.getByTestId('switch-sheet');
      await expect(sheet.getByTestId('switch-state')).toHaveText('On');
      await expect(sheet.getByText(/Replaces the/)).toHaveCount(0);
      await expect(sheet.getByText('Setting it replaces')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();

      // Off: "Turn off now", with today's hint, done by this one person.
      await hold(page, live);
      await expect(confirm).toBeVisible();
      await expect(confirm.getByText(HINT)).toBeVisible();
      await expect(confirm).not.toContainText('another qualified person');
      await confirm
        .getByLabel('Why turn Live payments off?')
        .fill('Partner is charging cards twice');
      await confirm
        .getByRole('button', { name: 'Turn off now', exact: true })
        .click();
      await expect(confirm).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveText('OFF');
      await expect(live).toHaveAttribute('aria-checked', 'false');
      await expect(card.getByText('Waiting for a second person')).toHaveCount(
        0,
      );

      // Held: turning on asks for approval, with the same hint. Cancel sends nothing.
      await page.reload();
      await expect(live).toHaveAttribute('aria-checked', 'false');
      await hold(page, live);
      await expect(confirm).toBeVisible();
      await expect(confirm.getByText(HINT)).toBeVisible();
      await expect(
        confirm.getByRole('button', { name: 'Ask for approval' }),
      ).toBeVisible();
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirm).toBeHidden();
      await expectAccessible(page);
    } finally {
      await sql(
        `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('live_payments', true, 'staff', now(), 'e2e: the hold')
         ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
      );
    }
  });

  test('@alone Providers: where mail goes now, the table, and a provider held to make active, sent for approval', async ({
    page,
  }, testInfo) => {
    const asked = await holdProviders(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/providers');
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    const top = head(page, 'Providers');
    await expect(
      top.getByText('Email is going out through', { exact: true }),
    ).toBeVisible();
    await expect(top.getByTestId('providers-live')).toHaveText('ZeptoMail.');
    await expect(top).toContainText('Failover is automatic.');
    const table = poster(page).getByRole('table', { name: 'Email providers' });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Provider',
      'State',
      'Last test',
      'Sent, 24 h',
    ]);
    await expect(
      table.getByRole('row').filter({ hasText: 'ZeptoMail' }),
    ).toContainText('Active');
    await expect(
      table.getByRole('row').filter({ hasText: 'Brevo' }),
    ).toContainText('Standby');
    // Today's cards stay, for today's permissions.
    await expect(poster(page).getByTestId('failover')).toBeVisible();
    await expect(poster(page).getByTestId('payment-providers')).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    await table.getByRole('button', { name: 'Brevo. Open' }).click();
    const sheet = page.getByTestId('provider-sheet');
    await expect(sheet).toContainText('Last 24 hours: 0 sent');
    await expect(
      sheet.getByRole('button', { name: 'Send test' }),
    ).toBeVisible();
    await hold(
      page,
      sheet.getByRole('button', { name: 'Hold to make Brevo active' }),
    );
    await expect(sheet).toContainText(
      'Are you sure? Brevo becomes the active provider.',
    );
    await sheet.getByLabel('Why are you switching?').fill(REASON);
    await sheet.getByRole('button', { name: 'Switch provider' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(
      poster(page).getByText('Waiting for a second person'),
    ).toBeVisible();
    expect(asked).toEqual([{ provider: 'brevo', reason: REASON }]);
  });

  test('@alone Providers: a lost answer that made the provider active takes its confirm away', async ({
    page,
  }, testInfo) => {
    const asked = await holdProviders(page, { lost: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/providers');
    const table = poster(page).getByRole('table', { name: 'Email providers' });
    await table.getByRole('button', { name: 'Brevo. Open' }).click();
    const sheet = page.getByTestId('provider-sheet');
    await hold(
      page,
      sheet.getByRole('button', { name: 'Hold to make Brevo active' }),
    );
    await sheet.getByLabel('Why are you switching?').fill(REASON);
    await sheet.getByRole('button', { name: 'Switch provider' }).click();
    // The re-read shows Brevo active: no confirm is left to send it again, as today's card.
    await expect(poster(page).getByTestId('providers-live')).toHaveText(
      'Brevo.',
    );
    await expect(sheet).not.toContainText('Are you sure?');
    await expect(
      sheet.getByRole('button', { name: 'Switch provider' }),
    ).toHaveCount(0);
    expect(asked).toEqual([{ provider: 'brevo', reason: REASON }]);
  });

  test('@alone the provider test link keeps today’s page on the card', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/providers/confirm');
    const card = page.locator('.ops-frame__content');
    await expect(
      card.getByRole('heading', { name: 'Provider test', level: 1 }),
    ).toBeVisible();
    await expect(card).toContainText('This link doesn’t work');
    await expect(
      card.getByRole('link', { name: 'Back to Providers' }),
    ).toBeVisible();
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
  });

  test('@alone Email, Visibility and Market: their heads, an email’s sheet, the channels, and an observation added and archived', async ({
    page,
  }, testInfo) => {
    // A visit from a QR code, so there is at least one channel.
    const visitor = await page.context().browser()!.newContext();
    const scan = await visitor.newPage();
    await scan.goto('/@ada?src=qr');
    await expect(scan).toHaveURL(/\/@ada$/);
    await visitor.close();

    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);

    // Email: signing in sent a code, so this month has at least one email.
    await page.goto('/ops/email');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    const email = head(page, 'Email');
    await expect(
      email.getByText('Sent this month:', { exact: true }),
    ).toBeVisible();
    await expect(email.locator('.ops-big .dp-sr')).toHaveText(
      /^Sent this month: \d+$/,
    );
    await expect(email.getByText('Spam complaints')).toBeVisible();
    await poster(page)
      .getByRole('combobox', { name: 'Period', exact: true })
      .selectOption('today');
    await expect(email.getByText('Sent today:', { exact: true })).toBeVisible();
    const emails = poster(page).getByRole('table', { name: 'Emails' });
    await expect(emails.getByRole('columnheader')).toHaveText([
      'To',
      'Kind',
      'State',
      'When',
    ]);
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    await emails.getByRole('row').nth(1).getByRole('button').click();
    const sheet = page.getByTestId('email-sheet');
    await expect(sheet).toContainText('To ');
    await expect(
      sheet.getByRole('button', { name: 'View email' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // Visibility: read-only.
    await page.goto('/ops/visibility');
    await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
    const visits = head(page, 'Visibility');
    await expect(visits.getByText(/^Visibility · \d+ days$/)).toBeVisible();
    await expect(visits.locator('.ops-big .dp-sr')).toHaveText(/^Visits: \d+$/);
    const channels = poster(page).getByRole('table', {
      name: 'How visitors arrive',
    });
    await expect(channels.getByRole('columnheader')).toHaveText([
      'Came from',
      'Visits',
      'Share',
    ]);
    await expect(channels).toContainText('QR code');
    await expect(
      poster(page).getByRole('heading', { name: 'Most visited pages' }),
    ).toBeVisible();
    await expectAccessible(page);

    // Market: added through today's form in a sheet, opened, and archived.
    await page.goto('/ops/market');
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    await expect(
      head(page, 'Market').getByText('Observations:', { exact: true }),
    ).toBeVisible();
    const name = `Rival${Date.now().toString(36)}${testInfo.workerIndex}`;
    await poster(page).getByRole('button', { name: 'Add…' }).click();
    const add = page.getByTestId('market-add-sheet');
    await add.getByLabel('Date observed').fill('2026-12-01');
    await add.getByLabel('Name').fill(name);
    await add.getByLabel('What was measured').fill('Fee %');
    await add.getByLabel('Value (optional)').fill('6');
    await add.getByLabel('Source link').fill('https://rival.example/pricing');
    await add.getByRole('button', { name: 'Save observation' }).click();
    await expect(add.getByText('Observation saved.')).toBeVisible();
    await page.keyboard.press('Escape');
    const observations = poster(page).getByRole('table', {
      name: 'Observations',
    });
    const row = observations.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText(`${name} · Fee %6Competitor1 Dec`);
    await expectAccessible(page);
    await row
      .getByRole('button', { name: `${name} · Fee %, 1 Dec. Open` })
      .click();
    const opened = page.getByTestId('market-sheet');
    await expect(
      opened.getByRole('link', { name: `Source for ${name}` }),
    ).toHaveAttribute('href', 'https://rival.example/pricing');
    await opened.getByRole('button', { name: 'Archive' }).click();
    await expect(opened).toBeHidden();
    await expect(row).toHaveCount(0);
  });

  test('@alone a role without the platform permissions sees no switch, no provider change and no way to add an observation', async ({
    page,
  }, testInfo) => {
    await holdProviders(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const person = await enrolOwner(page, testInfo);
    const [role] = await sql<{ id: string }>(
      `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
      [`pl-${randomUUID().slice(0, 8)}`],
    );
    for (const permission of ['issues.view', 'analytics.view'])
      await sql(
        'INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)',
        [role!.id, permission],
      );
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [role!.id, person.email],
    );

    // Switches: the server refuses the read (switches.manage), so there is nothing to hold.
    await page.goto('/ops/switches');
    await expect(
      poster(page).getByText('Couldn’t load the switches'),
    ).toBeVisible();
    await expect(poster(page).getByRole('switch')).toHaveCount(0);

    // Providers: the table reads; no test, no make active, none of today's changes.
    await page.goto('/ops/providers');
    const table = poster(page).getByRole('table', { name: 'Email providers' });
    await table.getByRole('button', { name: 'Brevo. Open' }).click();
    const sheet = page.getByTestId('provider-sheet');
    await expect(sheet).toContainText('Last 24 hours: 0 sent');
    await expect(sheet.getByRole('button', { name: 'Send test' })).toHaveCount(
      0,
    );
    await expect(
      sheet.getByRole('button', { name: /^Hold to make/ }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(
      poster(page).getByRole('button', { name: 'Fix the active provider' }),
    ).toHaveCount(0);
    await expect(poster(page).getByTestId('payment-providers')).toHaveCount(0);

    // Market: the observations read (analytics.view); nothing can be added or archived.
    await page.goto('/ops/market');
    await expect(
      head(page, 'Market').getByText('Observations:', { exact: true }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('button', { name: 'Add…' }),
    ).toHaveCount(0);
  });
});
