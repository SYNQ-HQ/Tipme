import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { accountOf } from './business-fixtures';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import {
  contrast,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// Reports, What changed and Plan in the redesigned Giving (batch 10, approved 27 Dec 2026). Reports
// and changes are our own API's. The plan's months, price and payments are stood in for in the
// server's shapes, with a price (₦5,500) that is nobody's real one: no payment is ever started.
// Names are made up.

test.slow();

const main = (page: Page) => page.locator('main.dr');
const part = (page: Page, name: string) =>
  main(page).getByRole('region', { name, exact: true });
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};
const toast = (page: Page, words: string) =>
  main(page).getByRole('status').filter({ hasText: words });

type Seed = NonNullable<Parameters<typeof seedOrganisation>[0]>;
type Role = 'owner' | 'hq_admin' | 'branch_admin' | 'finance' | 'viewer';

async function running(
  page: Page,
  testInfo: TestInfo,
  { role = 'owner', ...seed }: Partial<Seed> & { role?: Role } = {},
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await redesignOn(page);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    name: 'Bright Steps',
    plan: 'pro',
    ...seed,
  });
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? Object.values(seeded.branches)[0] : null,
      ],
    );
  return { ...who, userId, ...seeded };
}

const api = (end: string) => (url: URL) =>
  url.pathname.startsWith('/v1/') && url.pathname.endsWith(end);
const AUDIT = api('/audit');
const KEEPS = api('/pro/keep');
const PLACES = {
  branchesOn: true,
  branches: [{ slug: 'yaba', name: 'Yaba', city: 'Lagos' }],
};

// ---------- reports ----------

const REPORTS = /\/v1\/me\/giving\/organisations\/[^/]+\/reports\//;
const dayAgo = (days: number) =>
  new Date(Date.now() + 3_600_000 - days * 86_400_000)
    .toISOString()
    .slice(0, 10);

