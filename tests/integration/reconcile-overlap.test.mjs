import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Writable } from 'node:stream';
import { loadWorkerConfig } from '../../apps/worker/dist/config.js';
import { startJobWorker } from '../../apps/worker/dist/job-worker.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  AUTH_CODE_SECRET,
  MAIL_SEAL_KEY,
  REDIS_URL,
  uniquePrefix,
} from './helpers.mjs';

// The payment safety check fires on a timer, whether or not the last one is done.
let database;
let worker;
const logs = [];
const said = (event) => logs.filter((line) => line.event === event);
const until = async (what, done) => {
  const deadline = Date.now() + 15_000;
  while (!done() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(done(), what);
};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  worker = await startJobWorker(
    loadWorkerConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      DATABASE_URL: database.url,
      REDIS_URL,
      QUEUE_PREFIX: uniquePrefix(),
      AUTH_CODE_SECRET,
      MAIL_SEAL_KEY,
      RECONCILE_INTERVAL_MS: '200',
    }),
    {
      logDestination: new Writable({
        write(chunk, _encoding, done) {
          for (const line of chunk.toString().trim().split('\n'))
            logs.push(JSON.parse(line));
          done();
        },
      }),
    },
  );
  await until('a first run', () => said('reconcile.completed').length > 0);
});
after(async () => {
  await worker.close();
  await database.close();
});

test('while one check is slow the next ones step aside, and it carries on after', async () => {
  const client = await database.pool.connect();
  let finished;
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE payment_attempts IN ACCESS EXCLUSIVE MODE');
    // One run is now waiting on the table. The others are skipped, not stacked behind it.
    const skipped = said('reconcile.skipped_running').length;
    await until(
      'five skipped runs',
      () => said('reconcile.skipped_running').length >= skipped + 5,
    );
    finished = said('reconcile.completed').length;
    const { rows } = await database.pool.query(
      `SELECT count(*)::int AS n FROM pg_locks l
         JOIN pg_class c ON c.oid = l.relation
        WHERE c.relname = 'payment_attempts' AND NOT l.granted`,
    );
    assert.equal(rows[0].n, 1, 'one check waits, not several');
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  await until(
    'the check goes on',
    () => said('reconcile.completed').length > finished + 1,
  );
});

test('a step that fails is logged and fails the run, and the later steps still run', async () => {
  // Its own step fails on this table; payments, gifts and expired tips, after it, do not need it.
  await database.pool.query(
    'ALTER TABLE payment_accounts RENAME TO payment_accounts_away',
  );
  try {
    // By name: the rename can land in the middle of a run, whose last steps read the table too.
    const failed = () =>
      said('reconcile.step_failed').find(
        (line) => line.step === 'unknown_accounts',
      );
    await until('a failed step', () => failed() !== undefined);
    assert.equal(failed().sql_state, '42P01');
    await until('the run says which', () =>
      said('reconcile.completed').some(
        (line) =>
          line.failed_steps.includes('unknown_accounts') &&
          line.checked === 0 &&
          line.gifts_checked === 0 &&
          line.expired === 0,
      ),
    );
    await until('the job counts as failed', () =>
      said('job.failed').some(
        (line) => line.reason === 'reconcile_steps_failed',
      ),
    );
  } finally {
    await database.pool.query(
      'ALTER TABLE payment_accounts_away RENAME TO payment_accounts',
    );
  }
});
