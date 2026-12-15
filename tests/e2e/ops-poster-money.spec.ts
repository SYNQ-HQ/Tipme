import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import {
  codeFor,
  codeWentStale,
  enrolOwner,
  secondOwner,
  sql,
  takeGrantedOwners,
} from './ops-helpers';
import { API_ORIGIN } from './stack';

// The admin's Money group in the poster style behind the dashboard_poster switch (plan
// 2026-12-14-ops-poster-money): Prices, Fees, Fee waivers, You collect and Split accounts. Behaviour
// only: how they look is checked by eye on the PR's screenshots. The plan fee change is real (it
// waits for a second person, who declines it); the other money answers are held with page.route in
// the server's shapes, as today's specs for these pages do, so nothing real changes.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, and the fee change
// asks to change the rates every page uses, so nothing may run beside these. Serial in one worker:
// the switch-off test first, then the rest with it on.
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

const NOW = new Date().toISOString();

/** Business Pro's price in the server's shapes (as ops-prices.spec.ts: the switch is off on e2e). */
const LAUNCH = {
  id: '00000000-0000-4000-8000-000000700000',
  amountMinor: '700000',
  currency: 'NGN',
  effectiveFrom: '2026-11-14T08:00:00.000Z',
  setBy: null,
  approvedBy: null,
  reason: 'Launch price (owner’s decision, 14 Nov 2026)',
  createdAt: '2026-11-14T08:00:00.000Z',
  plan: 'business',
};

async function answerBusinessPrice(page: Page) {
  const asked: unknown[] = [];
  let waiting: string | null = null;
  await page.route('**/v1/ops/business-pro-price', async (route: Route) => {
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
          current: LAUNCH,
          history: [LAUNCH],
          limits: { minMinor: '10000', maxMinor: '100000000' },
          waitingRequestId: waiting,
        },
      },
    });
  });
  return asked;
}

/** You collect's reads in the server's shapes (as ops-collect.spec.ts), and the name change. */
async function answerCollect(page: Page, handle: string) {
  const asked: { path: string; body: unknown }[] = [];
  await page.route('**/v1/ops/collect/**', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST') {
      asked.push({
        path: url.pathname,
        body: route.request().postDataJSON(),
      });
      return route.fulfill({
        status: 202,
        json: { data: { requestId: randomUUID() } },
      });
    }
    if (url.pathname.endsWith('/collect/held'))
      return route.fulfill({
        json: {
          data: {
            totals: [{ currency: 'NGN', heldMinor: '1900000' }],
            recipients: [
              {
                profileId: randomUUID(),
                handle,
                heldMinor: '1900000',
                currency: 'NGN',
                verified: false,
                oldestTipAt: NOW,
                daysLeft: 23,
                remindersSent: 1,
                paused: false,
                pausedReason: null,
                nameRecheckSince: null,
              },
            ],
            businesses: [],
            organisations: [],
          },
        },
      });
    return route.fulfill({ json: { data: [] } });
  });
  return asked;
}

