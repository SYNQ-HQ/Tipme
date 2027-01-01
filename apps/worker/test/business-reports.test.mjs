import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleBusinessReports } from '../dist/handlers/business-reports.js';

// Business Pro's report emails, on the monthly job (ADR-0027). Who gets one is proved in
// packages/database/test/integration/business-report.test.mjs; here: the switches, and what it is asked.

const ON = ['business', 'business_pro', 'business_pro_extras'];
const now = new Date('2026-12-01T06:00:00Z');
const run = async (switches) => {
  const asked = [];
  const log = [];
  const skip = () => undefined;
  const result = await handleBusinessReports({
    db: 'db',
    sealing: 'sealing',
    month: '2026-11',
    now,
    on: async (key) => switches.includes(key),
    log: (entry) => log.push(entry),
    onFailure: skip,
    send: async (db, input) => {
      asked.push([db, input]);
      return { queued: 2 };
    },
  });
  return { result, asked, log, skip };
};

test('with its switches on, last month’s emails are queued', async () => {
  const { result, asked, log, skip } = await run(ON);
  assert.equal(result, 'sent');
  assert.deepEqual(asked, [
    [
      'db',
      { sealing: 'sealing', month: '2026-11', now, onBusinessFailure: skip },
    ],
  ]);
  assert.deepEqual(log, [{ event: 'business.reports_sent', queued: 2 }]);
});

test('with any of them off, nothing is', async () => {
  for (const off of ON) {
    const { result, asked } = await run(ON.filter((key) => key !== off));
    assert.equal(result, 'skipped', off);
    assert.deepEqual(asked, []);
  }
});
