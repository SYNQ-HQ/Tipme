import { mkdirSync } from 'node:fs';
import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { accountOf } from './business-fixtures';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import { enrolOwner, sql } from './ops-helpers';

// TipMe Giving, Task 13 (spec §7): the owner's Plan section and the Giving Pro price in ops. The
// e2e stack runs with the `giving` switch on. Giving Pro's price is shared, append-only state (no
// default, O3), so this spec never sets one: it answers `/pro` and the ops price route itself, in
// the server's shapes. tests/integration/giving-pro-api.test.mjs proves the real routes, the
// serious action and the pretend checkout end to end.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const DAY = 86_400_000;

/** Review screenshots only when GIVING_SCREENS names a folder; never a baseline, never in CI. */
async function screen(page: Page, name: string, target?: Locator) {
  const dir = process.env.GIVING_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  const options = {
    path: `${dir}/${name}-${width}.png`,
    animations: 'disabled' as const,
    caret: 'hide' as const,
  };
  if (target) await target.screenshot(options);
  else await page.screenshot({ ...options, fullPage: true });
}

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const iso = (ms: number) => new Date(ms).toISOString();
const FREE = {
  plan: 'free',
  priceMinor: null,
  period: null,
  next: null,
  openPurchase: null,
  lapsedAt: null,
  billingOn: true,
};
const now = Date.now();
const STATES = {
  'not-for-sale': FREE,
  'for-sale': { ...FREE, priceMinor: '700000' },
  'on-pro': {
    ...FREE,
    plan: 'pro',
    priceMinor: '700000',
    period: {
      startsAt: iso(now - 10 * DAY),
      endsAt: iso(now + 20 * DAY),
      graceEndsAt: iso(now + 34 * DAY),
      status: 'ACTIVE',
    },
  },
  'in-grace': {
    ...FREE,
    plan: 'pro',
    priceMinor: '700000',
    period: {
      startsAt: iso(now - 32 * DAY),
      endsAt: iso(now - 2 * DAY),
      graceEndsAt: iso(now + 12 * DAY),
      status: 'GRACE',
    },
  },
} as const;