test('reports: any dates, as PDF or Excel, from today’s address too @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, PLACES);
  await page.goto(`/dashboard/giving/reports?org=${organisationId}`);
  const at = part(page, 'Reports');
  await expect(at).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/giving\?org=[^#]+#reports$/);
  const long = at.getByRole('group', { name: 'How long' });
  await expect(
    long.getByRole('button', { name: 'Month', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(at.locator('.dr-row__words b')).toHaveText([
    'Everything',
    'By purpose',
    'By branch',
    'Money and your bank',
  ]);
  const dates = at.getByRole('heading', { level: 2 });
  await expect(dates).toHaveText(/^\d.* 20\d\d$/);
  await expect(
    at.getByText(
      'Only gifts that were paid. A name or email is there only if the person chose to share it.',
    ),
  ).toBeVisible();
  await reads(page);

  // Held, then let through to the real file.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = false;
  const asked: string[] = [];
  await page.route(REPORTS, async (route) => {
    asked.push(route.request().url());
    if (fail) return route.fulfill({ status: 500, body: '{}' });
    await held;
    return route.continue();
  });
  const excel = at.getByRole('button', { name: 'Download Excel, Everything' });
  const downloading = page.waitForEvent('download');
  await excel.click();
  const said = at.getByRole('status');
  await expect(said).toHaveText('Preparing your report…');
  // One at a time, and the keyboard stays where it was.
  await expect(excel).toBeFocused();
  const another = at.getByRole('button', { name: 'Download PDF, By purpose' });
  await expect(another).toBeDisabled();
  await another.click({ force: true });
  await reads(page);
  release();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/^tipme-giving-summary-.*\.xlsx$/);
  expect(
    readFileSync(await file.path())
      .subarray(0, 2)
      .toString(),
  ).toBe('PK');
  await expect(said).toHaveText('Downloaded.');
  expect(asked).toHaveLength(1);

  // The words were about those dates only. "3 months" is the last three, as in Given.
  await long.getByRole('button', { name: '3 months' }).click();
  await expect(said).toHaveText('');
  fail = true;
  await at
    .getByRole('button', { name: 'Download PDF, Money and your bank' })
    .click();
  await expect(
    at.getByText('We couldn’t prepare the report. Please try again.'),
  ).toHaveAttribute('role', 'alert');
  const last = new URL(asked.at(-1)!);
  expect(last.pathname).toMatch(/\/reports\/settlement\.pdf$/);
  expect(last.searchParams.get('to')).toBe(dayAgo(0));
  const from = Date.parse(last.searchParams.get('from')!);
  const days = Math.round((Date.parse(dayAgo(0)) - from) / 86_400_000) + 1;
  expect(days).toBeGreaterThanOrEqual(89);
  expect(days).toBeLessThanOrEqual(92);
  await reads(page);

  // Dates of one's own, up to three years.
  await long.getByRole('button', { name: 'Dates' }).click();
  await at
    .getByRole('textbox', { name: 'From', exact: true })
    .fill('2020-01-01');
  await at.getByRole('textbox', { name: 'To', exact: true }).fill('2024-12-20');
  await at.getByRole('button', { name: 'Use these' }).click();
  await expect(
    at.getByText('Choose up to three years at a time.'),
  ).toHaveAttribute('role', 'alert');
  await reads(page);
  await at
    .getByRole('textbox', { name: 'From', exact: true })
    .fill('2024-12-14');
  await at.getByRole('button', { name: 'Use these' }).click();
  await expect(dates).toHaveText('14 to 20 December 2024');
  await expect(at.getByText('Choose up to three years')).toHaveCount(0);

  await page.context().setOffline(true);
  await expect(excel).toBeDisabled();
  await page.context().setOffline(false);
  await expect(excel).toBeEnabled();
});

test('reports: a file cut off part way can be asked for again, and says which dates it was', async ({
  page,
}, testInfo) => {
  await running(page, testInfo, PLACES);
  // The connection goes after the answer has begun: Playwright can't do that itself.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).includes('/reports/')) return real(input, init);
      await new Promise((resolve) => {
        window.addEventListener('cut', resolve, { once: true });
      });
      return new Response(
        new ReadableStream({
          start: (controller) => controller.error(new TypeError('cut')),
        }),
      );
    };
  });
  await page.goto('/dashboard/giving#reports');
  const at = part(page, 'Reports');
  const dates = await at.getByRole('heading', { level: 2 }).textContent();
  const pdf = at.getByRole('button', { name: 'Download PDF, Everything' });
  const said = at.getByRole('status');
  const cut = () => page.evaluate(() => window.dispatchEvent(new Event('cut')));
  await pdf.click();
  await expect(said).toHaveText('Preparing your report…');
  await cut();
  await expect(at.getByRole('alert')).toHaveText(
    'We couldn’t prepare the report. Please try again.',
  );
  await pdf.click();
  await expect(said).toHaveText('Preparing your report…');
  await at.getByRole('button', { name: '3 months' }).click();
  await cut();
  await expect(at.getByRole('alert')).toHaveText(
    `We couldn’t prepare the report for ${dates}. Please try again.`,
  );
  await reads(page);
});

test('reports: each person gets the ones they may have', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo, {
    ...PLACES,
    role: 'branch_admin',
  });
  const at = part(page, 'Reports');
  const names = at.locator('.dr-row__words b');
  await page.goto('/dashboard/giving#reports');
  await expect(names).toHaveText(['Everything', 'By purpose', 'By branch']);
  await expect(
    at.getByText('Only the branch you look after.', { exact: true }),
  ).toBeVisible();
  await reads(page);

  const as = async (role: Role) => {
    await sql(
      `UPDATE giving_admins SET role = $3, branch_id = NULL
       WHERE organisation_id = $1 AND user_id = $2`,
      [organisationId, userId, role],
    );
    await page.reload();
  };
  await as('viewer');
  await expect(names).toHaveText(['Everything', 'By purpose', 'By branch']);
  await expect(
    at.getByText('Your reports don’t show how to reach people.'),
  ).toBeVisible();
  await expect(at.getByText('Only the branch you look after.')).toHaveCount(0);

  await as('finance');
  await expect(names).toHaveText([
    'Everything',
    'By purpose',
    'By branch',
    'Money and your bank',
  ]);
  const turnOn = at.getByText(
    'Turn on “People choose a branch” in Branches to get a report for each one.',
  );
  await sql(
    'UPDATE giving_organisations SET branches_on = false WHERE id = $1',
    [organisationId],
  );
  await page.reload();
  await expect(names).toHaveText([
    'Everything',
    'By purpose',
    'Money and your bank',
  ]);
  // Only to those who can.
  await expect(turnOn).toHaveCount(0);
  await as('hq_admin');
  await expect(turnOn).toBeVisible();
});

