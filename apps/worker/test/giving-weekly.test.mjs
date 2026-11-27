import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleGivingWeekly } from '../dist/handlers/giving-weekly.js';

// TipMe Giving, Task 15: the weekly summary rides the existing Monday 07:00 Lagos weekly-reports
// job (no new schedule), and is skipped while the `giving` switch is off. Which organisations get
// one, and once per week, is tested on the database (giving-weekly.test.mjs there).
const sealing = { key: Buffer.alloc(32) };
const NOW = new Date('2026-11-23T06:00:00Z');

test('switched off: nothing is sent', async () => {
  let called = 0;
  const outcome = await handleGivingWeekly({
    db: {},
    sealing,
    now: () => NOW,
    givingOn: false,
    send: async () => {
      called += 1;
      return { queued: 5 };
    },
  });
  assert.equal(outcome, 'skipped');
  assert.equal(called, 0);
});

test('switched on: sends with the job time and logs the count', async () => {
  const calls = [];
  const logs = [];
  const outcome = await handleGivingWeekly({
    db: { tag: 'db' },
    sealing,
    now: () => NOW,
    givingOn: true,
    send: async (db, seal, now) => {
      calls.push([db.tag, seal, now]);
      return { queued: 2 };
    },
    log: (entry) => logs.push(entry),
  });
  assert.equal(outcome, 'summarised');
  assert.deepEqual(calls, [['db', sealing, NOW]]);
  assert.deepEqual(logs, [{ event: 'giving.weekly_sent', queued: 2 }]);
});

test('the weekly-reports job calls it after the personal reports, with the switch read each run', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const weekly = source.slice(
    source.indexOf('if (job.name === WEEKLY_REPORTS_JOB)'),
  );
  const block = weekly.slice(0, weekly.indexOf("return 'reported';"));
  assert.match(block, /runWeeklyReports\(/);
  assert.match(block, /handleGivingWeekly\(\{/);
  assert.match(block, /givingOn: await featureOn\(database\.db, 'giving'\)/);
  assert.ok(
    block.indexOf('runWeeklyReports(') < block.indexOf('handleGivingWeekly('),
  );
  // No new schedule: still one weekly job.
  assert.equal(source.match(/id: WEEKLY_REPORTS_JOB/g)?.length, 1);
  assert.doesNotMatch(source, /GIVING_WEEKLY_JOB/);
});
