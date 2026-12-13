import assert from 'node:assert/strict';
import { test } from 'node:test';
import { oldPriceFromInput } from '../src/lib/ops-old-price.ts';

// The old price on the staff Prices screen (owner, 13 Dec 2026): optional, whole naira, above the
// new price and within the price limits. The server checks the same; this only says it first.

const ok = (oldMinor) => ({ ok: true, oldMinor });

test('empty is no old price', () => {
  assert.deepEqual(oldPriceFromInput('', 300_000n), ok(null));
  assert.deepEqual(oldPriceFromInput('   ', 300_000n), ok(null));
});

test('whole naira above the price, with or without ₦ and commas', () => {
  assert.deepEqual(oldPriceFromInput('5000', 300_000n), ok(500_000n));
  assert.deepEqual(oldPriceFromInput(' ₦5,000 ', 300_000n), ok(500_000n));
  assert.deepEqual(oldPriceFromInput('1,000,000', 300_000n), ok(100_000_000n));
});

test('not above the price, part naira, too big or not a number is refused in words', () => {
  for (const text of [
    '3000',
    '2000',
    '5000.50',
    '1000001',
    'abc',
    '0',
    '-5000',
  ])
    assert.equal(oldPriceFromInput(text, 300_000n).ok, false, text);
  assert.equal(
    oldPriceFromInput('3000', 300_000n).message,
    'The old price must be more than the new price.',
  );
  assert.equal(
    oldPriceFromInput('abc', 300_000n).message,
    'Check the old price: whole naira, up to ₦1,000,000, or leave it empty.',
  );
});