// Task 14: what stays when Giving Pro ends, in the server's shape (`GET .../pro/keep`). The real
// route, its owner-only rule and G-R13 are proven in giving-pro-api and giving-lapse.
const CATEGORY_NAMES = [
  'Tithe',
  'Offering',
  'Thanksgiving',
  'Building Project',
  'Welfare',
  'Other',
  'Youth',
  'Missions',
];
const GIFTS = [9, 0, 5, 5, 1, 7, 3, 2];
const keepOf = (
  count: number,
  admins: string[],
  paused = { categories: 0, admins: 0 },
) => {
  const categories = CATEGORY_NAMES.slice(0, count).map((name, position) => ({
    id: `00000000-0000-7000-8000-00000000000${position + 1}`,
    name,
    icon: 'gift',
    position,
    giftsLast90Days: GIFTS[position] ?? 0,
  }));
  const kept = [...categories]
    .sort(
      (a, b) =>
        b.giftsLast90Days - a.giftsLast90Days || a.position - b.position,
    )
    .slice(0, 6)
    .map((row) => row.id);
  const people = admins.map((name, i) => ({
    adminId: `00000000-0000-7000-8000-0000000000a${i + 1}`,
    name,
    joinedAt: iso(now - (400 - i * 100) * DAY),
  }));
  return {
    limit: 6,
    categories,
    admins: people,
    chosen: false,
    categoriesChosen: false,
    keep: { categoryIds: kept, adminId: people[0]?.adminId ?? null },
    paused,
  };
};
const ALL_STAY = keepOf(6, ['Ngozi Bello']);

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('the owner’s Plan section: not on sale, on sale, on Pro and in grace', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({ owner: userId });
      let shown: keyof typeof STATES = 'not-for-sale';
      let asked: unknown = null;
      await page.route(
        `**/v1/me/giving/organisations/${organisationId}/pro**`,
        async (route: Route) => {
          if (route.request().url().endsWith('/pro/keep'))
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ data: ALL_STAY }),
            });
          if (route.request().method() === 'POST') {
            asked = route.request().postDataJSON();
            return route.fulfill({
              status: 503,
              contentType: 'application/json',
              body: JSON.stringify({
                error: {
                  code: 'PRO_CHECKOUT_UNAVAILABLE',
                  message: 'Unavailable',
                  reference: 'r',
                },
              }),
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ data: STATES[shown] }),
          });
        },
      );
      const plan = page.getByRole('region', { name: 'Plan' });
      const open = async (state: keyof typeof STATES) => {
        shown = state;
        await page.goto(`/dashboard/giving?org=${organisationId}`);
        await expect(plan.getByTestId('giving-plan')).toHaveAttribute(
          'data-plan',
          state === 'not-for-sale'
            ? 'not_for_sale'
            : state === 'for-sale'
              ? 'for_sale'
              : state === 'on-pro'
                ? 'pro'
                : 'grace',
        );
        expect(await fits(page)).toBe(true);
      };

      await open('not-for-sale');
      await expect(plan).toContainText('Giving Pro isn’t on sale yet.');
      await expect(plan.getByRole('button')).toHaveCount(0);
      await expectAccessible(page);
      await screen(page, 'plan-not-for-sale', plan);

      await open('for-sale');
      await expect(plan).toContainText('₦7,000 a month');
      await expect(plan).toContainText('our payment partner');
      await expect(plan).not.toContainText(/bachs|wallet/i);
      await screen(page, 'plan-for-sale', plan);
      await plan
        .getByRole('button', { name: 'Get Giving Pro for ₦7,000' })
        .click();
      await expect(
        plan.getByRole('alert').or(plan.getByRole('status')),
      ).toContainText('Our payment partner can’t take this payment right now.');
      expect(asked).toEqual({ expectedAmountMinor: '700000', method: 'card' });

      await open('on-pro');
      await expect(plan).toContainText('Paid until');
      // Task 14: 6 categories and one admin fit Giving Free, so nothing to choose.
      await expect(plan.getByTestId('giving-keep')).toContainText(
        'All your categories and your admin stay',
      );
      await expect(
        plan.getByRole('button', { name: 'Renew for ₦7,000' }),
      ).toBeVisible();
      await expectAccessible(page);
      await screen(page, 'plan-on-pro', plan);

      await open('in-grace');
      await expect(plan).toContainText('Your Giving Pro month has ended');
      await expect(plan).toContainText('Everything keeps working until');
      await expectAccessible(page);
      await screen(page, 'plan-in-grace', plan);
    });

    test('Task 14: the owner chooses what stays when Giving Pro ends, and sees what a lapse paused', async ({
      page,
    }, testInfo) => {
      const who = await signUpRecipient(page, testInfo, { live: false });
      const { userId } = await accountOf(who.email);
      const { organisationId } = await seedOrganisation({ owner: userId });
      let shown: keyof typeof STATES | 'lapsed' = 'on-pro';
      let keep = keepOf(8, ['Ngozi Bello', 'Tunde Okafor']);
      let saved: { categoryIds: string[]; adminId: string | null } | null =
        null;
      await page.route(
        `**/v1/me/giving/organisations/${organisationId}/pro**`,
        async (route: Route) => {
          const request = route.request();
          if (request.url().endsWith('/pro/keep')) {
            if (request.method() === 'POST') {
              saved = request.postDataJSON();
              keep = {
                ...keep,
                chosen: true,
                categoriesChosen: saved!.categoryIds.length > 0,
                keep: {
                  categoryIds: saved!.categoryIds,
                  adminId: saved!.adminId,
                },
              };
            }
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ data: keep }),
            });
          }
          const data =
            shown === 'lapsed'
              ? {
                  ...STATES['for-sale'],
                  lapsedAt: iso(now - 3 * DAY),
                }
              : STATES[shown];
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ data }),
          });
        },
      );
      const plan = page.getByRole('region', { name: 'Plan' });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const chooser = plan.getByTestId('giving-keep');
      await expect(
        chooser.getByRole('heading', { name: 'If Giving Pro ends' }),
      ).toBeVisible();
      await expect(chooser).toContainText(
        'Branch admins, Finance and Viewer lose access',
      );
      await expect(chooser).toContainText('You haven’t chosen categories');
      const categories = chooser.getByRole('group', {
        name: 'Categories that stay (up to 6)',
      });
      // The default: most gifts in the last 90 days; the 7th and 8th wait unticked and can't be added.
      await expect(
        categories.getByRole('checkbox', { checked: true }),
      ).toHaveCount(6);
      await expect(
        categories.getByRole('checkbox', { name: /Offering/ }),
      ).not.toBeChecked();
      await expect(
        categories.getByRole('checkbox', { name: /Offering/ }),
      ).toBeDisabled();
      await expect(categories).toContainText('6 of 6 chosen');
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'plan-keep', plan);

      await categories.getByRole('checkbox', { name: /Missions/ }).uncheck();
      await expect(categories).toContainText('5 of 6 chosen');
      await categories.getByRole('checkbox', { name: /Offering/ }).check();
      const admins = chooser.getByRole('group', {
        name: 'The admin who stays',
      });
      await admins.getByRole('radio', { name: 'Tunde Okafor' }).check();
      await chooser.getByRole('button', { name: 'Save what stays' }).click();
      await expect(chooser.getByRole('status')).toContainText(
        'Saved. This is what stays if Giving Pro ends.',
      );
      expect(saved).not.toBeNull();
      const body = saved as unknown as {
        categoryIds: string[];
        adminId: string | null;
      };
      expect(body.categoryIds).toHaveLength(6);
      expect(body.categoryIds).toContain(
        '00000000-0000-7000-8000-000000000002',
      );
      expect(body.categoryIds).not.toContain(
        '00000000-0000-7000-8000-000000000008',
      );
      expect(body.adminId).toBe('00000000-0000-7000-8000-0000000000a2');
      await expect(chooser).not.toContainText('You haven’t chosen categories');

      shown = 'in-grace';
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      await expect(plan).toContainText('Your Giving Pro month has ended');
      await expect(plan.getByTestId('giving-keep')).toBeVisible();
      await screen(page, 'plan-in-grace-keep', plan);

      shown = 'lapsed';
      keep = keepOf(6, ['Tunde Okafor'], { categories: 4, admins: 3 });
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      await expect(plan.getByTestId('giving-plan')).toHaveAttribute(
        'data-plan',
        'for_sale',
      );
      await expect(plan.getByTestId('giving-plan-paused')).toHaveText(
        'On Giving Free, 4 categories are archived and 3 admins have lost access. Renewing brings them back.',
      );
      await expect(plan.getByTestId('giving-keep')).toHaveCount(0);
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'plan-lapsed', plan);

      // Fix 1 (I1): a seat the lapse paused shows in Admins, with Remove (the real admins route).
      const pausedUser = await seedOwner();
      await sql(
        `INSERT INTO giving_admins (id, organisation_id, user_id, role, lapse_suspended_at)
         VALUES (gen_random_uuid(), $1, $2, 'hq_admin', now())`,
        [organisationId, pausedUser],
      );
      await page.goto(`/dashboard/giving?org=${organisationId}`);
      const team = page.getByRole('region', { name: 'Admins' });
      const pausedRow = team.locator(
        '[data-testid="giving-admin"][data-paused="true"]',
      );
      await expect(pausedRow).toContainText(
        'Paused: no access until Giving Pro is renewed.',
      );
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'admins-paused', team);
      await pausedRow.getByRole('button', { name: /^Remove/ }).click();
      await pausedRow.getByRole('button', { name: 'Yes, remove' }).click();
      await expect(team.locator('[data-paused="true"]')).toHaveCount(0);
    });

    test('ops: the Giving Pro price page, not on sale until a price is set', async ({
      page,
    }, testInfo) => {
      await page.route('**/v1/ops/giving-pro-price', (route: Route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              current: null,
              history: [],
              limits: { minMinor: '10000', maxMinor: '100000000' },
              waitingRequestId: null,
            },
          }),
        }),
      );
      await enrolOwner(page, testInfo);
      await page.goto('/ops/giving/pro-price');
      const main = page.getByRole('main');
      await expect(
        main.getByRole('heading', { name: 'Giving Pro price', level: 1 }),
      ).toBeVisible();
      await expect(main).toContainText('Not on sale yet');
      await expect(main.getByTestId('giving-pro-price-live')).toHaveText(
        'Not set',
      );
      expect(await fits(page)).toBe(true);
      await expectAccessible(page);
      await screen(page, 'ops-giving-pro-price');
    });
  });
}

