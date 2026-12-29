import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GIVING_ACTIONS,
  GIVING_DEFAULT_CATEGORIES,
  GIVING_DEFAULT_GRACE_DAYS,
  GIVING_DEFAULT_QUICK_PICKS_MINOR,
  GIVING_DEFAULT_ROUTE,
  GIVING_FREE_ADMIN_LIMIT,
  GIVING_FREE_CATEGORY_LIMIT,
  GIVING_FREE_RANGE_DAYS,
  GIVING_ICONS,
  GIVING_PRO_ADMIN_LIMIT,
  GIVING_PRO_RANGE_DAYS,
  GIVING_PRO_ROLES,
  GIVING_RECEIPT_EMAIL_DAYS,
  GIVING_ROLES,
  GIVING_ROUTES,
  DEFAULT_CARD_COST,
  branchesInForce,
  checkoutMethodsFor,
  defaultKeptAdmin,
  defaultKeptCategories,
  givingMay,
  givingReadiness,
  givingRefusalCode,
  GIVING_FEE_DEFAULTS,
  priceGift,
  givingPathSlugProblem,
  isReservedHandle,
  newGiftReference,
  organisationSlugProblem,
} from '../dist/index.js';

test('the Giving limits are the plan’s', () => {
  assert.equal(GIVING_FREE_CATEGORY_LIMIT, 6);
  assert.equal(GIVING_FREE_ADMIN_LIMIT, 1);
  assert.equal(GIVING_PRO_ADMIN_LIMIT, 25);
  assert.deepEqual(GIVING_DEFAULT_QUICK_PICKS_MINOR, [
    200_000n,
    500_000n,
    1_000_000n,
  ]);
  assert.equal(GIVING_DEFAULT_GRACE_DAYS, 14);
  assert.equal(GIVING_RECEIPT_EMAIL_DAYS, 180);
  assert.equal(GIVING_FREE_RANGE_DAYS, 92);
  assert.equal(GIVING_PRO_RANGE_DAYS, 1096);
  assert.deepEqual(GIVING_PRO_ROLES, ['branch_admin', 'finance', 'viewer']);
});

test('givingMay reproduces §3’s table row by row', () => {
  // View all branches and consolidated totals.
  assert.equal(givingMay('owner', 'view_all'), true);
  assert.equal(givingMay('hq_admin', 'view_all'), true);
  assert.equal(givingMay('branch_admin', 'view_all'), false);
  assert.equal(givingMay('finance', 'view_all'), true);
  assert.equal(givingMay('viewer', 'view_all'), true);
  // View own branch: everyone, a branch admin only their own.
  for (const role of ['owner', 'hq_admin', 'finance', 'viewer'])
    assert.equal(givingMay(role, 'view_branch'), true, role);
  assert.equal(
    givingMay('branch_admin', 'view_branch', { ownBranch: true }),
    true,
  );
  assert.equal(
    givingMay('branch_admin', 'view_branch', { ownBranch: false }),
    false,
  );
  assert.equal(givingMay('branch_admin', 'view_branch'), false);
  // Organisation categories.
  assert.equal(givingMay('hq_admin', 'manage_org_categories'), true);
  assert.equal(givingMay('branch_admin', 'manage_org_categories'), false);
  assert.equal(givingMay('finance', 'manage_org_categories'), false);
  assert.equal(givingMay('viewer', 'manage_org_categories'), false);
  // Own branch's categories and QR code.
  assert.equal(givingMay('hq_admin', 'manage_branch_categories'), true);
  assert.equal(
    givingMay('branch_admin', 'manage_branch_categories', { ownBranch: true }),
    true,
  );
  assert.equal(
    givingMay('branch_admin', 'manage_branch_categories', {
      ownBranch: false,
    }),
    false,
  );
  assert.equal(givingMay('finance', 'manage_branch_categories'), false);
  assert.equal(givingMay('viewer', 'manage_branch_categories'), false);
  // Branches and admins.
  assert.equal(givingMay('hq_admin', 'manage_branches_admins'), true);
  for (const role of ['branch_admin', 'finance', 'viewer'])
    assert.equal(givingMay(role, 'manage_branches_admins'), false, role);
  // Settlement, reports and export.
  assert.equal(givingMay('hq_admin', 'export'), true);
  assert.equal(givingMay('branch_admin', 'export', { ownBranch: true }), true);
  assert.equal(
    givingMay('branch_admin', 'export', { ownBranch: false }),
    false,
  );
  assert.equal(givingMay('branch_admin', 'export'), false);
  assert.equal(givingMay('finance', 'export'), true);
  assert.equal(givingMay('viewer', 'export'), false);
  assert.equal(givingMay('viewer', 'reports'), true);
  assert.equal(givingMay('finance', 'reports'), true);
  assert.equal(givingMay('branch_admin', 'reports', { ownBranch: true }), true);
  assert.equal(givingMay('branch_admin', 'reports'), false);
  // Profile: owner and HQ admin; verification and plan: owner only.
  assert.equal(givingMay('hq_admin', 'edit_profile'), true);
  for (const role of ['branch_admin', 'finance', 'viewer'])
    assert.equal(givingMay(role, 'edit_profile'), false, role);
  assert.equal(givingMay('hq_admin', 'manage_verification_plan'), false);
  for (const role of ['branch_admin', 'finance', 'viewer'])
    assert.equal(givingMay(role, 'manage_verification_plan'), false, role);
});

