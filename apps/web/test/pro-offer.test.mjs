import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offersProPurchase } from '../src/lib/pro-offer.ts';

const price = { amountMinor: '500000', currency: 'NGN' };

test('a Free page is offered Pro when billing is on and a price is set', () => {
  assert.equal(
    offersProPurchase({ billingOn: true, price, next: null, source: null }),
    true,
  );
  assert.equal(
    offersProPurchase({ billingOn: false, price, next: null, source: null }),
    false,
  );
  assert.equal(
    offersProPurchase({
      billingOn: true,
      price: null,
      next: null,
      source: null,
    }),
    false,
  );
  assert.equal(offersProPurchase(null), false);
});

test('a paid month can pay the next one ahead, once', () => {
  assert.equal(
    offersProPurchase({ billingOn: true, price, next: null, source: 'paid' }),
    true,
  );
  assert.equal(
    offersProPurchase({
      billingOn: true,
      price,
      next: { endsAt: '2027-01-01' },
      source: 'paid',
    }),
    false,
  );
});

// UI-13: Pro the team turned on was still offered "Get Pro · ₦5,000 a month"; a paid month would
// only run beside the grant.
test('Pro turned on by the team is not offered for sale', () => {
  assert.equal(
    offersProPurchase({ billingOn: true, price, next: null, source: 'staff' }),
    false,
  );
});
