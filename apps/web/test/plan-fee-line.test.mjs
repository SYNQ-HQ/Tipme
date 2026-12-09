import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planFeeLine } from '../src/lib/plan-fee-line.ts';

// UI-01: the browser's read of the live fees used to fall back to the coded 5%/3% silently, so a
// fee staff changed could be shown wrong. The line now states only what was read.

test('while the fees are being read there is no sentence to show', () => {
  assert.equal(planFeeLine({ state: 'reading' }, false), null);
  assert.equal(planFeeLine({ state: 'reading' }, true), null);
});

test('a failed read names no percentage', () => {
  for (const onPro of [false, true]) {
    const line = planFeeLine({ state: 'failed' }, onPro);
    assert.ok(line);
    assert.doesNotMatch(line, /\d/);
  }
});

test('the read fees are stated as they are, not the coded defaults', () => {
  const read = { state: 'read', fees: { freePercent: 6.5, proPercent: 2 } };
  assert.equal(
    planFeeLine(read, false),
    'TipMe keeps 6.5% of each tip on Free, payment processing included. On Pro it keeps 2%.',
  );
  assert.equal(
    planFeeLine(read, true),
    'TipMe keeps 2% of each tip while you’re on Pro, instead of 6.5% on Free. Payment processing is included.',
  );
});
