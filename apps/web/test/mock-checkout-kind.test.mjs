import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockCheckoutKind } from '../src/lib/mock-checkout-kind.ts';

// The pretend checkout page: what it is paying for. A You collect gift's reference
// (`platform:mock_collect_…`) looks like a collect tip's, so a gift is told by the summary's
// methods, which only a gift has.

test('a direct gift, a Pro month and a tip are told by their references', () => {
  assert.equal(mockCheckoutKind('mock_gift_1', null), 'gift');
  assert.equal(mockCheckoutKind('mock_pro_1', null), 'pro');
  assert.equal(mockCheckoutKind('mock_tip_1', null), 'tip');
});

test('a You collect gift is a gift, a You collect tip stays a tip', () => {
  const ref = 'platform:mock_collect_1';
  assert.equal(
    mockCheckoutKind(ref, { methods: ['bank_transfer', 'card'] }),
    'gift',
  );
  assert.equal(mockCheckoutKind(ref, {}), 'tip');
  assert.equal(mockCheckoutKind(ref, null), 'tip');
});
