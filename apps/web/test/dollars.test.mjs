import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aDollars,
  centsToDollars,
  dollarsToCents,
  formatDollars,
  quotedInDollars,
} from '../src/lib/dollars.ts';
import { amountOptions, dollarOptions } from '../src/lib/tip-amounts.ts';

// Tips from abroad (ADR-0018): dollars from cents, in whole numbers only.

test('an amount in dollars: cents only when there are some, never rounded', () => {
  for (const [cents, said] of [
    ['1000', '$10'],
    ['1116', '$11.16'],
    ['123450', '$1,234.50'],
    ['5', '$0.05'],
    ['0', '$0'],
    [950, '$9.50'],
    [BigInt(-950), '−$9.50'],
    ['123456789012345678901', '$1,234,567,890,123,456,789.01'],
  ])
    assert.equal(formatDollars(cents), said);
});

test('“a $1.16 fee”, “an $8.06 fee”', () => {
  for (const cents of ['116', '43', '700', '11000', '1000'])
    assert.equal(aDollars(cents), 'a', cents);
  for (const cents of ['806', '1105', '1800', '8000', '1100000'])
    assert.equal(aDollars(cents), 'an', cents);
});

test('typed dollars become cents by their digits', () => {
  for (const [typed, cents] of [
    ['15', '1500'],
    ['$15', '1500'],
    [' 1,234.5 ', '123450'],
    ['0.29', '29'],
    ['0.43', '43'],
    ['4.35', '435'],
  ])
    assert.equal(dollarsToCents(typed), cents, typed);
  for (const typed of ['', '-1', '1.005', '1e3', '1,50', '$', '10 dollars'])
    assert.equal(dollarsToCents(typed), null, typed);
  assert.equal(centsToDollars('43'), '0.43');
  assert.equal(centsToDollars('500'), '5');
});

const offer = { minMinor: '500', amountsMinor: ['500', '1000', '2500'] };

test('the page’s dollar amounts and smallest are the server’s; the middle one is chosen', () => {
  const options = dollarOptions(offer);
  assert.deepEqual(
    options.presets.map((p) => [p.label, p.minor]),
    [
      ['5', 500],
      ['10', 1000],
      ['25', 2500],
    ],
  );
  assert.equal(options.symbol, '$');
  assert.equal(options.defaultMinor, 1000);
  assert.equal(options.rangeText, '$5 or more');
  assert.equal(options.minimumRule, '$5 or more.');
  assert.equal(options.parse('4.99'), null);
  assert.equal(options.belowMinimum('4.99'), true);
  assert.equal(options.belowMinimum('five'), false);
  assert.equal(options.parse('5'), 500);
  assert.equal(options.parse('$1,234.50'), 123450);
  assert.equal(options.parse('5.555'), null);
});

test('one that has cents keeps them, and one amount alone is the one chosen', () => {
  const options = dollarOptions({ minMinor: '250', amountsMinor: ['250'] });
  assert.equal(options.presets[0].label, '2.50');
  assert.equal(options.rangeText, '$2.50 or more');
  assert.equal(options.defaultMinor, 250);
  assert.equal(amountOptions(undefined).symbol, '₦');
});

test('a quote is used only for exactly the dollars on the button', () => {
  const charge = {
    currency: 'USD',
    tipMinor: '1000',
    cardFeeMinor: '116',
    totalMinor: '1116',
  };
  assert.equal(quotedInDollars(charge, 1000), true);
  assert.equal(quotedInDollars(charge, 1001), false);
  assert.equal(quotedInDollars(undefined, 1000), false);
  // The card would be charged something other than the tip and its fee.
  assert.equal(quotedInDollars({ ...charge, totalMinor: '1117' }, 1000), false);
});
