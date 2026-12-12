import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handleGivingRetention } from '../dist/handlers/giving-retention.js';

// TipMe Giving, Task 17: deleting expired receipt emails rides the existing 01:00 Lagos analytics
// job (no new schedule) and runs whether or not the `giving` switch is on: personal data past its
// time must go even while Giving is off.
const NOW = new Date('2026-11-27T00:00:00Z');

test('runs with the job time and logs the counts: emails, failed gifts’ receipt links (Task 18) and old gift event payloads (final review A, M6)', async () => {
  const calls = [];
  const logs = [];
  const outcome = await handleGivingRetention({
    db: { tag: 'db' },
    now: () => NOW,
    purge: async (db, now) => {
      calls.push(['emails', db.tag, now]);
      return { deleted: 3 };
    },
    purgeLinks: async (db, now) => {
      calls.push(['links', db.tag, now]);
      return { cleared: 2 };
    },
    purgeEventPayloads: async (db, now) => {
      calls.push(['event payloads', db.tag, now]);
      return { cleared: 4 };
    },
    log: (entry) => logs.push(entry),
  });
  assert.equal(outcome, 'purged');
  assert.deepEqual(calls, [
    ['emails', 'db', NOW],
    ['links', 'db', NOW],
    ['event payloads', 'db', NOW],
  ]);
  assert.deepEqual(logs, [
    {
      event: 'giving.retention',
      deleted: 3,
      linksCleared: 2,
      eventPayloadsCleared: 4,
    },
  ]);
});

test('takes no switch: it is not skipped while giving is off', () => {
  assert.doesNotMatch(
    readFileSync(
      new URL('../src/handlers/giving-retention.ts', import.meta.url),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, ''),
    /givingOn|featureOn/,
  );
});

test('the daily analytics job calls it, with no switch read and no new schedule', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const daily = source.slice(
    source.indexOf('if (job.name === ANALYTICS_DAILY_JOB)'),
  );
  const block = daily.slice(0, daily.indexOf("return 'rolled_up';"));
  assert.match(block, /handleGivingRetention\(\{/);
  // The `referrals` switch is read later in the block, after the device marks are purged; the
  // Giving step comes before that and reads none.
  assert.doesNotMatch(
    block.slice(0, block.indexOf('purgeExpiredDeviceMarks(')),
    /featureOn/,
  );
  assert.equal(source.match(/id: ANALYTICS_DAILY_JOB/g)?.length, 1);
  assert.doesNotMatch(source, /GIVING_RETENTION_JOB/);
});
