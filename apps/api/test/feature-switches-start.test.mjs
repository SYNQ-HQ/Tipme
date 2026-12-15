import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './helpers.mjs';

// Feature switches (owner, 14 Nov 2026): a copy starts while the database is away, as before; it
// logs that its switches were not written, naming no value, and they read the old variable or default.
test('with the database away a copy still starts, and logs that its switches were not written', async (t) => {
  const { origin, logs } = await startApp(t, { PRO_BILLING_ENABLED: 'true' });
  assert.equal((await fetch(`${origin}/health/live`)).status, 200);
  const failed = logs.filter((l) => l.event === 'feature_switch.seed_failed');
  assert.equal(failed.length, 1);
  assert.ok(!JSON.stringify(failed).includes('PRO_BILLING'));
});

// Live payments hold (spec 2026-12-14): the switch can't be read and nothing was read before, so it
// takes its code default, closed. Checkout answers with the closed state, never a pay link.
test('with the database away and nothing read before, live payments read closed: checkout refuses as closed', async (t) => {
  const { origin } = await startApp(t, {});
  const response = await fetch(`${origin}/v1/tip-quotes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      handle: 'ada',
      amountMinor: '200000',
      currency: 'NGN',
    }),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'TIPPING_NOT_OPEN');
});