// Final review B I1: the Giving Pro buy button has the same gap as the Give button. Restored from
// the back/forward cache (simulated as in giving-gift.spec.ts: a checkout address that goes nowhere
// keeps this page, then `pageshow` with `persisted`), it must be ready again, never stuck busy.
test('restored from the back/forward cache, the Giving Pro buy button is ready', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const { organisationId } = await seedOrganisation({ owner: userId });
  await page.route(
    `**/v1/me/giving/organisations/${organisationId}/pro**`,
    async (route: Route) => {
      const request = route.request();
      if (request.url().endsWith('/pro/keep'))
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: ALL_STAY }),
        });
      if (request.method() === 'POST')
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            data: { checkoutUrl: 'javascript:void 0' },
          }),
        });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: STATES['for-sale'] }),
      });
    },
  );
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const plan = page.getByRole('region', { name: 'Plan' });
  await plan.getByRole('button', { name: 'Get Giving Pro for ₦7,000' }).click();
  await expect(
    plan.getByRole('button', { name: /^Get Giving Pro/ }),
  ).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  const buy = plan.getByRole('button', { name: 'Get Giving Pro for ₦7,000' });
  await expect(buy).toBeEnabled();
  await expect(buy).not.toHaveAttribute('aria-busy', 'true');
});
