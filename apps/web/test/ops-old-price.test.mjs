import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changedWords,
  oldPriceFromInput,
  priceRowNotes,
} from '../src/lib/ops-old-price.ts';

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

// History and the outcome line, clear when only the old price changed (review M6).
const row = (amountMinor, oldAmountMinor = null) => ({
  amountMinor,
  oldAmountMinor,
});

test('priceRowNotes: "was" only when the price moved; the old price shown, or removed', () => {
  assert.deepEqual(priceRowNotes(row('300000'), null), {
    was: null,
    old: null,
  });
  assert.deepEqual(priceRowNotes(row('300000'), row('500000')), {
    was: 500_000n,
    old: null,
  });
  // The old price alone changed: no "was ₦3,000" repeating the same price.
  assert.deepEqual(priceRowNotes(row('300000', '500000'), row('300000')), {
    was: null,
    old: { kind: 'shows', minor: 500_000n },
  });
  assert.deepEqual(priceRowNotes(row('300000'), row('300000', '500000')), {
    was: null,
    old: { kind: 'removed' },
  });
  assert.deepEqual(
    priceRowNotes(row('300000', '500000'), row('400000', '500000')),
    { was: 400_000n, old: { kind: 'shows', minor: 500_000n } },
  );
});

test('changedWords: a new price, or the same price with the old price shown or removed', () => {
  assert.equal(
    changedWords('Personal Pro', 300_000n, null, 500_000n),
    'The Personal Pro price is now ₦3,000 a month for new months.',
  );
  assert.equal(
    changedWords('Personal Pro', 300_000n, 500_000n, 500_000n),
    'The Personal Pro price is now ₦3,000 a month for new months, with ₦5,000 shown struck through.',
  );
  assert.equal(
    changedWords('Business Pro', 500_000n, 700_000n, 500_000n),
    'The Business Pro price stays ₦5,000 a month; it now shows ₦7,000 struck through.',
  );
  assert.equal(
    changedWords('Business Pro', 500_000n, null, 500_000n),
    'The Business Pro price stays ₦5,000 a month; it no longer shows an old price.',
  );
});
