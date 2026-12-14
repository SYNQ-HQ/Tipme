import { randomInt, randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { seedGift, seedOrganisation, seedOwner } from './giving-fixtures';
import { enrolOwner, noOtherStaff, sql } from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's Giving pages in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-giving): the organisations, an organisation, the verifications, the fees,
// the limits, the settings, the Giving Pro price and the gift lookup. Behaviour only: how they look
// is checked by eye on the PR's screenshots. The e2e stack runs with the `giving` switch on (as
// giving-ops.spec.ts). Verify and Pause are real on seeded organisations (a lone admin acts at
// once); the fee change is answered with page.route in the server's shapes, so no rate changes.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, and a lone admin's
// verify needs nobody else on staff. Serial in one worker: the switch-off test first, then the
// rest with it on.
test.describe.configure({ mode: 'serial' });
// Each test walks several pages with an accessibility scan on each.
test.setTimeout(120_000);

const REASON = 'Checked the registered name and number today';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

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

const poster = (page: Page) => page.locator('main.dps.ops-dps');
const head = (page: Page, title: string) =>
  poster(page).getByRole('region', { name: title });

/** Holds a pill with the mouse: a short press does nothing, 0.9 s opens what it opens. */
async function hold(page: Page, pill: ReturnType<Page['getByRole']>) {
  await pill.scrollIntoViewIfNeeded();
  const box = (await pill.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

/** A pending organisation whose details were sent: what staff verify (as giving-ops.spec.ts). */
async function sentOrganisation() {
  const name = `Hope Chapel ${randomUUID().slice(0, 6)}`;
  const org = await seedOrganisation({
    owner: await seedOwner(),
    status: 'pending',
    name,
  });
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, registered_name, registration_number,
       submitted_by, submitted_at)
     VALUES ($1, $2, 'submitted', 'Example Giving Trust Ltd', 'IT-000000', $3, now())`,
    [randomUUID(), org.organisationId, org.ownerId],
  );
  return { ...org, name };
}

/** Takes a test's sent submission out of the shared queue when it ends (as giving-ops.spec.ts). */
const leaveQueue = (organisationId: string) =>
  sql(
    `UPDATE giving_verifications SET state = 'more_needed', staff_note = 'Test cleanup', decided_at = now()
      WHERE organisation_id = $1 AND state = 'submitted'`,
    [organisationId],
  );

/**
 * Holds every verify and request-more POST until released, then refuses it as the server does when
 * the organisation stopped waiting: nothing changes, and the count says how many were sent.
 */
async function holdRefused(page: Page) {
  const asked = { verify: 0, 'request-more': 0 };
  const gates: Record<keyof typeof asked, (() => void)[]> = {
    verify: [],
    'request-more': [],
  };
  for (const kind of ['verify', 'request-more'] as const)
    await page.route(
      `**/v1/ops/giving/organisations/*/${kind}`,
      async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        asked[kind] += 1;
        await new Promise<void>((go) => gates[kind].push(go));
        await route.fulfill({
          status: 409,
          json: {
            error: { code: 'GIVING_NOT_WAITING', message: 'Not waiting' },
          },
        });
      },
    );
  return {
    asked: (kind: keyof typeof asked) => asked[kind],
    release: (kind: keyof typeof asked) => {
      for (const go of gates[kind].splice(0)) go();
    },
  };
}

/** Mid-send: Escape, Cancel and Close; the sheet stays and neither button can be pressed. */
async function triesToLeave(
  page: Page,
  sheet: ReturnType<Page['getByTestId']>,
) {
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await expect(sheet.getByRole('button', { name: 'Close' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Cancel' }).click({ force: true });
  await sheet.getByRole('button', { name: 'Close' }).click({ force: true });
  await expect(sheet).toBeVisible();
}

const giftReference = () => {
  const part = () =>
    Array.from({ length: 4 }, () => CROCKFORD[randomInt(32)]).join('');
  return `TMG-${part()}-${part()}`;
};

test("@alone with the switch off, every Giving page is today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  const name = `Grace ${randomUUID().slice(0, 6)}`;
  const org = await seedOrganisation({ owner: await seedOwner(), name });
  const main = page.getByRole('main');
  const today = async (path: string, heading: string) => {
    await page.goto(path);
    await expect(
      main.getByRole('heading', { name: heading, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('.dps')).toHaveCount(0);
    await expect(page.locator('.ops-frame__content')).toBeVisible();
    // Today's tabs, as today's list.
    await expect(
      page
        .getByRole('navigation', { name: 'Giving' })
        .getByRole('listitem')
        .first(),
    ).toBeVisible();
  };
  await today('/ops/giving', 'Giving');
  await expect(main.getByTestId('ops-giving-organisations')).toBeVisible();
  await today('/ops/giving/verifications', 'Verifications');
  await today('/ops/giving/gifts', 'Gift lookup');
  await expect(main.getByRole('button', { name: 'Find gift' })).toBeVisible();
  await today('/ops/giving/settings', 'Giving settings');
  await expect(
    main.getByRole('button', { name: 'Save settings' }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Default route for new organisations' }),
  ).toBeVisible();
  await today('/ops/giving/fees', 'Giving fees');
  await expect(main.getByTestId('giving-fees-live')).toBeVisible();
  await expect(main.getByLabel('Free plan fee (%)')).toBeVisible();
  await today('/ops/giving/limits', 'Giving limits');
  await expect(main.getByLabel('Daily withdrawal limit (₦)')).toBeVisible();
  await today('/ops/giving/pro-price', 'Giving Pro price');
  await today(`/ops/giving/organisations/${org.organisationId}`, name);
  await expect(
    main.getByRole('button', { name: 'Pause this organisation…' }),
  ).toBeVisible();
  await expect(main.getByTestId('org-money')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails: today's admin for the lane's later tests.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone Giving: the giant count, stamps, pills, a row’s sheet, then the organisation as a poster, paused when held', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const name = `Grace ${randomUUID().slice(0, 6)}`;
    const org = await seedOrganisation({ owner: await seedOwner(), name });

    // The giant counts what its words say, as Verifications' own count of the same list.
    const sent = await sentOrganisation();
    await page.goto('/ops/giving/verifications');
    const queued = head(page, 'Verifications').locator(
      '.ops-big span[aria-hidden="true"]',
    );
    await expect(queued).toHaveText(/^\d+$/);
    const waiting = await queued.innerText();
    expect(Number(waiting)).toBeGreaterThan(0);

    await page.goto('/ops/giving');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    const top = head(page, 'Giving');
    await expect(
      top.getByText('Sent, waiting for staff:', { exact: true }),
    ).toBeVisible();
    await expect(top.locator('.ops-big span[aria-hidden="true"]')).toHaveText(
      waiting,
    );
    await leaveQueue(sent.organisationId);
    await expect(top.getByTestId('giving-overview')).toContainText('Verified');
    // Today's "Waiting to be verified" tile (details sent or not) is the stamp that opens the queue.
    await expect(
      top.getByRole('link', { name: /Waiting to be verified/ }),
    ).toHaveAttribute('href', '/ops/giving/verifications');
    // Today's tabs as pills, the one open marked.
    const pills = poster(page).getByRole('navigation', { name: 'Giving' });
    await expect(pills.getByRole('link')).toHaveText([
      'Organisations',
      'Verifications',
      'Gift lookup',
      'Settings',
      'Fees',
      'Limits',
      'Pro price',
    ]);
    await expect(
      pills.getByRole('link', { name: 'Organisations' }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(pills.getByRole('listitem')).toHaveCount(0);

    await poster(page).getByLabel('Name or web address').fill(name);
    const table = poster(page).getByRole('table', { name: 'Organisations' });
    const row = table.locator('tbody tr').filter({ hasText: name });
    await expect(row).toContainText(`/give/${org.slug}`);
    await expect(row).toContainText('Verified');
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    await row.getByRole('button', { name: `${name}. Open` }).click();
    const sheet = page.getByTestId('giving-organisation-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('Address on TipMe');
    await sheet.getByRole('link', { name: 'Open the organisation' }).click();

    await expect(page).toHaveURL(
      new RegExp(`/ops/giving/organisations/${org.organisationId}$`),
    );
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    // Next keeps the list mounted, hidden: its sheet must not stay open as a modal over this page.
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const orgHead = head(page, name);
    await expect(orgHead.getByTestId('giving-organisation-word')).toHaveText(
      'Verified.',
    );
    // Today's sections and panels, on the calm card.
    const card = poster(page).locator('.ops-today');
    await expect(card.getByRole('heading', { name: 'Details' })).toBeVisible();
    await expect(
      card.getByRole('heading', { name: 'Gift route' }),
    ).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Contact' })).toBeVisible();
    await expect(card.getByTestId('org-money')).toBeVisible();
    await expect(
      pills.getByRole('link', { name: 'Organisations' }),
    ).toHaveAttribute('aria-current', 'page');
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    // Pause is destructive: a red hold, then today's Why in a sheet; it applies at once.
    const pause = orgHead.getByRole('button', {
      name: `Hold to pause ${name}`,
    });
    await expect(pause).toHaveAttribute('data-tone', 'bad');
    await pause.click();
    await expect(page.getByTestId('giving-organisation-confirm')).toBeHidden();
    await hold(page, pause);
    const confirm = page.getByTestId('giving-organisation-confirm');
    await expect(confirm.getByLabel('Why pause it?')).toBeVisible();
    await confirm.getByLabel('Why pause it?').fill(REASON);
    await confirm
      .getByRole('button', { name: 'Pause this organisation' })
      .click();
    await expect(page.locator('.ops-slam')).toHaveText('PAUSED');
    await expect(confirm).toBeHidden();
    await expect(orgHead.getByTestId('giving-organisation-word')).toHaveText(
      'Paused.',
    );
    await expect(poster(page).getByTestId('action-outcome')).toBeFocused();
    const [status] = await sql<{ status: string }>(
      'SELECT status FROM giving_organisations WHERE id = $1',
      [org.organisationId],
    );
    expect(status!.status).toBe('suspended');
    await expect(
      orgHead.getByRole('button', { name: 'Restore this organisation…' }),
    ).toBeVisible();
  });

  test('@alone Verifications: a row’s sheet, Verify held before today’s Why, a lone admin verifies it', async ({
    page,
  }, testInfo) => {
    await noOtherStaff();
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const org = await sentOrganisation();
    try {
      await page.goto('/ops/giving/verifications');
      const top = head(page, 'Verifications');
      await expect(
        top.getByText('Sent, waiting for staff:', { exact: true }),
      ).toBeVisible();
      await expect(top.locator('.ops-big span[aria-hidden="true"]')).toHaveText(
        /^\d+\+?$/,
      );
      const table = poster(page).getByRole('table', { name: 'Verifications' });
      const row = table.locator('tbody tr').filter({ hasText: org.name });
      await expect(row).toContainText('Sent, waiting for staff');
      await expectAccessible(page);
      expect(await fitsViewport(page)).toBe(true);
      await row.getByRole('button', { name: `${org.name}. Open` }).click();
      const sheet = page.getByTestId('giving-verification-sheet');
      await expect(sheet).toBeVisible();
      const pill = sheet.getByRole('button', {
        name: `Hold to verify ${org.name}`,
      });
      // A short press does nothing; held 0.9 s, today's Why opens in place.
      const box = (await pill.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(300);
      await page.mouse.up();
      await expect(sheet.getByLabel('What did you check?')).toHaveCount(0);
      await hold(page, pill);
      await sheet.getByLabel('What did you check?').fill(REASON);
      await sheet
        .getByRole('button', { name: 'Verify this organisation' })
        .click();
      await expect(page.locator('.ops-slam')).toHaveText('VERIFIED');
      // The outcome is said, and focused, in the open sheet; the row shows what changed.
      const said = sheet.getByTestId('action-outcome');
      await expect(said).toContainText('Done, without a second person');
      await expect(said).toBeFocused();
      await expect(sheet).toContainText('Verified');
      await expect(
        sheet.getByRole('button', { name: /^Hold to verify/ }),
      ).toHaveCount(0);
      const [status] = await sql<{ status: string }>(
        'SELECT status FROM giving_organisations WHERE id = $1',
        [org.organisationId],
      );
      expect(status!.status).toBe('verified');
    } finally {
      await leaveQueue(org.organisationId);
    }
  });

  test('@alone Verifications: after Verify’s own 503 the queue is read again without the row, so the Why closes and its refusal is said', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const org = await sentOrganisation();
    // An answer that could mean it happened: today's page reads the queue again.
    await page.route('**/v1/ops/giving/organisations/*/verify', (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'x' } },
      }),
    );
    try {
      await page.goto('/ops/giving/verifications');
      const table = poster(page).getByRole('table', { name: 'Verifications' });
      await table
        .locator('tbody tr')
        .filter({ hasText: org.name })
        .getByRole('button', { name: `${org.name}. Open` })
        .click();
      const sheet = page.getByTestId('giving-verification-sheet');
      // Enter opens today's Why at once.
      await sheet
        .getByRole('button', { name: `Hold to verify ${org.name}` })
        .focus();
      await page.keyboard.press('Enter');
      await sheet.getByLabel('What did you check?').fill(REASON);
      // Meanwhile the organisation is sent back: it leaves this list.
      await leaveQueue(org.organisationId);
      await sheet
        .getByRole('button', { name: 'Verify this organisation' })
        .click();
      await expect(sheet).toBeHidden();
      await expect(page.locator('.ops-slam')).toHaveCount(0);
      const note = poster(page).getByTestId('giving-stale');
      await expect(note).toContainText('Not done');
      await expect(note).toBeFocused();
      await expect(
        table.locator('tbody tr').filter({ hasText: org.name }),
      ).toHaveCount(0);
    } finally {
      await leaveQueue(org.organisationId);
    }
  });

  test('@alone Fees: the giant fees and the ₦10,000 gift, today’s checks, then held, confirmed and sent for approval', async ({
    page,
  }, testInfo) => {
    const asked: unknown[] = [];
    let waiting: string | null = null;
    const NOW = new Date().toISOString();
    await page.route('**/v1/ops/giving/fees', async (route: Route) => {
      if (route.request().method() === 'POST') {
        asked.push(route.request().postDataJSON());
        waiting = randomUUID();
        return route.fulfill({
          status: 202,
          json: { data: { requestId: waiting } },
        });
      }
      return route.fulfill({
        json: {
          data: {
            current: {
              freeBps: 500,
              proBps: 300,
              source: 'setting',
              effectiveFrom: NOW,
            },
            history: [
              {
                id: randomUUID(),
                freeBps: 500,
                proBps: 300,
                effectiveFrom: NOW,
                setBy: null,
                approvedBy: null,
                reason: 'Starting fees',
                createdAt: NOW,
              },
            ],
            limits: { minBps: 150, maxBps: 1000 },
            waitingRequestId: waiting,
          },
        },
      });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/giving/fees');
    const top = head(page, 'Giving fees');
    await expect(top.getByText('TipMe keeps', { exact: true })).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText('5%Free3%Pro');
    const example = poster(page).getByRole('region', {
      name: 'What a ₦10,000 gift looks like',
    });
    await expect(example).toContainText('TipMe keeps ₦500');
    await expect(example).toContainText('₦9,500');
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    const change = poster(page).getByRole('region', { name: 'Change a fee' });
    const pill = change.getByRole('button', {
      name: 'Hold to ask for this change: the Giving fees',
    });
    const confirm = page.getByTestId('giving-fees-confirm');
    // Today's checks first, in today's words: no sheet.
    await change.getByLabel('Pro plan').fill('6');
    await change.getByLabel('Why? This goes in the audit log.').fill(REASON);
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      change.getByText('Pro’s fee can’t be higher than Free’s.'),
    ).toBeVisible();
    await expect(confirm).toBeHidden();
    await change.getByLabel('Pro plan').fill('3');
    await change.getByLabel('Free plan').fill('4.5');
    await hold(page, pill);
    await expect(confirm).toContainText(
      'Ask for TipMe to keep 4.5% on Free and 3% on Pro, for new gifts. It keeps 5% and 3% now.',
    );
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(confirm).toBeHidden();
    // Today's request, word for word.
    expect(asked).toEqual([{ freeBps: '450', proBps: '300', reason: REASON }]);
    await expect(
      poster(page).getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('table', { name: 'Giving fee history' }),
    ).toContainText('Starting fees');
  });

  test('@alone Gift lookup: today’s check, then the gift as a row that opens its sheet, never the giver', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const org = await seedOrganisation({
      owner: await seedOwner(),
      name: `Grace ${randomUUID().slice(0, 6)}`,
    });
    const { giftId } = await seedGift({
      organisationId: org.organisationId,
      categoryId: org.categories['offering']!,
      status: 'successful',
      method: 'card',
      amountMinor: 750_000,
    });
    const reference = giftReference();
    await sql(`UPDATE giving_gifts SET reference = $1 WHERE id = $2`, [
      reference,
      giftId,
    ]);

    await page.goto('/ops/giving/gifts');
    const top = head(page, 'Gift lookup');
    await expect(top.locator('.ops-big span[aria-hidden="true"]')).toHaveText(
      '—',
    );
    const find = poster(page).getByRole('region', { name: 'Find a gift' });
    await find.getByLabel('Gift reference').fill('TMG-1234');
    await find.getByRole('button', { name: 'Find gift' }).click();
    await expect(find).toContainText(
      'Write the whole reference, like TMG-7K2Q-9XJD.',
    );
    await find.getByLabel('Gift reference').fill(reference.toLowerCase());
    await find.getByRole('button', { name: 'Find gift' }).click();
    await expect(top.locator('.ops-big')).toHaveText('₦7,500');
    const table = poster(page).getByRole('table', { name: 'Gift' });
    await expect(table).toContainText(reference);
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    await table.getByRole('button', { name: `${reference}. Open` }).click();
    const sheet = page.getByTestId('ops-gift');
    await expect(sheet).toContainText('Offering');
    await expect(sheet).toContainText('e***@example.com');
    await expect(sheet).toContainText('Card');
    // The fixture's giver name and note never reach staff here.
    await expect(page.getByRole('main')).not.toContainText('Example Giver');
    await expect(page.getByRole('main')).not.toContainText(
      'Example private note',
    );
  });

  test('@alone Settings and Limits: the giant answers, and today’s checks before any sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/giving/settings');
    const top = head(page, 'Giving settings');
    await expect(
      top.getByText('The largest gift is', { exact: true }),
    ).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText(/^(None\.|₦[\d,]+)$/);
    const change = poster(page).getByRole('region', {
      name: 'Change the settings',
    });
    await change.getByLabel('Why? This goes in the audit log.').fill(REASON);
    await change
      .getByRole('button', { name: /^Hold to save settings/ })
      .focus();
    await page.keyboard.press('Enter');
    // The values in force: nothing to save, and no sheet.
    await expect(
      change.getByText('Nothing to save: these are the settings in force.'),
    ).toBeVisible();
    await expect(page.getByTestId('giving-settings-confirm')).toBeHidden();
    const route = poster(page).getByRole('region', {
      name: 'Default route for new organisations',
    });
    await expect(route.getByRole('radio', { checked: true })).toHaveCount(1);
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    await page.goto('/ops/giving/limits');
    const limits = head(page, 'Giving limits');
    await expect(
      limits.getByText('Daily withdrawal limit', { exact: true }),
    ).toBeVisible();
    await expect(limits.locator('.ops-big')).toHaveText(/^₦[\d,]+$/);
    const form = poster(page).getByRole('region', {
      name: 'Change the limits',
    });
    await form.getByLabel('Release wait (hours)').fill('1000');
    await form.getByLabel('Why? This goes in the audit log.').fill(REASON);
    await form.getByRole('button', { name: /^Hold to ask/ }).focus();
    await page.keyboard.press('Enter');
    await expect(
      form.getByText('Release wait (hours): write a whole number.'),
    ).toBeVisible();
    await expect(page.getByTestId('giving-limits-confirm')).toBeHidden();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    await page.goto('/ops/giving/pro-price');
    await expect(
      head(page, 'Giving Pro price').getByText(
        'One month of Giving Pro costs',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('button', {
        name: 'Hold to ask for this change: Giving Pro',
      }),
    ).toBeVisible();
  });

  test('@alone mid-send, Verify and Ask for more keep their sheet: Escape, Cancel and Close do nothing, one request, and its refusal is said', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const org = await sentOrganisation();
    const held = await holdRefused(page);
    try {
      // The organisation's page: Ask for more's own sheet.
      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      const orgHead = head(page, org.name);
      await orgHead.getByRole('button', { name: 'Ask for more…' }).click();
      const more = page.getByTestId('giving-ask-more');
      await more
        .getByLabel('What should the organisation send or change?')
        .fill('Send the registration certificate again.');
      await more.getByLabel('Why are you asking?').fill(REASON);
      await more.getByRole('button', { name: 'Send the request' }).click();
      await expect.poll(() => held.asked('request-more')).toBe(1);
      await triesToLeave(page, more);
      held.release('request-more');
      await expect(more).toContainText('isn’t waiting on staff any more');
      expect(held.asked('request-more')).toBe(1);
      await more.getByRole('button', { name: 'Cancel' }).click();
      await expect(more).toBeHidden();

      // Verify's Why, in the Are you sure? sheet.
      const pill = orgHead.getByRole('button', {
        name: `Hold to verify ${org.name}`,
      });
      await pill.focus();
      await page.keyboard.press('Enter');
      const confirm = page.getByTestId('giving-organisation-confirm');
      await confirm.getByLabel('What did you check?').fill(REASON);
      await confirm
        .getByRole('button', { name: 'Verify this organisation' })
        .click();
      await expect.poll(() => held.asked('verify')).toBe(1);
      await triesToLeave(page, confirm);
      held.release('verify');
      await expect(confirm).toContainText('isn’t waiting on staff any more');
      expect(held.asked('verify')).toBe(1);
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirm).toBeHidden();

      // Verifications: the row's sheet, Ask for more inside it, then Verify.
      await page.goto('/ops/giving/verifications');
      await poster(page)
        .getByRole('table', { name: 'Verifications' })
        .locator('tbody tr')
        .filter({ hasText: org.name })
        .getByRole('button', { name: `${org.name}. Open` })
        .click();
      const sheet = page.getByTestId('giving-verification-sheet');
      await sheet
        .getByRole('button', { name: `Ask ${org.name} for more…` })
        .click();
      await sheet
        .getByLabel('What should the organisation send or change?')
        .fill('Send the registration certificate again.');
      await sheet.getByLabel('Why are you asking?').fill(REASON);
      await sheet.getByRole('button', { name: 'Send the request' }).click();
      await expect.poll(() => held.asked('request-more')).toBe(2);
      await triesToLeave(page, sheet);
      // A held Verify mid-send opens nothing.
      await sheet
        .getByRole('button', { name: `Hold to verify ${org.name}` })
        .focus();
      await page.keyboard.press('Enter');
      await expect(sheet.getByLabel('What did you check?')).toHaveCount(0);
      held.release('request-more');
      await expect(sheet).toContainText('isn’t waiting on staff any more');
      expect(held.asked('request-more')).toBe(2);

      await sheet
        .getByRole('button', { name: `Hold to verify ${org.name}` })
        .focus();
      await page.keyboard.press('Enter');
      await sheet.getByLabel('What did you check?').fill(REASON);
      await sheet
        .getByRole('button', { name: 'Verify this organisation' })
        .click();
      await expect.poll(() => held.asked('verify')).toBe(2);
      await triesToLeave(page, sheet);
      held.release('verify');
      await expect(sheet).toContainText('isn’t waiting on staff any more');
      expect(held.asked('verify')).toBe(2);
    } finally {
      await leaveQueue(org.organisationId);
    }
  });

  test('@alone a role without the Giving permissions sees no way to verify, pause, change a fee, a limit or a setting', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const person = await enrolOwner(page, testInfo);
    const org = await sentOrganisation();
    const [role] = await sql<{ id: string }>(
      `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
      [`gv-${randomUUID().slice(0, 8)}`],
    );
    await sql(
      'INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)',
      [role!.id, 'search.view'],
    );
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [role!.id, person.email],
    );
    try {
      await page.goto('/ops/giving');
      // Only the pages this role may read.
      await expect(
        poster(page)
          .getByRole('navigation', { name: 'Giving' })
          .getByRole('link'),
      ).toHaveText(['Organisations', 'Verifications', 'Gift lookup']);

      await page.goto('/ops/giving/verifications');
      const table = poster(page).getByRole('table', { name: 'Verifications' });
      await table
        .locator('tbody tr')
        .filter({ hasText: org.name })
        .getByRole('button', { name: `${org.name}. Open` })
        .click();
      const sheet = page.getByTestId('giving-verification-sheet');
      await expect(sheet).toContainText('Sent, waiting for staff');
      await expect(sheet.getByRole('button', { name: /^Hold to/ })).toHaveCount(
        0,
      );
      await expect(sheet.getByRole('button', { name: /^Ask / })).toHaveCount(0);

      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      await expect(
        head(page, org.name).getByTestId('giving-organisation-word'),
      ).toHaveText('Waiting.');
      await expect(
        poster(page).getByRole('button', { name: /^Hold to/ }),
      ).toHaveCount(0);
      await expect(
        poster(page).getByRole('button', { name: /^(Pause|Restore|Ask)/ }),
      ).toHaveCount(0);

      // Fees, limits and settings: the server refuses the read, so nothing can be asked.
      for (const path of [
        '/ops/giving/fees',
        '/ops/giving/limits',
        '/ops/giving/settings',
      ]) {
        await page.goto(path);
        await expect(
          poster(page).getByText(/^Couldn’t load the (fees|limits|settings)$/),
        ).toBeVisible();
        await expect(
          poster(page).getByRole('button', { name: /^Hold to/ }),
        ).toHaveCount(0);
      }
    } finally {
      await leaveQueue(org.organisationId);
    }
  });
});
