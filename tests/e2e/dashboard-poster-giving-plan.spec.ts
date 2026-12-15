import { expect, test, type Page, type Route } from '@playwright/test';
import { seedOrganisation } from './giving-fixtures';
import { setPosterSwitch } from './poster-switch';
import { atBothWidths, openRow, personAt, PHONE } from './giving-poster-setup';

// The poster Plan behind the dashboard_poster switch (the Giving board's G12, approved 15 Dec 2026):
// the owner's Giving plan under the Giving home's "Set up.", the price big. Every read, the buy and
// renew, the refusals and "If Giving Pro ends" are today's (useGivingPlan, usePausedCount,
// useKeepChooser). The price is staff's: every money request here stands in for the server, in its
// shapes, with a price that is not the board's example (₦5,500), so it is never hard-coded. No
// payment is ever started: the buy is held, then refused.
//
// @alone: the switch changes the dashboard for every account on the lane. Serial: switch off first.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const DAY = 86_400_000;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const PRICE = '550000';

const FREE = {
  plan: 'free',
  priceMinor: PRICE,
  period: null,
  next: null,
  openPurchase: null,
  lapsedAt: null,
  billingOn: true,
};
const PRO = {
  ...FREE,
  plan: 'pro',
  period: {
    startsAt: iso(now - 10 * DAY),
    endsAt: iso(now + 20 * DAY),
    graceEndsAt: iso(now + 27 * DAY),
    status: 'ACTIVE',
  },
};
const STATES = {
  sale: FREE,
  nosale: { ...FREE, priceMinor: null },
  confirming: {
    ...FREE,
    openPurchase: {
      purchaseId: '00000000-0000-7000-8000-0000000000p1',
      status: 'PENDING',
      amountMinor: PRICE,
      currency: 'NGN',
      checkoutUrl: 'https://checkout.example.test/pay',
      expiresAt: iso(now + DAY),
      paidAt: null,
    },
  },
  pro: PRO,
  grace: {
    ...PRO,
    period: {
      startsAt: iso(now - 32 * DAY),
      endsAt: iso(now - 2 * DAY),
      graceEndsAt: iso(now + 5 * DAY),
      status: 'GRACE',
    },
  },
  lapsed: { ...FREE, lapsedAt: iso(now - 40 * DAY) },
} as const;

const NAMES = [
  'Tithe',
  'Offering',
  'Thanksgiving',
  'Building Project',
  'Welfare',
  'Other',
  'Youth',
  'Missions',
];
const KEEP = {
  limit: 6,
  categories: NAMES.map((name, position) => ({
    id: `00000000-0000-7000-8000-00000000000${position + 1}`,
    name,
    icon: 'gift',
    position,
    giftsLast90Days: [12, 9, 4, 3, 2, 1, 1, 0][position],
  })),
  admins: [
    {
      adminId: '00000000-0000-7000-8000-0000000000a1',
      name: 'Ngozi Bello',
      joinedAt: iso(now - 400 * DAY),
    },
    {
      adminId: '00000000-0000-7000-8000-0000000000a2',
      name: 'Tunde Okafor',
      joinedAt: iso(now - 300 * DAY),
    },
  ],
  chosen: false,
  categoriesChosen: false,
  keep: {
    categoryIds: NAMES.slice(0, 6).map(
      (_, i) => `00000000-0000-7000-8000-00000000000${i + 1}`,
    ),
    adminId: '00000000-0000-7000-8000-0000000000a1',
  },
  paused: { categories: 0, admins: 0 },
};

/**
 * Answers the owner's Plan reads in the server's shapes; a buy is held until `release`, then
 * refused (no checkout is ever opened). `state` is read on every request.
 */
async function standIn(
  page: Page,
  organisationId: string,
  state: () => keyof typeof STATES | 'held',
) {
  const asked: unknown[] = [];
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let readHeld: () => void = () => {};
  const readGate = new Promise<void>((resolve) => {
    readHeld = resolve;
  });
  await page.route(
    `**/v1/me/giving/organisations/${organisationId}/pro**`,
    async (route: Route) => {
      const request = route.request();
      if (request.url().endsWith('/pro/keep')) {
        const paused =
          state() === 'lapsed'
            ? { categories: 2, admins: 1 }
            : { categories: 0, admins: 0 };
        return route.fulfill({ json: { data: { ...KEEP, paused } } });
      }
      if (request.method() === 'POST') {
        asked.push(request.postDataJSON());
        await held;
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: 'PRO_CHECKOUT_UNAVAILABLE',
              message: 'Unavailable',
              reference: 'r',
            },
          },
        });
      }
      const now = state();
      if (now === 'held') await readGate;
      return route.fulfill({
        json: { data: STATES[now === 'held' ? 'sale' : now] },
      });
    },
  );
  return { asked, release, readHeld };
}

