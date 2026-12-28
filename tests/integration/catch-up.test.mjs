import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { after, before, beforeEach, test } from 'node:test';
import { loadWorkerConfig } from '../../apps/worker/dist/config.js';
import { startJobWorker } from '../../apps/worker/dist/job-worker.js';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  markAttemptInitiated,
  recordProviderEvent,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  AUTH_CODE_SECRET,
  MAIL_SEAL_KEY,
  REDIS_URL,
  uniquePrefix,
} from './helpers.mjs';

// No worker ran on Sunday 1 November at 07:00 (October's recaps) or on Monday 2 November at 07:00
// (last week's reports). Workers start on Monday at 09:00, Lagos.
const NOW = new Date('2026-11-02T09:00:00+01:00');
const LAST_WEEK = new Date('2026-10-28T10:00:00+01:00');
const [ADA, TOBI] = DEMO_PROFILES;

let database;
let workers = [];
let logs = [];
const said = (event) => logs.filter((line) => line.event === event);
const until = async (what, done) => {
  const deadline = Date.now() + 15_000;
  while (!done() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(done(), what);
};

const start = (prefix, now = NOW) =>
  startJobWorker(
    loadWorkerConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      DATABASE_URL: database.url,
      REDIS_URL,
      QUEUE_PREFIX: prefix,
      AUTH_CODE_SECRET,
      MAIL_SEAL_KEY,
    }),
    {
      catchUp: { now: () => now, afterMs: 0 },
      logDestination: new Writable({
        write(chunk, _encoding, done) {
          for (const line of chunk.toString().trim().split('\n'))
            logs.push(JSON.parse(line));
          done();
        },
      }),
    },
  );
const stopAll = async () => {
  await Promise.all(workers.map((worker) => worker.close()));
  workers = [];
};

async function paid(handle) {
  const { db } = database;
  const before = new Date(LAST_WEEK.getTime() - 60_000);
  const quote = await createQuote(db, {
    handle,
    tipMinor: 200000n,
    currency: 'NGN',
    now: before,
  });
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
    now: before,
  });
  const providerReference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference,
    amountMinor: 200000n,
    currency: 'NGN',
    providerFeeMinor: quote.breakdown.providerFeeMinor,
    signatureVerified: true,
    payload: {},
    now: LAST_WEEK,
  });
}

/** What each person has been sent, by page. */
const sent = async () => {
  const { rows } = await database.pool.query(`
    SELECT p.handle_lower AS page,
           (SELECT count(*)::int FROM weekly_reports r WHERE r.profile_id = p.id) AS reports,
           (SELECT count(*)::int FROM monthly_recaps r WHERE r.profile_id = p.id) AS recaps,
           (SELECT count(*)::int FROM notifications n
             WHERE n.user_id = p.user_id AND n.kind = 'weekly_report') AS notices,
           (SELECT count(*)::int FROM mail_messages m
             WHERE m.user_id = p.user_id AND m.type = 'weekly_report') AS report_mails,
           (SELECT count(*)::int FROM mail_messages m
             WHERE m.user_id = p.user_id AND m.type = 'monthly_recap') AS recap_mails
      FROM profiles p WHERE p.handle_lower IN ('ada', 'tobi') ORDER BY 1`);
  return rows;
};
const once = (page) => ({
  page,
  reports: 1,
  recaps: 1,
  notices: 1,
  report_mails: 1,
  recap_mails: 1,
});

before(async () => {
  database = await openTestDatabase();
});
beforeEach(async () => {
  logs = [];
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    "UPDATE profiles SET plan = 'pro' WHERE id = ANY($1)",
    [[ADA.id, TOBI.id]],
  );
  await database.pool.query(
    `UPDATE users SET email = id || '@example.test', email_verified_at = now()
      WHERE id = ANY($1)`,
    [[ADA.userId, TOBI.userId]],
  );
  await paid('ada');
  await paid('tobi');
});
after(async () => {
  await stopAll();
  await database.close();
});

test('two workers starting together send the missed reports and recaps, once', async () => {
  const prefix = uniquePrefix();
  workers = await Promise.all([start(prefix), start(prefix)]);
  await until(
    'the three missed runs',
    () =>
      said('reports.weekly.completed').length > 0 &&
      said('recaps.monthly.completed').length > 0 &&
      said('analytics.daily.completed').length > 0,
  );
  assert.deepEqual(await sent(), [once('ada'), once('tobi')]);

  // A later start, and one while the first two still run, find it all done.
  workers.push(await start(prefix));
  await stopAll();
  workers.push(await start(prefix, new Date(NOW.getTime() + 24 * 3_600_000)));
  await until(
    'the next night’s run only',
    () => said('analytics.daily.completed').length === 2,
  );
  assert.equal(said('reports.weekly.completed').length, 1);
  assert.equal(said('recaps.monthly.completed').length, 1);
  assert.deepEqual(await sent(), [once('ada'), once('tobi')]);
  await stopAll();
});

test('even with every mark lost, running it all again sends nothing twice', async () => {
  // A prefix of its own is a Redis that remembers nothing: both workers run every job.
  workers = await Promise.all([start(uniquePrefix()), start(uniquePrefix())]);
  await until(
    'both workers ran both',
    () =>
      said('reports.weekly.completed').length === 2 &&
      said('recaps.monthly.completed').length === 2,
  );
  assert.deepEqual(await sent(), [once('ada'), once('tobi')]);
  await stopAll();
});

test('a page that fails is logged and skipped, and gets its own at the next start', async () => {
  await database.pool.query(`
    CREATE FUNCTION test_refuse_ada() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.profile_id = '${ADA.id}' THEN RAISE EXCEPTION 'bad data'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER test_refuse_ada BEFORE INSERT ON weekly_reports
      FOR EACH ROW EXECUTE FUNCTION test_refuse_ada();
    CREATE TRIGGER test_refuse_ada BEFORE INSERT ON monthly_recaps
      FOR EACH ROW EXECUTE FUNCTION test_refuse_ada();`);
  const prefix = uniquePrefix();
  const bothRan = (times) =>
    until(
      `both ran, ${times}`,
      () =>
        said('reports.weekly.completed').length === times &&
        said('recaps.monthly.completed').length === times,
    );
  try {
    workers = [await start(prefix)];
    await bothRan(1);
  } finally {
    await stopAll();
    await database.pool.query('DROP FUNCTION test_refuse_ada() CASCADE');
  }
  const [ada, tobi] = await sent();
  assert.deepEqual(tobi, once('tobi'));
  assert.equal(ada.reports + ada.recaps + ada.notices + ada.report_mails, 0);
  assert.deepEqual(
    said('job.page_skipped')
      .map((line) => line.job_name)
      .sort(),
    ['moments.monthly', 'reports.weekly'],
  );
  // Whose page it was stays out of the log.
  assert.ok(!JSON.stringify(said('job.page_skipped')).includes(ADA.id));

  workers = [await start(prefix)];
  await bothRan(2);
  assert.deepEqual(await sent(), [once('ada'), once('tobi')]);
  await stopAll();
});