test('the owner may do every action, with or without a branch', () => {
  for (const action of GIVING_ACTIONS) {
    assert.equal(givingMay('owner', action), true, action);
    assert.equal(
      givingMay('owner', action, { ownBranch: false }),
      true,
      action,
    );
  }
  assert.deepEqual(GIVING_ROLES, [
    'owner',
    'hq_admin',
    'branch_admin',
    'finance',
    'viewer',
  ]);
});

test('organisation slugs: Business’s charset, 3 to 40, never a reserved word', () => {
  assert.equal(organisationSlugProblem('give'), 'reserved');
  assert.equal(organisationSlugProblem('gift'), 'reserved');
  // /give/pay/<gift> is TipMe's own payment page.
  assert.equal(organisationSlugProblem('pay'), 'reserved');
  assert.equal(organisationSlugProblem('ab'), 'too_short');
  assert.equal(organisationSlugProblem('grace-assembly'), null);
  assert.equal(organisationSlugProblem('Grace'), 'characters');
  assert.equal(organisationSlugProblem('a'.repeat(41)), 'too_long');
  assert.equal(organisationSlugProblem('a'.repeat(40)), null);
  assert.equal(organisationSlugProblem(''), 'empty');
});

test('branch and category slugs run 1 to 30', () => {
  assert.equal(givingPathSlugProblem('building-project'), null);
  assert.equal(givingPathSlugProblem('a'), null);
  assert.equal(givingPathSlugProblem('a'.repeat(31)), 'too_long');
  assert.equal(givingPathSlugProblem('Ikeja'), 'characters');
  assert.equal(givingPathSlugProblem(''), 'empty');
});

test('give and gift are reserved handles', () => {
  assert.equal(isReservedHandle('gift'), true);
  assert.equal(isReservedHandle('give'), true);
});

test('the default categories are §6.3’s six, in order, each with an icon in the list', () => {
  assert.deepEqual(
    GIVING_DEFAULT_CATEGORIES.map((c) => c.name),
    [
      'Tithe',
      'Offering',
      'Thanksgiving',
      'Building Project',
      'Welfare',
      'Other',
    ],
  );
  assert.deepEqual(
    GIVING_DEFAULT_CATEGORIES.map((c) => c.slug),
    [
      'tithe',
      'offering',
      'thanksgiving',
      'building-project',
      'welfare',
      'other',
    ],
  );
  for (const c of GIVING_DEFAULT_CATEGORIES) {
    assert.ok(GIVING_ICONS.includes(c.icon), c.icon);
    assert.equal(givingPathSlugProblem(c.slug), null, c.slug);
  }
});