test("@alone with the switch off, Plan is today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await personAt(page, testInfo);
  await standIn(page, organisationId, () => 'sale');
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const plan = page.getByRole('region', { name: 'Plan', exact: true });
  await expect(plan).toHaveClass(/giving-section/);
  await expect(plan.getByTestId('giving-plan')).toHaveAttribute(
    'data-plan',
    'for_sale',
  );
  await expect(plan).toContainText('₦5,500 a month');
  await expect(page.locator('.dpgu')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone Free, on sale: the price big, a held buy, then the refusal', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    let shown: keyof typeof STATES | 'held' = 'held';
    const stand = await standIn(page, organisationId, () => shown);
    await page.goto(`/dashboard/giving?org=${organisationId}#plan`);
    const panel = await openRow(page, 'Plan', 'plan');
    // G12.10: loading.
    await expect(panel.getByText('Loading your plan')).toBeAttached();
    await atBothWidths(page, 'g12-10-loading');
    shown = 'sale';
    stand.readHeld();
    // G12.1: the price staff set, read from the server.
    const price = panel.getByTestId('giving-plan-price');
    await expect(price).toHaveText('₦5,500');
    await expect(panel).toContainText('a month');
    await expect(panel).toContainText(
      'Giving Free Up to 6 categories, the owner and 1 admin',
    );
    await expect(panel).toContainText(
      'You pay by card or bank transfer through our payment partner. It is never taken from gifts.',
    );
    await atBothWidths(page, 'g12-1-sale');
    // G12.2: opening the payment, held.
    await panel
      .getByRole('button', { name: 'Get Giving Pro for ₦5,500' })
      .click();
    const busy = panel.getByRole('button', { name: 'Opening the payment…' });
    await expect(busy).toBeDisabled();
    expect(stand.asked).toEqual([
      { expectedAmountMinor: PRICE, method: 'card' },
    ]);
    await atBothWidths(page, 'g12-2-busy');
    // G12.3: refused, in today's words.
    stand.release();
    await expect(panel.getByRole('alert')).toHaveText(
      'Our payment partner can’t take this payment right now. Please try again in a few minutes.',
    );
    await expect(
      panel.getByRole('button', { name: 'Get Giving Pro for ₦5,500' }),
    ).toBeEnabled();
    await atBothWidths(page, 'g12-3-err');
  });

  test('@alone not on sale, and not verified yet', async ({
    page,
  }, testInfo) => {
    const free = await personAt(page, testInfo);
    await standIn(page, free.organisationId, () => 'nosale');
    await page.goto(`/dashboard/giving?org=${free.organisationId}#plan`);
    let panel = await openRow(page, 'Plan', 'plan');
    await expect(panel).toContainText('Giving Pro isn’t on sale yet.');
    await expect(panel.getByRole('button')).toHaveCount(0);
    await expect(panel.getByTestId('giving-plan-price')).toHaveCount(0);
    await atBothWidths(page, 'g12-4-nosale');

    // The same owner's second organisation, not verified yet.
    const pending = await seedOrganisation({
      owner: free.userId,
      status: 'pending',
      name: 'Hope Chapel',
    });
    await standIn(page, pending.organisationId, () => 'sale');
    await page.goto(`/dashboard/giving?org=${pending.organisationId}#plan`);
    panel = await openRow(page, 'Plan', 'plan');
    await expect(panel.getByTestId('giving-plan-price')).toHaveText('₦5,500');
    await expect(panel).toContainText(
      'Giving Pro can be bought once TipMe has verified your organisation.',
    );
    await expect(
      panel.getByRole('link', { name: 'Send for verification' }),
    ).toHaveAttribute('href', '#verification');
    await expect(panel.getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'g12-5-unverified');
  });

  test('@alone waiting for our payment partner', async ({ page }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo);
    await standIn(page, organisationId, () => 'confirming');
    await page.goto(`/dashboard/giving?org=${organisationId}#plan`);
    const panel = await openRow(page, 'Plan', 'plan');
    await expect(panel).toContainText('Waiting for our payment partner');
    await expect(panel).toContainText(
      'Giving Pro starts as soon as our payment partner confirms your payment.',
    );
    await expect(
      panel.getByRole('button', { name: 'Continue to payment' }),
    ).toBeVisible();
    await panel.getByRole('button', { name: 'Check again' }).click();
    await expect(panel).toContainText('Waiting for our payment partner');
    await atBothWidths(page, 'g12-6-confirming');
  });

  test('@alone on Pro, in grace, and lapsed with things paused', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await personAt(page, testInfo, {
      plan: 'pro',
    });
    let shown: keyof typeof STATES = 'pro';
    await standIn(page, organisationId, () => shown);
    await page.goto(`/dashboard/giving?org=${organisationId}#plan`);
    let panel = await openRow(page, 'Plan', 'plan');
    await expect(panel).toContainText('Giving Pro Paid until');
    await expect(
      panel.getByRole('button', { name: 'Renew for ₦5,500' }),
    ).toBeVisible();
    // "If Giving Pro ends": today's chooser, 6 of 8 ticked, the 7th waits and can't be added.
    const keep = panel.getByTestId('giving-keep');
    await expect(
      keep.getByRole('heading', { name: 'If Giving Pro ends' }),
    ).toBeVisible();
    const categories = keep.getByRole('group', {
      name: 'Categories that stay (up to 6)',
    });
    await expect(
      categories.getByRole('checkbox', { checked: true }),
    ).toHaveCount(6);
    await expect(
      categories.getByRole('checkbox', { name: /Youth/ }),
    ).toBeDisabled();
    await expect(keep).toContainText('6 of 6 chosen');
    await expect(
      keep.getByRole('radio', { name: 'Ngozi Bello' }),
    ).toBeChecked();
    await atBothWidths(page, 'g12-7-pro');

    shown = 'grace';
    await page.reload();
    panel = await openRow(page, 'Plan', 'plan');
    await expect(panel).toContainText('Your Giving Pro month has ended');
    await expect(panel).toContainText('Everything keeps working until');
    await expect(
      panel.getByRole('button', { name: 'Renew for ₦5,500' }),
    ).toBeVisible();
    await atBothWidths(page, 'g12-8-grace');

    shown = 'lapsed';
    await page.reload();
    panel = await openRow(page, 'Plan', 'plan');
    await expect(panel).toContainText('Giving Pro ended on');
    await expect(panel.getByTestId('giving-plan-paused')).toBeVisible();
    await expect(panel.getByTestId('giving-plan-price')).toHaveText('₦5,500');
    await atBothWidths(page, 'g12-9-lapsed');
  });
});