test('reports on Giving Free: what they are, and the plan only for the owner @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo, {
    plan: 'free',
  });
  await page.goto('/dashboard/giving#reports');
  const at = part(page, 'Reports');
  await expect(
    at.getByRole('heading', { name: 'Reports come with Giving Pro' }),
  ).toBeVisible();
  await expect(at.getByRole('button')).toHaveCount(0);
  await reads(page);
  await at.getByRole('link', { name: 'See Giving Pro' }).click();
  await expect(part(page, 'Plan')).toBeVisible();

  await sql(
    `UPDATE giving_admins SET role = 'hq_admin' WHERE organisation_id = $1 AND user_id = $2`,
    [organisationId, userId],
  );
  await page.goto('/dashboard/giving#reports');
  await page.reload();
  await expect(
    at.getByText('Only the owner can get Giving Pro.'),
  ).toBeVisible();
  await expect(at.getByRole('link', { name: 'See Giving Pro' })).toHaveCount(0);
});

// ---------- what changed ----------

/** A change by them ("You"), by someone else, or by TipMe. */
async function writer(organisationId: string, userId: string) {
  const other = await seedOwner();
  return (action: string, by: 'you' | 'other' | 'tipme', minutesAgo: number) =>
    sql(
      `INSERT INTO giving_audit_events (id, organisation_id, actor_user_id, action, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, now() - make_interval(mins => $4))`,
      [
        organisationId,
        by === 'you' ? userId : by === 'other' ? other : null,
        action,
        minutesAgo,
      ],
    );
}
const DAY_MINUTES = 24 * 60;

test('what changed: each change under its day, with who and when, from today’s address too @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo);
  await page.goto(`/dashboard/giving/audit?org=${organisationId}`);
  const at = part(page, 'What changed');
  await expect(at.getByText('Nothing has changed yet')).toBeVisible();
  await expect(page).toHaveURL(/#log$/);
  await expect(
    at.getByText('Each change shows here with who made it.'),
  ).toBeVisible();
  await reads(page);

  const write = await writer(organisationId, userId);
  await write('verification.decided', 'tipme', 4 * DAY_MINUTES);
  await write('category.change', 'other', DAY_MINUTES);
  await write('giving.withdrawal_requested', 'you', 0);
  // Another part and back: it is read again, without a reload.
  await page.goto('/dashboard/giving#details');
  await expect(part(page, 'Details')).toBeVisible();
  await page.goto('/dashboard/giving#log');
  await expect(at.locator('.dr-row__words b')).toHaveText([
    'Asked to withdraw',
    'Changed a purpose',
    'Checked your organisation’s details',
  ]);
  await expect(at.locator('.dr-row__words small')).toHaveText([
    /^You, \d\d:\d\d$/,
    /^A TipMe user, \d\d:\d\d$/,
    /^TipMe, \d\d:\d\d$/,
  ]);
  await expect(at.getByRole('heading', { level: 2 })).toHaveText([
    'Today',
    'Yesterday',
    /^\d{1,2} [A-Z][a-z]+( 20\d\d)?$/,
  ]);
  await reads(page);
});

test('what changed: older changes, a page that fails, and one that never loads', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await running(page, testInfo, {
    role: 'hq_admin',
  });
  const write = await writer(organisationId, userId);
  await Promise.all(
    Array.from({ length: 51 }, (_, i) => write('look.change', 'you', i + 1)),
  );
  await page.goto('/dashboard/giving#log');
  const at = part(page, 'What changed');
  const rows = at.locator('.dr-row');
  await expect(rows).toHaveCount(50);
  const later = (url: URL) => AUDIT(url) && url.searchParams.has('cursor');
  await page.route(later, (route) => route.abort());
  await at.getByRole('button', { name: 'Show more' }).click();
  await expect(at.getByRole('alert')).toHaveText('The rest didn’t load.');
  await reads(page);
  await page.unroute(later);
  const asked: string[] = [];
  page.on('request', (request) => {
    if (later(new URL(request.url()))) asked.push(request.url());
  });
  // Two quick taps are one.
  await at.getByRole('button', { name: 'Try again' }).dblclick();
  await expect(rows).toHaveCount(51);
  expect(asked).toHaveLength(1);
  await expect(at.getByRole('button')).toHaveCount(0);
  // The button is gone: the keyboard goes on from the first new one.
  await expect(rows.last()).toBeFocused();

  await page.route(AUDIT, (route) =>
    route.fulfill({ status: 500, body: '{}' }),
  );
  await page.reload();
  const failed = at.getByRole('alert').filter({ hasText: 'That didn’t load.' });
  await expect(failed).toBeVisible();
  await page.unroute(AUDIT);
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(rows).toHaveCount(50);
});

