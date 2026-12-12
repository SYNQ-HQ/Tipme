import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bpsAsPercent,
  feeInForceWords,
  waitWords,
} from '../src/lib/giving/settlement-ops.ts';

// Giving slice 3a, Task 4: how the staff pages word fees and waits, from the server's answer only.

test('basis points read as a percentage, whole or with decimals', () => {
  assert.equal(bpsAsPercent(250n), '2.5%');
  assert.equal(bpsAsPercent(300n), '3%');
  assert.equal(bpsAsPercent('1000'), '10%');
  assert.equal(bpsAsPercent(150), '1.5%');
});

test('an organisation with no own fee reads Plan rate', () => {
  assert.equal(feeInForceWords({ customBps: null }), 'Plan rate');
  assert.equal(feeInForceWords({ customBps: '400' }), '4% (its own fee)');
});

test('the wait reads in hours, or as no wait', () => {
  assert.equal(waitWords(0), 'No wait');
  assert.equal(waitWords(1), '1 hour');
  assert.equal(waitWords(24), '24 hours');
});
