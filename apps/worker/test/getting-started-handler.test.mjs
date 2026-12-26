import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleGettingStarted } from '../dist/handlers/getting-started.js';

// The four automatic emails (owner-approved, 26 Dec 2026). Who gets which is in
// packages/database/test/integration/getting-started-mail.test.mjs.
const NOW = new Date('2027-01-20T09:00:00Z');
const run = async (switches, result = { queued: 3, waiting: false }) => {
  const calls = [];
  const logs = [];
  const outcome = await handleGettingStarted({
    db: {},
    sealing: { key: Buffer.alloc(32) },
    now: () => NOW,
    switchOn: async (key) => switches[key] ?? false,
    log: (entry) => logs.push(entry),
    queue: async (_db, _sealing, input) => {
      calls.push(input);
      return result;
    },
  });
  return { outcome, calls, logs };
};

test('off, nothing is worked out and nobody is mailed', async () => {
  assert.deepEqual(await run({ analytics: true }), {
    outcome: 'skipped',
    calls: [],
    logs: [],
  });
});

test('on, one run, told whether visits are counted; the log has a count only', async () => {
  const { outcome, calls, logs } = await run({
    getting_started_emails: true,
    analytics: true,
  });
  assert.equal(outcome, 'getting_started_queued');
  assert.deepEqual(calls, [{ now: NOW, visitsCounted: true }]);
  assert.deepEqual(logs, [
    { event: 'getting_started.queued', queued: 3, waiting: false },
  ]);
  const uncounted = await run({ getting_started_emails: true });
  assert.equal(uncounted.calls[0].visitsCounted, false);
});

test('the job runs on the hour from 9 to 18 in Lagos, by name, and stops with the worker', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /GETTING_STARTED_JOB = 'getting_started\.send'/);
  assert.match(
    source,
    /id: GETTING_STARTED_JOB,\s+repeat: \{ pattern: '0 9-18 \* \* \*', tz: 'Africa\/Lagos' \}/,
  );
  assert.match(source, /job\.name === GETTING_STARTED_JOB/);
  assert.match(source, /gettingStartedSchedule\.stop\(\)/);
});