// ---------- plan ----------

const DAY = 86_400_000;
const PRICE = '550000';
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const FREE = {
  plan: 'free',
  priceMinor: PRICE as string | null,
  period: null as object | null,
  next: null as object | null,
  openPurchase: null as object | null,
  lapsedAt: null as string | null,
  billingOn: true,
};
const month = (starts: number, status = 'ACTIVE') => ({
  startsAt: iso(starts),
  endsAt: iso(starts + 30),
  graceEndsAt: iso(starts + 44),
  status,
});
const PRO = { ...FREE, plan: 'pro', period: month(-10) };
const GRACE = { ...PRO, period: month(-32, 'GRACE') };
const WAITING = {
  purchaseId: '00000000-0000-7000-8000-0000000000p1',
  status: 'PENDING',
  amountMinor: PRICE,
  currency: 'NGN',
  checkoutUrl: 'https://checkout.example.test/pay',
  expiresAt: iso(1),
  paidAt: null,
};
const PURPOSES = [
  'School fees',
  'Hot meals',
  'Building',
  'Books',
  'General',
  'Transport',
  'Uniforms',
  'Clean water',
];
const idOf = (n: number, kind = '0') =>
  `00000000-0000-7000-8000-0000000000${kind}${n}`;
const KEEP = {
  limit: 6,
  categories: PURPOSES.map((name, position) => ({
    id: idOf(position + 1),
    name,
    icon: 'gift',
    position,
    giftsLast90Days: [58, 49, 30, 21, 18, 9, 4, 1][position]!,
  })),
  admins: [
    { adminId: idOf(2, 'a'), name: 'Halima Yusuf', joinedAt: iso(-100) },
    { adminId: idOf(1, 'a'), name: 'Kemi Adebisi', joinedAt: iso(-400) },
  ],
  chosen: false,
  categoriesChosen: false,
  keep: {
    categoryIds: [1, 2, 3, 4, 5, 6].map((n) => idOf(n)),
    adminId: idOf(1, 'a'),
  },
  paused: { categories: 0, admins: 0 },
};

/** Answers the plan's reads in the server's shapes, whatever `now` holds at the time. */
async function standIn(page: Page, organisationId: string, first: typeof FREE) {
  const now = {
    plan: first,
    keep: KEEP as typeof KEEP,
    /** What a buy or a save is refused with; a save with none is taken. */
    refusal: { status: 503, code: 'PRO_CHECKOUT_UNAVAILABLE' } as {
      status: number;
      code: string;
    } | null,
    failing: false,
    /** Set to hold the answer to a buy. */
    held: null as Promise<void> | null,
    reads: 0,
  };
  const bought: unknown[] = [];
  const saved: unknown[] = [];
  const refuse = ({ status, code }: { status: number; code: string }) => ({
    status,
    json: { error: { code, message: 'No', reference: 'r' } },
  });
  await page.route(
    `**/v1/me/giving/organisations/${organisationId}/pro**`,
    async (route) => {
      const request = route.request();
      const posted = request.method() === 'POST';
      if (now.failing) return route.fulfill({ status: 500, body: '{}' });
      if (request.url().endsWith('/pro/keep')) {
        if (!posted) return route.fulfill({ json: { data: now.keep } });
        saved.push(request.postDataJSON());
        return route.fulfill(
          now.refusal ? refuse(now.refusal) : { json: { data: now.keep } },
        );
      }
      if (!posted) {
        now.reads += 1;
        return route.fulfill({ json: { data: now.plan } });
      }
      bought.push(request.postDataJSON());
      await now.held;
      // Never a checkout: no payment is started here.
      return route.fulfill(refuse(now.refusal!));
    },
  );
  return { now, bought, saved };
}

