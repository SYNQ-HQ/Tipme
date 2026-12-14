import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PRO_PRICE_MAX_MINOR,
  PRO_PRICE_MIN_MINOR,
  oldPriceProblem,
  opsProPriceChangeSchema,
  opsProPriceWithOldChangeSchema,
} from '../dist/index.js';

const parse = (amountMinor) =>
  opsProPriceChangeSchema.safeParse({
    amountMinor,
    reason: 'Launch price agreed with the owner today',
  });

test('a Pro price is whole naira between ₦100 and ₦1,000,000, sent as a kobo string', () => {
  assert.equal(PRO_PRICE_MIN_MINOR, 10_000n);
  assert.equal(PRO_PRICE_MAX_MINOR, 100_000_000n);
  assert.equal(parse('300000').success, true);
  assert.equal(parse('10000').success, true);
  assert.equal(parse('100000000').success, true);
  for (const bad of [
    '9999',
    '100000100',
    '250050',
    '-250000',
    '2500.00',
    250000,
    '',
  ])
    assert.equal(parse(bad).success, false, String(bad));
  assert.equal(
    opsProPriceChangeSchema.safeParse({
      amountMinor: '300000',
      reason: 'short',
    }).success,
    false,
  );
});

// The old price (owner, 13 Dec 2026): optional, shown struck through next to the price; empty, or
// an allowed price above the new one. Giving Pro's price takes none.
const withOld = (amountMinor, oldAmountMinor) =>
  opsProPriceWithOldChangeSchema.safeParse({
    amountMinor,
    ...(oldAmountMinor === undefined ? {} : { oldAmountMinor }),
    reason: 'Price drop agreed with the owner today',
  });

test('an old price is empty, or an allowed price above the price', () => {
  assert.equal(withOld('300000').success, true);
  assert.equal(withOld('300000', null).success, true);
  assert.equal(withOld('300000', '500000').success, true);
  assert.deepEqual(withOld('300000', '500000').data.oldAmountMinor, '500000');
  for (const bad of ['300000', '200000', '250050', '', 500000, '-500000'])
    assert.equal(withOld('300000', bad).success, false, String(bad));
  assert.equal(withOld('9999', '500000').success, false);
  // Malformed input is refused, never thrown.
  assert.equal(withOld('abc', 'x1').success, false);
  assert.equal(withOld('300000', '2.5').success, false);
  assert.equal(withOld(3, {}).success, false);
  assert.equal(
    opsProPriceChangeSchema.safeParse({
      amountMinor: '300000',
      oldAmountMinor: '500000',
      reason: 'Giving Pro takes no old price',
    }).success,
    false,
  );
});

test('oldPriceProblem: the shared rule, in kobo', () => {
  assert.equal(oldPriceProblem(300_000n, null), null);
  assert.equal(oldPriceProblem(300_000n, 500_000n), null);
  assert.equal(oldPriceProblem(300_000n, 300_000n), 'not_above');
  assert.equal(oldPriceProblem(300_000n, 100_000n), 'not_above');
  assert.equal(oldPriceProblem(300_000n, 500_050n), 'not_allowed');
  assert.equal(oldPriceProblem(300_000n, 200_000_000n), 'not_allowed');
});
