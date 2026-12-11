import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GIVING_FEE_BPS_MAX,
  GIVING_FEE_BPS_MIN,
  givingFeeBpsProblem,
} from '../dist/index.js';

test('a Giving fee is allowed from 150 to 1000 bps', () => {
  assert.equal(GIVING_FEE_BPS_MIN, 150n);
  assert.equal(GIVING_FEE_BPS_MAX, 1000n);
  for (const bps of [150n, 300n, 1000n])
    assert.equal(givingFeeBpsProblem(bps), null, String(bps));
});

test('a Giving fee outside 150 to 1000 bps gets a reason', () => {
  for (const bps of [149n, 1001n, -1n, 0n])
    assert.equal(typeof givingFeeBpsProblem(bps), 'string', String(bps));
});