test('Giving Free: what is used, what Pro adds, and a payment that can’t be taken @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'free' });
  const stand = await standIn(page, organisationId, FREE);
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const card = at.getByRole('region', { name: 'Your plan now' });
  await expect(card).toContainText('Giving Free');
  await expect(card).toContainText('For one place and a small team.');
  await expect(card).toContainText('Purposes showing6 of 6');
  await expect(card).toContainText('People besides you0 of 1');
  const pro = at.getByRole('region', { name: 'Giving Pro' });
  await expect(pro).toContainText('₦5,500 a month');
  await expect(pro).toContainText(
    'Card or bank transfer. It’s never taken from gifts, and it doesn’t renew by itself.',
  );
  await expect(pro.getByRole('listitem')).toHaveCount(7);
  await expect(pro).toContainText('As many purposes as you likeFree shows 6');
  await expect(at.getByText('If Giving Pro ends')).toHaveCount(0);
  await reads(page);

  let release: () => void = () => {};
  stand.now.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await pro.getByRole('button', { name: 'Get Giving Pro' }).click();
  const opening = pro.getByRole('button', { name: 'Opening the payment…' });
  await expect(opening).toBeFocused();
  await opening.click();
  release();
  await expect(at.getByRole('alert')).toHaveText(
    'We can’t take this payment right now. Try again in a few minutes.',
  );
  expect(stand.bought).toEqual([
    { expectedAmountMinor: PRICE, method: 'card' },
  ]);
  await reads(page);

  // The price moved while this was open: the new one is what is asked for next.
  stand.now.refusal = { status: 409, code: 'PRO_PRICE_CHANGED' };
  stand.now.plan = { ...FREE, priceMinor: '600000' };
  await pro.getByRole('button', { name: 'Get Giving Pro' }).click();
  await expect(at.getByRole('alert')).toHaveText(
    'The price has changed. This is the new one.',
  );
  await expect(pro).toContainText('₦6,000 a month');

  await page.context().setOffline(true);
  await expect(
    pro.getByRole('button', { name: 'Get Giving Pro' }),
  ).toBeDisabled();
  await page.context().setOffline(false);
});

test('waiting for the payment: back to paying, check again, and it lands by itself @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'free' });
  const stand = await standIn(page, organisationId, {
    ...FREE,
    openPurchase: WAITING,
  });
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const waiting = at.getByRole('region', {
    name: 'We’re waiting for your payment',
  });
  await expect(waiting).toContainText(
    'Giving Pro starts as soon as it lands. You don’t need to pay again.',
  );
  await expect(
    waiting.getByRole('link', { name: 'Go back to paying' }),
  ).toHaveAttribute('href', WAITING.checkoutUrl);
  // Nothing to buy a second time.
  await expect(at.getByRole('region', { name: 'Giving Pro' })).toHaveCount(0);
  await reads(page);
  await waiting.getByRole('button', { name: 'Check again' }).click();
  await expect(waiting.getByText('Still waiting.')).toBeVisible();

  // Our payment partner hasn't said yet: nowhere to pay.
  stand.now.plan = {
    ...FREE,
    openPurchase: { ...WAITING, status: 'UNKNOWN', checkoutUrl: null },
  };
  await waiting.getByRole('button', { name: 'Check again' }).click();
  await expect(
    waiting.getByRole('link', { name: 'Go back to paying' }),
  ).toHaveCount(0);

  // Coming back before the phone's network does: the way back to paying stays.
  const look = () =>
    page.evaluate(() => window.dispatchEvent(new Event('focus')));
  stand.now.failing = true;
  const failed = page.waitForResponse(/\/pro$/);
  await look();
  await failed;
  await waiting.getByRole('button', { name: 'Check again' }).click();
  await expect(
    waiting.getByText('We couldn’t check. Try again.'),
  ).toBeVisible();
  await expect(at.getByText('That didn’t load.')).toHaveCount(0);
  stand.now.failing = false;

  // It lands while they are in the bank's app: coming back is enough.
  await sql(`UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`, [
    organisationId,
  ]);
  stand.now.plan = PRO;
  await look();
  await expect(at.getByRole('region', { name: 'Your plan now' })).toContainText(
    'Paid until',
  );
  await expect(waiting).toHaveCount(0);
  await expect(toast(page, 'Giving Pro is on')).toBeVisible();
});

const NOT_CONFIRMED =
  'That payment wasn’t confirmed, so nothing was added. If money left your account, contact us before you pay again.';

