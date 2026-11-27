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