test('gift references look like TMG-XXXX-XXXX in Crockford base32', () => {
  const pattern = /^TMG-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
  for (let i = 0; i < 50; i += 1) assert.match(newGiftReference(), pattern);
  assert.equal(
    newGiftReference(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7])),
    'TMG-0123-4567',
  );
  assert.equal(
    newGiftReference(Uint8Array.from([31, 30, 29, 28, 27, 26, 25, 24])),
    'TMG-ZYXW-VTSR',
  );
  assert.throws(() => newGiftReference(new Uint8Array(3)));
});

test('branches count only on Pro with branches on', () => {
  assert.equal(branchesInForce({ plan: 'pro', branchesOn: true }), true);
  assert.equal(branchesInForce({ plan: 'pro', branchesOn: false }), false);
  assert.equal(branchesInForce({ plan: 'free', branchesOn: true }), false);
  assert.equal(branchesInForce({ plan: 'free', branchesOn: false }), false);
});

test('on a lapse the default keeps the 6 categories with most gifts, ties by position', () => {
  const counts = [9, 0, 5, 5, 1, 7, 3, 2];
  const rows = counts.map((giftsLast90Days, i) => ({
    id: `c${i}`,
    giftsLast90Days,
    position: i,
  }));
  // Counts 9, 7, 5, 5, 3, 2 → positions 0, 5, 2, 3, 6, 7.
  assert.deepEqual(defaultKeptCategories(rows), [
    'c0',
    'c5',
    'c2',
    'c3',
    'c6',
    'c7',
  ]);
  // Ties go to the lower position whatever the input order.
  assert.deepEqual(defaultKeptCategories([...rows].reverse()), [
    'c0',
    'c5',
    'c2',
    'c3',
    'c6',
    'c7',
  ]);
  assert.deepEqual(defaultKeptCategories(rows, 2), ['c0', 'c5']);
  assert.equal(GIVING_FREE_CATEGORY_LIMIT, 6);
  assert.deepEqual(defaultKeptCategories(rows.slice(0, 3)), ['c0', 'c2', 'c1']);
  assert.deepEqual(defaultKeptCategories([]), []);
});

test('on a lapse the default kept admin is the longest-serving', () => {
  assert.equal(defaultKeptAdmin([]), null);
  assert.equal(
    defaultKeptAdmin([
      { id: 'b', createdAt: new Date('2026-03-02T00:00:00Z') },
      { id: 'a', createdAt: new Date('2026-03-01T00:00:00Z') },
      { id: 'c', createdAt: new Date('2026-04-01T00:00:00Z') },
    ]),
    'a',
  );
  // Same moment: the smaller id, so the answer never depends on row order.
  const at = new Date('2026-03-01T00:00:00Z');
  assert.equal(
    defaultKeptAdmin([
      { id: 'y', createdAt: at },
      { id: 'x', createdAt: at },
    ]),
    'x',
  );
});

// Giving phase 2 (P2-5): the organisation pays TipMe's fee all-in, out of the gift, so the giver pays
// the amount and nothing more; a TipMe-pays Giving waiver makes the fee 0.
const NO_WAIVER = { payer: 'default', ruleId: null };
const RULE = '0b0b0b0b-0000-4000-8000-000000000019';

test('the Giving fee defaults are 3% on Free and 2.5% on Pro', () => {
  assert.deepEqual(GIVING_FEE_DEFAULTS, { freeBps: 300n, proBps: 250n });
});

test('priceGift: the organisation pays the fee all-in, the giver pays the amount', () => {
  assert.deepEqual(
    priceGift({ amountMinor: 600_000n, plan: 'free', waiver: NO_WAIVER }),
    {
      giverTotalMinor: 600_000n,
      feeBps: 300n,
      feeMinor: 18_000n,
      organisationMinor: 582_000n,
      feeWaiverId: null,
    },
  );
  assert.deepEqual(
    priceGift({ amountMinor: 600_000n, plan: 'pro', waiver: NO_WAIVER }),
    {
      giverTotalMinor: 600_000n,
      feeBps: 250n,
      feeMinor: 15_000n,
      organisationMinor: 585_000n,
      feeWaiverId: null,
    },
  );
});