test('a payment that closes unpaid is never called on, for a renewal or on Free', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  const stand = await standIn(page, organisationId, {
    ...PRO,
    openPurchase: WAITING,
  });
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const waiting = at.getByRole('region', {
    name: 'We’re waiting for your payment',
  });
  const look = () =>
    page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(waiting).toContainText('Your next month is added');
  stand.now.plan = PRO;
  await look();
  await expect(waiting).toHaveCount(0);
  await expect(at.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  // Counted once: a toast goes by itself, so waiting for none would always pass.
  expect(await toast(page, 'Giving Pro is on').count()).toBe(0);
  await reads(page);

  // Paid after all, a little late: the words go with it.
  stand.now.plan = { ...PRO, next: { startsAt: iso(20), endsAt: iso(50) } };
  await look();
  await expect(at.getByRole('region', { name: 'Your plan now' })).toContainText(
    'The next month is paid too',
  );
  await expect(at.getByText(NOT_CONFIRMED)).toHaveCount(0);

  await sql(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
    organisationId,
  ]);
  stand.now.plan = { ...FREE, openPurchase: WAITING };
  await page.reload();
  await expect(waiting).toBeVisible();
  stand.now.plan = FREE;
  await look();
  await expect(at.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  await expect(
    at.getByRole('button', { name: 'Get Giving Pro' }),
  ).toBeEnabled();
});

test('paid for in another tab, or before Back: the month isn’t offered again', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  const stand = await standIn(page, organisationId, PRO);
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const renew = at.getByRole('button', { name: 'Renew Giving Pro' });
  const paid = { ...PRO, next: { startsAt: iso(20), endsAt: iso(50) } };
  await expect(renew).toBeEnabled();

  // Another tab.
  stand.now.plan = paid;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(renew).toHaveCount(0);

  // The browser brings this page back as it was.
  stand.now.plan = PRO;
  await page.reload();
  await expect(renew).toBeEnabled();
  stand.now.plan = paid;
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await expect(renew).toHaveCount(0);

  // Another part and back.
  stand.now.plan = PRO;
  await page.reload();
  await expect(renew).toBeEnabled();
  stand.now.plan = paid;
  await page.goto('/dashboard/giving#details');
  await expect(part(page, 'Details')).toBeVisible();
  await page.goto('/dashboard/giving#plan');
  await expect(renew).toHaveCount(0);

  // Two windows side by side: the press itself is the first thing this one hears of.
  stand.now.plan = PRO;
  await page.reload();
  await expect(renew).toBeEnabled();
  stand.now.plan = paid;
  await renew.click();
  await expect(renew).toHaveCount(0);
  await expect(at.getByRole('region', { name: 'Your plan now' })).toContainText(
    'The next month is paid too',
  );
  // And one that can't be checked isn't opened.
  stand.now.plan = PRO;
  await page.reload();
  await expect(renew).toBeEnabled();
  stand.now.failing = true;
  await renew.click();
  await expect(at.getByRole('alert')).toHaveText(
    'Something went wrong on our side. Please try again.',
  );
  await expect(renew).toBeEnabled();
  expect(stand.bought).toEqual([]);
});

test('what a refusal says stays while it is true, and goes with the payment it was about', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  const stand = await standIn(page, organisationId, PRO);
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const renew = at.getByRole('button', { name: 'Renew Giving Pro' });
  const look = () =>
    page.evaluate(() => window.dispatchEvent(new Event('focus')));
  /** Presses Renew; `meanwhile` happens while the answer is on its way. */
  const press = async (meanwhile: () => Promise<void> | void) => {
    let release: () => void = () => {};
    stand.now.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const before = stand.bought.length;
    await renew.click();
    await expect.poll(() => stand.bought.length).toBe(before + 1);
    await meanwhile();
    release();
  };
  await expect(renew).toBeEnabled();

  // Looked at while it was being opened, then refused: nothing was ever paid.
  await press(async () => {
    stand.now.plan = { ...PRO, openPurchase: WAITING };
    const { reads: read } = stand.now;
    await look();
    await page.waitForTimeout(500);
    expect(stand.now.reads).toBe(read);
    stand.now.plan = PRO;
  });
  await expect(at.getByRole('alert')).toHaveText(
    'We can’t take this payment right now. Try again in a few minutes.',
  );
  await expect(renew).toBeEnabled();

  // Another tab opened one first.
  stand.now.refusal = { status: 409, code: 'PRO_PURCHASE_OPEN' };
  await press(() => {
    stand.now.plan = { ...PRO, openPurchase: WAITING };
  });
  await expect(at.getByRole('alert')).toContainText('is already open');
  // The month it paid for has begun, so another can be bought.
  stand.now.plan = { ...PRO, period: month(-1) };
  await look();
  await expect(renew).toBeEnabled();
  await expect(at.getByRole('alert')).toHaveText('');
});

