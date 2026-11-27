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
import { seedOrganisation } from './giving-fixtures';
import { enrolOwner } from './ops-helpers';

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
