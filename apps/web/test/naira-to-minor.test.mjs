import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nairaToMinor } from '../src/lib/naira-to-minor.ts';

test('zero stays "0", not "000"', () => {
  assert.equal(nairaToMinor('0'), '0');
});

test('whole naira become kobo, ignoring ₦, commas and spaces', () => {
  assert.equal(nairaToMinor('5'), '500');
  assert.equal(nairaToMinor('1,000'), '100000');
  assert.equal(nairaToMinor('₦ 2,000'), '200000');
});

test('leading zeros, decimals and empty text are not whole amounts', () => {
  assert.equal(nairaToMinor('01'), null);
  assert.equal(nairaToMinor('1.5'), null);
  assert.equal(nairaToMinor(''), null);
});

test('10 digits are accepted, 11 are not', () => {
  assert.equal(nairaToMinor('9999999999'), '999999999900');
  assert.equal(nairaToMinor('10000000000'), null);
});