test('Giving Pro: paid until when, its last days, and a next month already paid', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  const stand = await standIn(page, organisationId, PRO);
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const card = at.getByRole('region', { name: 'Your plan now' });
  await expect(card).toContainText(
    /Paid until \d+ \w+.*If you don’t renew, everything keeps working until/,
  );
  await expect(card).toContainText('Purposes showing6 no limit');
  await expect(card).toContainText('People besides you0 of 25');
  await expect(
    at.getByRole('button', { name: 'Renew Giving Pro' }),
  ).toBeEnabled();
  await expect(at.getByRole('listitem')).toHaveCount(0);
  const nav = main(page).getByRole('navigation', {
    name: 'Giving',
    exact: true,
  });
  const link = nav.getByRole('link', { name: /^Plan/ });
  await expect(link).toHaveAccessibleName('Plan');

  stand.now.plan = { ...PRO, next: { startsAt: iso(20), endsAt: iso(50) } };
  await page.reload();
  await expect(card).toContainText('The next month is paid too, until');
  await expect(
    at.getByRole('button', { name: 'Renew Giving Pro' }),
  ).toHaveCount(0);

  // The last days: said on the plan, and in the list from any part.
  stand.now.plan = GRACE;
  await page.goto('/dashboard/giving#gifts');
  await page.reload();
  await expect(link).toHaveAccessibleName(/Needs your attention/);
  await link.click();
  await expect(card).toContainText(
    /Your month ended on .* Everything keeps working until .* Renew by then to keep it\./,
  );
  await reads(page);

  await sql(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
       suspended_reason = 'Test' WHERE id = $1`,
    [organisationId],
  );
  stand.now.plan = PRO;
  await page.reload();
  await expect(
    at.getByText('You can renew once Bright Steps is back on.'),
  ).toBeVisible();
  await expect(
    at.getByRole('button', { name: 'Renew Giving Pro' }),
  ).toHaveCount(0);
});

test('Giving Pro ended, isn’t on sale, or waits for TipMe; and a plan that didn’t load @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo, { plan: 'free' });
  const stand = await standIn(page, organisationId, {
    ...FREE,
    lapsedAt: iso(-3),
  });
  stand.now.keep = { ...KEEP, paused: { categories: 2, admins: 2 } };
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  await expect(at.getByRole('region', { name: 'Your plan now' })).toContainText(
    '2 purposes are put away and 2 people can’t get in. Renew and everything comes back as it was.',
  );
  await expect(
    at.getByRole('button', { name: 'Renew Giving Pro' }),
  ).toBeVisible();
  await reads(page);

  stand.now.plan = { ...FREE, priceMinor: null };
  await page.reload();
  await expect(
    at.getByText('It isn’t on sale yet. This is what it adds.'),
  ).toBeVisible();
  await expect(at.getByRole('button')).toHaveCount(0);
  await expect(at.getByText('₦')).toHaveCount(0);
  await reads(page);

  stand.now.plan = FREE;
  await sql(
    `UPDATE giving_organisations SET status = 'pending', verified_at = NULL,
       verified_by = NULL WHERE id = $1`,
    [organisationId],
  );
  await page.reload();
  await expect(
    at.getByText('You can get it once TipMe verifies you.'),
  ).toBeVisible();
  await expect(at.getByText('₦5,500')).toBeVisible();
  await expect(at.getByRole('button')).toHaveCount(0);

  stand.now.failing = true;
  await page.reload();
  const failed = at.getByRole('alert').filter({ hasText: 'That didn’t load.' });
  await expect(failed).toBeVisible();
  stand.now.failing = false;
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(at.getByText('₦5,500')).toBeVisible();
});

test('if Giving Pro ends: the owner chooses the purposes and the person who stay @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await running(page, testInfo);
  const stand = await standIn(page, organisationId, GRACE);
  await page.goto('/dashboard/giving#plan');
  const at = part(page, 'Plan');
  const row = at.getByRole('button', { name: /^If Giving Pro ends/ });
  await expect(row).toContainText('Choose what stays');
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'If Giving Pro ends' });
  await expect(sheet).toContainText('You go back to Giving Free.');
  const stays = sheet.getByRole('group', {
    name: 'Purposes that stay, up to 6',
  });
  await expect(stays.getByRole('checkbox', { checked: true })).toHaveCount(6);
  await expect(sheet).toContainText('6 of 6 chosen');
  await expect(stays).toContainText('School fees58 gifts in 90 days');
  await expect(stays).toContainText('Clean water1 gift in 90 days');
  await expect(sheet).toContainText('You haven’t chosen yet');
  const eighth = stays.getByRole('checkbox', { name: /^Clean water/ });
  await expect(eighth).toBeDisabled();
  await stays.getByRole('checkbox', { name: /^Books/ }).uncheck();
  await expect(sheet).toContainText('5 of 6 chosen');
  await eighth.check();
  const who = sheet.getByRole('group', { name: 'The HQ admin who stays' });
  await expect(who).toContainText('Kemi AdebisiHere longest');
  await expect(who.getByRole('radio', { name: /^Kemi/ })).toBeChecked();
  await who.getByRole('radio', { name: 'Halima Yusuf' }).check();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  // The list moved under them: it says so, and shows what there is now.
  stand.now.refusal = { status: 400, code: 'VALIDATION_FAILED' };
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet.getByRole('alert')).toHaveText(
    'Something on this list has changed. Check it and save again.',
  );
  await expect(stays.getByRole('checkbox', { name: /^Books/ })).toBeChecked();
  await stays.getByRole('checkbox', { name: /^Books/ }).uncheck();
  stand.now.refusal = null;
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(
    toast(page, 'Saved. This is what stays if Giving Pro ends'),
  ).toBeVisible();
  expect(stand.saved.at(-1)).toEqual({
    categoryIds: [1, 2, 3, 5, 6].map((n) => idOf(n)),
    adminId: idOf(1, 'a'),
  });
  await expect(row).toBeFocused();

  // Everything fits Free: nothing to choose.
  stand.now.keep = {
    ...KEEP,
    categories: KEEP.categories.slice(0, 4),
    admins: KEEP.admins.slice(0, 1),
  };
  await page.reload();
  await expect(row).toContainText('What happens then');
  await row.click();
  await expect(sheet).toContainText(
    'All your purposes and your HQ admin stay. They fit Giving Free.',
  );
  await expect(sheet.getByRole('checkbox')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);

  // It doesn't load: said, and tried again, in the sheet.
  await page.route(KEEPS, (route) =>
    route.fulfill({ status: 500, body: '{}' }),
  );
  await row.click();
  await expect(sheet.getByRole('alert')).toContainText(
    'What stays when Giving Pro ends didn’t load.',
  );
  await page.unroute(KEEPS);
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet).toContainText('They fit Giving Free.');
});

test('long names fit the narrowest phone, and every one reads in the dark', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { organisationId, userId } = await running(page, testInfo, {
    ...PLACES,
    name: 'The Redeemed Fellowship of Everlasting Kindness and Hope, Port Harcourt',
  });
  const stand = await standIn(page, organisationId, {
    ...PRO,
    priceMinor: '123456700',
  });
  const long = 'Rebuilding-the-assembly-hall-and-the-roof';
  stand.now.keep = {
    ...KEEP,
    categories: KEEP.categories.map((one, i) =>
      i ? one : { ...one, name: long, giftsLast90Days: 1_234_567 },
    ),
  };
  const write = await writer(organisationId, userId);
  await write('direct_account.started', 'other', 1);
  await sql(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
       suspended_reason = 'Test' WHERE id = $1`,
    [organisationId],
  );
  for (const [hash, name, seen] of [
    ['reports', 'Reports', 'Totals, purposes, branches'],
    ['log', 'What changed', 'A TipMe user,'],
    ['plan', 'Plan', 'If you don’t renew'],
  ] as const) {
    await page.goto(`/dashboard/giving#${hash}`);
    await page.reload();
    const words = part(page, name).getByText(seen);
    await expect(words).toBeVisible();
    await reads(page);
    await main(page).evaluate((node) => node.setAttribute('data-look', 'dark'));
    await reads(page);
    expect(await contrast(words)).toBeGreaterThanOrEqual(4.5);
    for (const width of [768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(words).toBeVisible();
      expect(await fitsViewport(page), `${hash} at ${width}`).toBe(true);
    }
    await page.setViewportSize({ width: 320, height: 700 });
  }
  await part(page, 'Plan')
    .getByRole('button', { name: /^If Giving Pro ends/ })
    .click();
  await expect(page.getByRole('dialog').getByText(long)).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
});
