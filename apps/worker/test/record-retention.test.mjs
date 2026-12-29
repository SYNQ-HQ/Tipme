import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleRecordRetention } from '../dist/handlers/record-retention.js';

// Deleting old data (owner, 27 Dec 2026): each half waits for its own switch, both off everywhere
// until a lawyer has answered.
const NOW = new Date('2034-01-01T00:00:00Z');

function run(on) {
  const calls = [];
  const logs = [];
  return handleRecordRetention({
    db: { tag: 'db' },
    now: () => NOW,
    switchOn: async (key) => on.includes(key),
    log: (entry) => logs.push(entry),
    deleteNotes: async (db) => {
      calls.push(['notes', db.tag]);
      return { notes: 3 };
    },
    deleteBankChecks: async (db, now) => {
      calls.push(['banks', db.tag, now]);
      return { accounts: 2 };
    },
    clearPayments: async (db, now) => {
      calls.push(['payments', db.tag, now]);
      return { tips: 4 };
    },
  }).then((outcome) => ({ outcome, calls, logs }));
}

test('with both switches off nothing is deleted', async () => {
  assert.deepEqual(await run([]), { outcome: 'skipped', calls: [], logs: [] });
});

test('each switch runs only its own half, and the log has counts only', async () => {
  const notes = await run(['delete_closed_notes']);
  assert.deepEqual(notes.calls, [['notes', 'db']]);
  assert.deepEqual(notes.logs, [{ event: 'retention.closed_notes', notes: 3 }]);
  const records = await run(['delete_expired_records']);
  assert.deepEqual(records.calls, [
    ['banks', 'db', NOW],
    ['payments', 'db', NOW],
  ]);
  assert.deepEqual(records.logs, [
    { event: 'retention.expired_records', accounts: 2, tips: 4 },
  ]);
  assert.equal(records.outcome, 'deleted');
});

test('it runs on the daily 01:00 Lagos job, with the switches read there', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const daily = source.slice(
    source.indexOf('if (job.name === ANALYTICS_DAILY_JOB)'),
  );
  const block = daily.slice(0, daily.indexOf("return 'rolled_up';"));
  assert.match(block, /handleRecordRetention\(\{/);
});
