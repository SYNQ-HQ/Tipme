import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingPlanView } from '../src/lib/giving/pro-plan.ts';

// TipMe Giving, Task 13: what the dashboard's Plan section shows, from the server's answer only.

const NOW = Date.parse('2026-11-27T10:00:00Z');
const base = {
  plan: 'free',
  priceMinor: null,
  period: null,
  next: null,
  openPurchase: null,
  lapsedAt: null,
  billingOn: true,
};
const verified = 'verified';

test('no price: not for sale, whatever else', () => {
  assert.equal(givingPlanView(base, verified, NOW).kind, 'not_for_sale');
  assert.equal(givingPlanView(base, 'pending', NOW).kind, 'not_for_sale');
});

test('a price on a verified organisation is for sale; an unverified one waits', () => {
  const priced = { ...base, priceMinor: '700000' };
  assert.deepEqual(givingPlanView(priced, verified, NOW), {
    kind: 'for_sale',
    priceMinor: '700000',
    lapsedAt: null,
  });
  assert.equal(givingPlanView(priced, 'pending', NOW).kind, 'not_verified');
  assert.equal(givingPlanView(priced, 'suspended', NOW).kind, 'not_verified');
  assert.equal(
    givingPlanView({ ...priced, billingOn: false }, verified, NOW).kind,
    'not_for_sale',
  );
});

test('on Pro, in grace, and a payment still being confirmed', () => {
  const period = {
    startsAt: '2026-11-01T10:00:00Z',
    endsAt: '2026-12-01T10:00:00Z',
    graceEndsAt: '2026-12-15T10:00:00Z',
    status: 'ACTIVE',
  };
  const pro = { ...base, plan: 'pro', priceMinor: '700000', period };
  const on = givingPlanView(pro, verified, NOW);
  assert.equal(on.kind, 'pro');
  assert.equal(on.endsAt, period.endsAt);
  assert.equal(on.renewable, true);
  const grace = givingPlanView(
    { ...pro, period: { ...period, status: 'GRACE' } },
    verified,
    Date.parse('2026-12-03T10:00:00Z'),
  );
  assert.equal(grace.kind, 'grace');
  assert.equal(grace.graceEndsAt, period.graceEndsAt);
  // The next month already paid: nothing more to buy.
  assert.equal(
    givingPlanView(
      {
        ...pro,
        next: { startsAt: period.endsAt, endsAt: '2027-01-01T10:00:00Z' },
      },
      verified,
      NOW,
    ).renewable,
    false,
  );
  const waiting = givingPlanView(
    {
      ...base,
      priceMinor: '700000',
      openPurchase: {
        purchaseId: 'p',
        status: 'UNKNOWN',
        amountMinor: '700000',
        currency: 'NGN',
        checkoutUrl: null,
        expiresAt: null,
        paidAt: null,
      },
    },
    verified,
    NOW,
  );
  assert.equal(waiting.kind, 'confirming');
});

test('fix 1 (M5): each refusal that is not our fault has its own plain words', async () => {
  const { planRefusal } = await import('../src/lib/giving/pro-plan.ts');
  const ours = 'Something went wrong on our side. Please try again.';
  for (const code of [
    'GIVING_PRO_NOT_FOR_SALE',
    'GIVING_NOT_VERIFIED',
    'GIVING_ORGANISATION_NOT_FOUND',
    'PRO_PURCHASE_OPEN',
    'PRO_PAYMENT_IN_REVIEW',
    'PRO_PRICE_CHANGED',
    'PRO_CHECKOUT_UNAVAILABLE',
    'PRO_ALREADY_RENEWED',
    'NETWORK',
  ]) {
    const words = planRefusal(code);
    assert.ok(words.length > 0, code);
    assert.notEqual(words, ours, code);
    assert.doesNotMatch(words, /our side/, code);
  }
  assert.equal(planRefusal('INTERNAL_ERROR'), ours);
  assert.notEqual(
    planRefusal('GIVING_PRO_NOT_FOR_SALE'),
    planRefusal('GIVING_NOT_VERIFIED'),
  );
});

// ---- Task 14: what stays when Giving Pro ends ----

const keepState = (n, admins = 2) => ({
  limit: 6,
  categories: Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    name: `Category ${i}`,
    icon: 'gift',
    position: i,
    giftsLast90Days: n - i,
  })),
  admins: Array.from({ length: admins }, (_, i) => ({
    adminId: `a${i}`,
    name: `Admin ${i}`,
    joinedAt: '2026-01-01T00:00:00Z',
  })),
  chosen: false,
  keep: {
    categoryIds: Array.from({ length: Math.min(n, 6) }, (_, i) => `c${i}`),
    adminId: admins > 0 ? 'a0' : null,
  },
  paused: { categories: 0, admins: 0 },
});

test('the keep chooser asks only what a choice can change', async () => {
  const { keepChoices } = await import('../src/lib/giving/pro-plan.ts');
  assert.deepEqual(keepChoices(keepState(8, 2)), {
    categories: true,
    admins: true,
  });
  // 6 or fewer categories all stay; one HQ admin or none stays as is.
  assert.deepEqual(keepChoices(keepState(6, 1)), {
    categories: false,
    admins: false,
  });
  assert.deepEqual(keepChoices(keepState(7, 0)), {
    categories: true,
    admins: false,
  });
});

test('picking categories to keep stops at the limit, and a tap again unpicks', async () => {
  const { toggleKept } = await import('../src/lib/giving/pro-plan.ts');
  const six = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
  assert.deepEqual(toggleKept(six, 'c6', 6), six);
  assert.deepEqual(toggleKept(six, 'c2', 6), ['c0', 'c1', 'c3', 'c4', 'c5']);
  assert.deepEqual(toggleKept(['c0'], 'c7', 6), ['c0', 'c7']);
});

test('fix 1 (M3): saving sends categories only when the owner picked them', async () => {
  const { keepRequest } = await import('../src/lib/giving/pro-plan.ts');
  const eight = { ...keepState(8, 2), categoriesChosen: false };
  const picked = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
  // Only the admin changed: the categories stay with the default at the lapse.
  assert.deepEqual(keepRequest(eight, picked, 'a1', false), {
    categoryIds: [],
    adminId: 'a1',
  });
  assert.deepEqual(keepRequest(eight, picked, 'a1', true), {
    categoryIds: picked,
    adminId: 'a1',
  });
  // A choice already saved is kept as it is shown.
  assert.deepEqual(
    keepRequest({ ...eight, categoriesChosen: true }, picked, 'a0', false),
    { categoryIds: picked, adminId: 'a0' },
  );
  // 6 or fewer categories: nothing to choose, so never a category choice.
  assert.deepEqual(
    keepRequest(
      { ...keepState(5, 2), categoriesChosen: false },
      ['c0'],
      'a1',
      true,
    ),
    { categoryIds: [], adminId: 'a1' },
  );
});