test('priceGift: a per-organisation fee overrides the plan rate, and a TipMe waiver beats it', () => {
  const amountMinor = 1_000_000n;
  const price = (plan, customBps, waiver = NO_WAIVER) =>
    priceGift({ amountMinor, plan, waiver, customBps });
  const free = price('free', null);
  assert.equal(free.feeBps, 300n);
  assert.equal(free.feeMinor, 30_000n);
  const pro = price('pro', undefined);
  assert.equal(pro.feeBps, 250n);
  assert.equal(pro.feeMinor, 25_000n);
  const freeCustom = price('free', 400n);
  assert.equal(freeCustom.feeBps, 400n);
  assert.equal(freeCustom.feeMinor, 40_000n);
  assert.equal(freeCustom.organisationMinor, 960_000n);
  const proCustom = price('pro', 150n);
  assert.equal(proCustom.feeBps, 150n);
  assert.equal(proCustom.feeMinor, 15_000n);
  const waived = price('free', 400n, { payer: 'tipme', ruleId: 'rule-1' });
  assert.equal(waived.feeBps, 0n);
  assert.equal(waived.feeMinor, 0n);
  assert.equal(waived.organisationMinor, amountMinor);
  assert.equal(waived.feeWaiverId, 'rule-1');
});

test('priceGift rounds the fee half up, as every quote does', () => {
  // 3% of 100_050 is 3001.5 kobo, so 3002.
  const price = priceGift({
    amountMinor: 100_050n,
    plan: 'free',
    waiver: NO_WAIVER,
  });
  assert.equal(price.feeMinor, 3_002n);
  assert.equal(price.organisationMinor, 97_048n);
});

test('priceGift with rates uses them instead of the defaults', () => {
  const price = priceGift({
    amountMinor: 1_000_000n,
    plan: 'free',
    waiver: NO_WAIVER,
    rates: { freeBps: 500n, proBps: 100n },
  });
  assert.equal(price.feeBps, 500n);
  assert.equal(price.feeMinor, 50_000n);
  assert.equal(
    priceGift({
      amountMinor: 1_000_000n,
      plan: 'pro',
      waiver: NO_WAIVER,
      rates: { freeBps: 500n, proBps: 100n },
    }).feeMinor,
    10_000n,
  );
});

// Task 19: a Giving fee waiver (fee waivers W1, kind rules only). TipMe pays the fee, so the fee is
// 0 at 0 bps, the organisation gets the whole gift, and the gift carries the rule's id.
test('priceGift with a TipMe-pays waiver: no fee, the organisation gets the whole gift, the rule is named', () => {
  for (const plan of ['free', 'pro']) {
    assert.deepEqual(
      priceGift({
        amountMinor: 600_000n,
        plan,
        waiver: { payer: 'tipme', ruleId: RULE },
      }),
      {
        giverTotalMinor: 600_000n,
        feeBps: 0n,
        feeMinor: 0n,
        organisationMinor: 600_000n,
        feeWaiverId: RULE,
      },
    );
  }
});

test('priceGift refuses a TipMe-pays waiver that names no rule: a waived gift always records its rule', () => {
  assert.throws(
    () =>
      priceGift({
        amountMinor: 750_000n,
        plan: 'free',
        waiver: { payer: 'tipme', ruleId: null },
      }),
    RangeError,
  );
});

// Profit guards (owner, 27 Nov 2026): card only where TipMe's share covers it. A waived gift's fee
// is 0, so even the largest gift offers bank transfer only.
test('a waived gift offers bank transfer only, at any amount', () => {
  for (const amountMinor of [200_000n, 100_000_000n, 999_999_999_999n]) {
    const price = priceGift({
      amountMinor,
      plan: 'pro',
      waiver: { payer: 'tipme', ruleId: RULE },
    });
    assert.deepEqual(
      checkoutMethodsFor({
        amountMinor: price.giverTotalMinor,
        tipmeShareMinor: price.feeMinor,
        card: DEFAULT_CARD_COST,
      }),
      ['bank_transfer'],
    );
  }
});