test("@alone with the switch off, Prices, Fees, Fee waivers, You collect and Split accounts are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enrolOwner(page, testInfo);
  const main = page.getByRole('main');

  await page.goto('/ops/pro-price');
  await expect(
    main.getByRole('heading', { name: 'Prices', level: 1 }),
  ).toBeVisible();
  await expect(
    main
      .getByRole('region', { name: 'Personal Pro price' })
      .getByRole('button', { name: 'Ask for approval' }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.ops-frame__content')).toBeVisible();

  await page.goto('/ops/plan-fees');
  await expect(
    main.getByRole('heading', { name: 'Fees', level: 1 }),
  ).toBeVisible();
  await expect(main.getByTestId('plan-fees-live')).toBeVisible();
  await expect(main.getByLabel('Free plan fee (%)')).toBeVisible();
  await expect(main.getByRole('region', { name: 'Card costs' })).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/plan-fees/waivers');
  await expect(
    main.getByRole('heading', { name: 'Fee waivers', level: 1 }),
  ).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'In force', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/collect');
  await expect(
    main.getByRole('heading', { name: 'You collect', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'You collect' }),
  ).toBeVisible();
  await expect(main.getByTestId('collect-overview')).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);

  await page.goto('/ops/split-accounts');
  await expect(
    main.getByRole('heading', { name: 'Split accounts', level: 1 }),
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

  test('@alone Prices: the giant price, a change refused without a Why, then held, confirmed and sent for approval', async ({
    page,
  }, testInfo) => {
    const asked = await answerBusinessPrice(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/pro-price');
    await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
    const top = head(page, 'Prices');
    await expect(top.getByText('Prices · needs a fresh code')).toBeVisible();
    await expect(
      top.getByText('One month of Pro costs', { exact: true }),
    ).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText(/^₦[\d,]+$/);
    await expect(
      poster(page).getByRole('region', { name: 'Personal Pro' }),
    ).toBeVisible();
    const business = poster(page).getByRole('region', {
      name: 'Business Pro',
    });
    await expect(business.getByTestId('business-pro-price-live')).toHaveText(
      'Now ₦7,000',
    );
    await expect(
      poster(page).getByRole('table', { name: 'Price history' }),
    ).toContainText('Business Pro');
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    await business.getByRole('button', { name: '₦500 more' }).click();
    await expect(business.getByTestId('business-pro-price-new')).toHaveText(
      '₦7,500',
    );
    // Enter on the pill runs today's checks first: no Why, no sheet.
    const pill = business.getByRole('button', {
      name: 'Hold to ask for this change: Business Pro',
    });
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      business.getByText('Please write a reason of at least 10 characters.'),
    ).toBeVisible();
    const confirm = page.getByTestId('business-pro-price-confirm');
    await expect(confirm).toBeHidden();

    await business.getByLabel('Why? This goes in the audit log.').fill(REASON);
    // A short press does nothing; held 0.9 s, the sheet asks.
    const box = (await pill.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(confirm).toBeHidden();
    await hold(page, pill);
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      'Ask for the Business Pro price to be ₦7,500 a month, for new months. It is ₦7,000 now.',
    );
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(confirm).toBeHidden();
    // Today's request, word for word: with the old price (owner, 13 Dec 2026), none here.
    expect(asked).toEqual([
      { amountMinor: '750000', oldAmountMinor: null, reason: REASON },
    ]);
    await expect(
      poster(page).getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();
    await expect(business.getByTestId('business-pro-price-live')).toHaveText(
      'Now ₦7,000',
    );
    // Read again later, the card says a change is waiting, as today's does.
    await page.reload();
    await expect(
      business.getByText('A change is waiting in Approvals.', {
        exact: false,
      }),
    ).toBeVisible();
  });

  test('@alone Fees: the giant fees and the ₦10,000 tip, today’s checks, then held with a fresh code and sent for approval', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = await enrolOwner(page, testInfo);
    const second = await secondOwner(browser, testInfo);
    await page.goto('/ops/plan-fees');
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    const top = head(page, 'Fees');
    await expect(top.getByText('Fees · needs a fresh code')).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText('5%Free3%Pro');
    await expect(
      top.getByRole('link', { name: 'Fee waivers' }),
    ).toHaveAttribute('href', '/ops/plan-fees/waivers');
    const example = poster(page).getByRole('region', {
      name: 'What a ₦10,000 tip looks like',
    });
    await expect(example).toContainText('TipMe keeps ₦500');
    await expect(example).toContainText('₦9,500');
    await expect(example).toContainText('TipMe keeps ₦300');
    await expect(example).toContainText('₦9,700');
    await expect(example.getByTestId('plan-fees-card-free')).toHaveText(
      'Free at 5%: Card is offered on tips from ₦2,000.',
    );
    // Today's card costs and who pays, below.
    await expect(
      poster(page).getByRole('region', { name: 'Card costs' }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('heading', { name: 'Who pays the fees' }),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    const change = poster(page).getByRole('region', { name: 'Change a fee' });
    const pill = change.getByRole('button', {
      name: 'Hold to ask for this change: the plan fees',
    });
    const confirm = page.getByTestId('plan-fees-confirm');
    // Pro above Free: refused on the screen, before anything is asked.
    await change.getByLabel('Free plan').fill('3');
    await change.getByLabel('Pro plan').fill('4');
    await change.getByLabel('Why? This goes in the audit log.').fill(REASON);
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      change.getByText('Pro’s fee can’t be higher than Free’s.'),
    ).toBeVisible();
    await expect(confirm).toBeHidden();
    // Typing a fee says where card would start at it.
    await expect(change.getByTestId('plan-fees-typed-free')).toHaveText(
      'Card is offered on tips from ₦6,000.',
    );
    // Outside 2% to 10%: refused.
    await change.getByLabel('Free plan').fill('12');
    await change.getByLabel('Pro plan').fill('3');
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      change.getByText('Each fee must be from 2% to 10%.'),
    ).toBeVisible();
    // A move of more than 2 points needs the box ticked.
    await change.getByLabel('Free plan').fill('8');
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      change.getByText('Tick the box to confirm the big change.', {
        exact: false,
      }),
    ).toBeVisible();
    await expect(change.getByLabel(/I confirm this big change/)).toBeVisible();
    await expect(confirm).toBeHidden();

    // 4.5% and 3%: held, confirmed, a fresh code, then it waits.
    await change.getByLabel('Free plan').fill('4.5');
    await codeWentStale(owner);
    await hold(page, pill);
    await expect(confirm).toContainText(
      'Ask for TipMe to keep 4.5% on Free and 3% on Pro, for new tips. It keeps 5% and 3% now.',
    );
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    const prompt = page.getByRole('dialog', { name: 'Enter a fresh code' });
    await expect(prompt).toBeVisible();
    await prompt.getByLabel('Authenticator code').fill(await codeFor(owner));
    await prompt.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL', {
      timeout: 15_000,
    });
    await expect(
      poster(page).getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText('5%Free3%Pro');
    await page.reload();
    await expect(
      change.getByText('The fees haven’t changed yet.', { exact: false }),
    ).toBeVisible();

    // The second person declines it, so the lane's rates stay 5% and 3%.
    await second.page.goto('/ops/approvals');
    const note = second.page
      .getByRole('region', { name: 'Waiting' })
      .getByRole('article')
      .filter({ hasText: 'Free 4.5%' })
      .first();
    await note.getByRole('button', { name: 'Decline' }).click();
    const decline = second.page.getByRole('dialog', {
      name: 'Decline this request?',
    });
    await decline.getByLabel('Why decline it?').fill('Not agreed yet, e2e');
    await decline.getByRole('button', { name: 'Decline request' }).click();
    await expect(decline).toBeHidden();
    await page.reload();
    await expect(top.locator('.ops-big')).toHaveText('5%Free3%Pro');
    await second.context.close();
  });

  test('@alone Fees: a change that applies at once shows the new fees in the head and the boxes; a failed read after shows only the error', async ({
    page,
  }, testInfo) => {
    // The fees in the server's shapes: today's read first, then what a lone admin's change leaves.
    let fees: {
      current: {
        freeBps: number;
        proBps: number;
        effectiveFrom: string | null;
      };
    } | null = null;
    let failRead = false;
    const asked: unknown[] = [];
    await page.route('**/v1/ops/plan-fees', async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as {
          freeBps: string;
          proBps: string;
        };
        asked.push(body);
        fees!.current = {
          ...fees!.current,
          freeBps: Number(body.freeBps),
          proBps: Number(body.proBps),
          effectiveFrom: new Date().toISOString(),
        };
        return route.fulfill({ json: { data: { ...fees, actedAlone: true } } });
      }
      if (failRead)
        return route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR' } },
        });
      if (!fees) {
        const response = await route.fetch();
        fees = ((await response.json()) as { data: typeof fees }).data;
      }
      return route.fulfill({ json: { data: fees } });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/plan-fees');
    const top = head(page, 'Fees');
    await expect(top.locator('.ops-big')).toHaveText('5%Free3%Pro');
    const change = poster(page).getByRole('region', { name: 'Change a fee' });
    const pill = change.getByRole('button', {
      name: 'Hold to ask for this change: the plan fees',
    });
    const confirm = page.getByTestId('plan-fees-confirm');
    const why = change.getByLabel('Why? This goes in the audit log.');

    await change.getByLabel('Free plan').fill('4.5');
    await why.fill(REASON);
    await hold(page, pill);
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(confirm).toBeHidden();
    expect(asked).toEqual([{ freeBps: '450', proBps: '300', reason: REASON }]);
    // Applied at once: the head and both boxes show the fees now in use, the Why is cleared.
    await expect(top.locator('.ops-big')).toHaveText('4.5%Free3%Pro');
    await expect(change.getByLabel('Free plan')).toHaveValue('4.5');
    await expect(change.getByLabel('Pro plan')).toHaveValue('3');
    await expect(why).toHaveValue('');

    // The read after the next change fails: only the error, as today's page, never the old form.
    failRead = true;
    await change.getByLabel('Free plan').fill('4');
    await why.fill(REASON);
    await hold(page, pill);
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(
      poster(page).getByText('Couldn’t load the fees'),
    ).toBeVisible();
    await expect(change).toHaveCount(0);
    await expect(
      poster(page).getByRole('region', { name: 'Plan fee history' }),
    ).toHaveCount(0);
    await expect(top.locator('.ops-big')).not.toContainText('%');
  });

  test('@alone Prices: a failed read after a change shows only the error', async ({
    page,
  }, testInfo) => {
    let failRead = false;
    await page.route('**/v1/ops/pro-price', async (route) => {
      if (route.request().method() === 'POST') {
        failRead = true;
        return route.fulfill({ json: { data: { actedAlone: true } } });
      }
      if (failRead)
        return route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR' } },
        });
      return route.fallback();
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/pro-price');
    const top = head(page, 'Prices');
    await expect(top.locator('.ops-big')).toHaveText(/^₦[\d,]+$/);
    const card = poster(page).getByRole('region', { name: 'Personal Pro' });
    await card.getByRole('button', { name: '₦500 more' }).click();
    await card.getByLabel('Why? This goes in the audit log.').fill(REASON);
    await hold(
      page,
      card.getByRole('button', {
        name: 'Hold to ask for this change: Personal Pro',
      }),
    );
    const confirm = page.getByTestId('pro-price-confirm');
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(
      poster(page).getByText('Couldn’t load the prices'),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(
      poster(page).getByRole('table', { name: 'Price history' }),
    ).toHaveCount(0);
    await expect(top.locator('.ops-big')).not.toContainText('₦');
  });

  test('@alone Fee waivers: the rules in force, and a row opens its rule', async ({
    page,
  }, testInfo) => {
    const handle = `wv${randomUUID().slice(0, 6)}`;
    // Today's answer with one account rule added, so a row is always there to open.
    await page.route('**/v1/ops/fee-waivers', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: { inForce: unknown[] };
      };
      body.data.inForce.unshift({
        id: randomUUID(),
        scope: 'account',
        kind: 'individual',
        profileId: randomUUID(),
        businessId: null,
        organisationId: null,
        handle,
        businessName: null,
        organisationName: null,
        fee: 'withdrawal',
        payer: 'tipme',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-31T22:59:59.999Z',
        setBy: '00000000-0000-4000-8000-00000000a1b2',
        approvedBy: '00000000-0000-4000-8000-00000000c3d4',
        reason: REASON,
        cost: { incomeGivenUpMinor: '0', cashPaidMinor: '5000' },
      });
      // An account that opted out (normal rules), and Giving, waived but not live: today's rows.
      body.data.inForce.push(
        {
          id: randomUUID(),
          scope: 'account',
          kind: 'individual',
          profileId: randomUUID(),
          businessId: null,
          organisationId: null,
          handle: `${handle}x`,
          businessName: null,
          organisationName: null,
          fee: 'tip',
          payer: 'account',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: null,
          setBy: '00000000-0000-4000-8000-00000000a1b2',
          approvedBy: '00000000-0000-4000-8000-00000000c3d4',
          reason: REASON,
          cost: { incomeGivenUpMinor: '0', cashPaidMinor: '0' },
        },
        {
          id: randomUUID(),
          scope: 'kind',
          kind: 'giving',
          profileId: null,
          businessId: null,
          organisationId: null,
          handle: null,
          businessName: null,
          organisationName: null,
          fee: 'withdrawal',
          payer: 'tipme',
          startsAt: '2026-12-01T00:00:00.000Z',
          endsAt: null,
          setBy: '00000000-0000-4000-8000-00000000a1b2',
          approvedBy: '00000000-0000-4000-8000-00000000c3d4',
          reason: REASON,
          cost: { incomeGivenUpMinor: '0', cashPaidMinor: '0' },
        },
      );
      return route.fulfill({ response, json: body });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/plan-fees/waivers');
    await expect(poster(page)).toHaveAttribute('data-scene', 'lilac');
    const top = head(page, 'Fee waivers');
    await expect(
      top.getByText('Rules in force:', { exact: true }),
    ).toBeVisible();
    await expect(top.getByRole('link', { name: '← Fees' })).toHaveAttribute(
      'href',
      '/ops/plan-fees',
    );
    const table = poster(page).getByRole('table', {
      name: 'In force: every rule',
    });
    // The count says what it counts: every rule in force, a waiver or not, as today's In force.
    await expect(top).toContainText('a waiver or not');
    // Who pays, as today's column: an opt-out never reads like TipMe paying.
    await expect(
      table.getByRole('columnheader', { name: 'Who pays' }),
    ).toBeVisible();
    const row = table
      .getByRole('row')
      .filter({ hasText: `@${handle}` })
      .filter({ hasNotText: `@${handle}x` });
    await expect(row).toContainText('TipMe pays');
    await expect(row).toContainText('staff …00a1b2');
    await expect(row).toContainText('staff …00c3d4');
    await expect(
      table.getByRole('row').filter({ hasText: `@${handle}x` }),
    ).toContainText('Normal rules (opted out)');
    // Giving is not live: the row says so, as today's does.
    await expect(
      table.getByRole('row').filter({ hasText: 'All Giving accounts' }),
    ).toContainText('All Giving accounts (not live)');
    await expectAccessible(page);
    await row
      .getByRole('button', { name: new RegExp(`^@${handle}, `) })
      .click();
    const sheet = page.getByTestId('fee-waiver-sheet');
    await expect(sheet.getByText('Who pays')).toBeVisible();
    await expect(sheet.getByText('Cost so far')).toBeVisible();
    await expect(sheet).toContainText('₦50');
    await expect(sheet).toContainText(REASON);
  });

  test('@alone You collect: the giant amount, links to every sub-page, a recipient’s sheet and the name change held and sent', async ({
    page,
  }, testInfo) => {
    const handle = `yc${randomUUID().slice(0, 6)}`;
    const asked = await answerCollect(page, handle);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/collect');
    await expect(poster(page)).toHaveAttribute('data-scene', 'ink');
    const top = head(page, 'You collect');
    await expect(
      top.getByText('You collect · needs a fresh code'),
    ).toBeVisible();
    await expect(top.locator('.ops-big')).toHaveText('₦19,000');
    // The total is the ledger's, businesses and organisations too; the table lists people.
    await expect(
      top.getByText(
        'From the ledger: people, businesses and organisations together.',
      ),
    ).toBeVisible();
    await expect(
      top.getByRole('link', { name: /Transfers in review/ }),
    ).toHaveAttribute('href', '/ops/collect/transfers?status=review');
    // Today's tabs as the filter row: the poster draws them, so the layout's own tabs go.
    const links = poster(page).getByRole('navigation', { name: 'You collect' });
    await expect(links.getByRole('link', { name: 'Held money' })).toBeVisible();
    await expect(links.getByRole('link', { name: 'Settings' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'You collect' }),
    ).toHaveCount(1);
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    const row = poster(page)
      .getByRole('table', { name: 'Held for recipients' })
      .getByRole('row')
      .filter({ hasText: `@${handle}` });
    await expect(row).toContainText('₦19,000');
    await expect(row).toContainText('Not verified');
    await row.getByRole('button', { name: `@${handle}. Open` }).click();
    const sheet = page.getByTestId('held-sheet');
    await expect(sheet).toContainText('23 days');
    await expect(sheet).toContainText('Taking tips');
    await page.keyboard.press('Escape');

    const card = poster(page).getByRole('region', {
      name: 'Change a verified name',
    });
    const pill = card.getByRole('button', {
      name: 'Hold to ask for this change: a verified name',
    });
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(
      card.getByText('Write the page’s username and the full new name.'),
    ).toBeVisible();
    await card.getByLabel('Page username').fill(`@${handle}`);
    await card.getByLabel('First name, as on their bank account').fill('Zee');
    await card.getByLabel('Last name, as on their bank account').fill('Okafor');
    await card.getByLabel('What you checked').fill(REASON);
    await hold(page, pill);
    const confirm = page.getByTestId('name-change-confirm');
    await expect(confirm).toContainText(`@${handle}’s verified name`);
    await confirm.getByRole('button', { name: 'Yes, ask for it' }).click();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    // Today's request, word for word.
    expect(asked).toEqual([
      {
        path: '/v1/ops/collect/name',
        body: { handle, first: 'Zee', last: 'Okafor', reason: REASON },
      },
    ]);
    await expect(card.getByLabel('Page username')).toHaveValue('');

    // A sub-page keeps today's content and tabs on the card.
    await links.getByRole('link', { name: 'Held money' }).click();
    await expect(page).toHaveURL(/\/ops\/collect\/held$/);
    await expect(
      page.locator('.ops-dps-page').getByRole('navigation', {
        name: 'You collect',
      }),
    ).toBeVisible();

    // The sheet's own link: Next keeps the list mounted, hidden, so the sheet must close with it,
    // or its modal leaves the next page taking no clicks.
    await page.goto('/ops/collect');
    await row.getByRole('button', { name: `@${handle}. Open` }).click();
    await sheet.getByRole('link', { name: 'See all held money' }).click();
    await expect(page).toHaveURL(/\/ops\/collect\/held$/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page
      .locator('.ops-dps-page')
      .getByRole('navigation', { name: 'You collect' })
      .getByRole('link')
      .first()
      .click({ trial: true, timeout: 5000 });
  });

  test('@alone Split accounts: the count, partners never named, and a row’s sheet reads the balances now', async ({
    page,
  }, testInfo) => {
    const handle = `sp${randomUUID().slice(0, 6)}`;
    const profileId = randomUUID();
    const read: unknown[] = [];
    await page.route('**/v1/ops/split-accounts**', async (route) => {
      if (route.request().method() === 'POST') {
        read.push(route.request().postDataJSON());
        return route.fulfill({
          json: {
            data: [
              { provider: 'mock_alt', availableMinor: '450000' },
              { provider: 'mock', availableMinor: null },
            ],
          },
        });
      }
      return route.fulfill({
        json: {
          data: {
            items: [
              {
                owner: { profileId, handle },
                ledgerMinor: '1650000',
                providers: [
                  {
                    provider: 'mock_alt',
                    role: 'withdraw_only',
                    queuedMinor: '450000',
                  },
                  { provider: 'mock', role: 'active', queuedMinor: '1200000' },
                ],
                lastCheck: { checkedAt: NOW, outcome: 'ok' },
                openIssueId: null,
              },
            ],
            nextCursor: null,
          },
        },
      });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/split-accounts');
    await expect(poster(page)).toHaveAttribute('data-scene', 'purple');
    const top = head(page, 'Split accounts');
    await expect(
      top.getByText('Held in more than one place:', { exact: true }),
    ).toBeVisible();
    await expect(top.locator('.ops-big .dp-sr')).toHaveText(
      'Held in more than one place: 1',
    );
    const table = poster(page).getByRole('table', { name: 'Split accounts' });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Who',
      'Ledger',
      'Partner A',
      'Partner B',
      'Last check',
    ]);
    const row = table.getByRole('row').filter({ hasText: `@${handle}` });
    // Partner A is "mock" (the ids in order), Partner B "mock_alt"; neither is named.
    await expect(row).toContainText('₦16,500₦12,000₦4,500Matches');
    await expect(poster(page)).not.toContainText('mock');
    await expectAccessible(page);
    await row.getByRole('button', { name: `@${handle}. Open` }).click();
    const sheet = page.getByTestId('split-sheet');
    await expect(sheet).toContainText('Partner A · Active');
    await expect(sheet).toContainText('Partner B · Withdraw-only');
    await sheet.getByRole('button', { name: 'Read balances now' }).click();
    await expect(sheet).toContainText('holds ₦4,500 now');
    await expect(sheet).toContainText('couldn’t be read');
    await expect(sheet).not.toContainText('mock');
    expect(read).toEqual([{ profileId }]);
  });

  test('@alone a role without the money permissions sees no way to change a price, a fee or a verified name', async ({
    page,
  }, testInfo) => {
    const handle = `lr${randomUUID().slice(0, 6)}`;
    await answerCollect(page, handle);
    await page.setViewportSize({ width: 1440, height: 900 });
    const person = await enrolOwner(page, testInfo);
    const [role] = await sql<{ id: string }>(
      `INSERT INTO roles (id, name, description) VALUES ($1, $1, '') RETURNING id`,
      [`pm-${randomUUID().slice(0, 8)}`],
    );
    for (const permission of ['collect.view', 'issues.view'])
      await sql(
        'INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)',
        [role!.id, permission],
      );
    await sql(
      `UPDATE staff SET role_id = $1
        WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($2))`,
      [role!.id, person.email],
    );

    // You collect: the held money shows; no name change and no Settings link (fees.manage).
    await page.goto('/ops/collect');
    await expect(head(page, 'You collect').locator('.ops-big')).toHaveText(
      '₦19,000',
    );
    await expect(
      poster(page).getByRole('link', { name: 'Held money' }),
    ).toBeVisible();
    await expect(
      poster(page).getByRole('link', { name: 'Settings' }),
    ).toHaveCount(0);
    await expect(
      poster(page).getByRole('region', { name: 'Change a verified name' }),
    ).toHaveCount(0);
    await expect(
      poster(page).getByRole('button', { name: /^Hold to ask/ }),
    ).toHaveCount(0);

    // Prices and Fees: the server refuses the read, so nothing can be asked.
    for (const [path, title] of [
      ['/ops/pro-price', 'Couldn’t load the prices'],
      ['/ops/plan-fees', 'Couldn’t load the fees'],
    ] as const) {
      await page.goto(path);
      await expect(poster(page).getByText(title)).toBeVisible();
      await expect(
        poster(page).getByRole('button', { name: /^Hold to ask/ }),
      ).toHaveCount(0);
    }
  });
});
