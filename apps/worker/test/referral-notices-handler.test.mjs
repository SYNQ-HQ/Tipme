import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleReferralNotices } from '../dist/handlers/referral-notices.js';

// Referral notifications, Task 7: BRM welcomes and the daily summary ride the existing daily job,
// and run only while the `referrals` switch is on. What they send is tested on the database.
const sealing = { key: Buffer.alloc(32) };
const NOW = new Date('2026-12-10T03:00:00Z');

test('off: neither welcomes nor summaries run', async () => {
  let called = 0;
  const outcome = await handleReferralNotices({
    db: {},
    sealing,
    now: () => NOW,
    referralsOn: false,
    welcome: async () => {
      called += 1;
      return { welcomed: 1 };
    },
    summarise: async () => {
      called += 1;
      return { referrers: 1, queued: 1, failed: 0 };
    },
  });
  assert.equal(outcome, 'skipped');
  assert.equal(called, 0);
});

test("on: welcomes first, then summaries, with the run's now", async () => {
  const calls = [];
  const outcome = await handleReferralNotices({
    db: { tag: 'db' },
    sealing,
    now: () => NOW,
    referralsOn: true,
    welcome: async (db, seal, input) => {
      calls.push(['welcome', db.tag, seal, input.now]);
      return { welcomed: 2 };
    },
    summarise: async (db, seal, input) => {
      calls.push(['summarise', db.tag, seal, input.now]);
      return { referrers: 3, queued: 2, failed: 1 };
    },
  });
  assert.equal(outcome, 'notified');
  assert.deepEqual(calls, [
    ['welcome', 'db', sealing, NOW],
    ['summarise', 'db', sealing, NOW],
  ]);
});

test('the log carries counts only', async () => {
  const logs = [];
  await handleReferralNotices({
    db: {},
    sealing,
    now: () => NOW,
    referralsOn: true,
    welcome: async () => ({ welcomed: 2 }),
    summarise: async () => ({ referrers: 3, queued: 2, failed: 1 }),
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(logs, [
    {
      event: 'referral.notices',
      welcomed: 2,
      referrers: 3,
      queued: 2,
      failed: 1,
    },
  ]);
  for (const key of Object.keys(logs[0])) assert.doesNotMatch(key, /Id$/);
  assert.doesNotMatch(JSON.stringify(logs[0]), /@/);
});