test('a gift is taken by one of two routes, and new organisations start on You collect', () => {
  assert.deepEqual([...GIVING_ROUTES], ['direct', 'collect']);
  assert.equal(GIVING_DEFAULT_ROUTE, 'collect');
});

test('givingReadiness: verified first, then the collect switch, then a wired route', () => {
  const both = { direct: true, collect: true };
  const providers = { direct: 'mock', collect: 'mock' };
  for (const verified of [true, false])
    for (const route of GIVING_ROUTES)
      for (const collectOn of [true, false]) {
        const got = givingReadiness({
          verified,
          route,
          wired: both,
          collectOn,
          providers,
          accountReady: true,
        });
        const reason = !verified
          ? 'not_verified'
          : route === 'collect' && !collectOn
            ? 'collect_off'
            : null;
        assert.deepEqual(got, { takingGifts: reason === null, reason });
      }
  // A route nobody wired is unavailable, even with the switch on.
  assert.deepEqual(
    givingReadiness({
      verified: true,
      route: 'collect',
      wired: { direct: true, collect: false },
      collectOn: true,
      providers,
      accountReady: true,
    }),
    { takingGifts: false, reason: 'route_unavailable' },
  );
  // The switch is judged before the wiring.
  assert.equal(
    givingReadiness({
      verified: true,
      route: 'collect',
      wired: { direct: true, collect: false },
      collectOn: false,
      providers,
      accountReady: true,
    }).reason,
    'collect_off',
  );
  // Unverified wins over every other reason.
  assert.equal(
    givingReadiness({
      verified: false,
      route: 'collect',
      wired: { direct: false, collect: false },
      collectOn: false,
      providers,
      accountReady: true,
    }).reason,
    'not_verified',
  );
  // Direct ignores the collect switch.
  assert.deepEqual(
    givingReadiness({
      verified: true,
      route: 'direct',
      wired: { direct: true, collect: false },
      collectOn: false,
      providers,
      accountReady: true,
    }),
    { takingGifts: true, reason: null },
  );
});

test('givingReadiness: a route account that is not ready comes last', () => {
  const base = {
    verified: true,
    route: 'collect',
    wired: { direct: true, collect: true },
    collectOn: true,
    providers: { direct: 'mock', collect: 'mock' },
  };
  assert.deepEqual(givingReadiness({ ...base, accountReady: false }), {
    takingGifts: false,
    reason: 'account_not_ready',
  });
  assert.deepEqual(givingReadiness({ ...base, accountReady: true }), {
    takingGifts: true,
    reason: null,
  });
  // Every earlier reason still wins over it.
  const early = { ...base, accountReady: false };
  assert.equal(
    givingReadiness({ ...early, verified: false }).reason,
    'not_verified',
  );
  assert.equal(
    givingReadiness({ ...early, collectOn: false }).reason,
    'collect_off',
  );
  assert.equal(
    givingReadiness({ ...early, wired: { direct: true, collect: false } })
      .reason,
    'route_unavailable',
  );
});

test('givingRefusalCode maps each reason to the error a refused gift answers', () => {
  assert.equal(givingRefusalCode('not_verified'), 'GIVING_NOT_TAKING_GIFTS');
  assert.equal(givingRefusalCode('collect_off'), 'GIVING_NOT_TAKING_GIFTS');
  assert.equal(
    givingRefusalCode('account_not_ready'),
    'GIVING_NOT_TAKING_GIFTS',
  );
  assert.equal(
    givingRefusalCode('route_unavailable'),
    'GIVING_COLLECTION_NOT_CHOSEN',
  );
  assert.equal(givingRefusalCode(null), null);
});
