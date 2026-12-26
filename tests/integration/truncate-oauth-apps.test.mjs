import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { truncateOAuthApps } from './helpers.mjs';

// The clean-up locks oauth_apps and every table that points at it, while a test stack's worker may be
// reading those tables in another order. Postgres then ends one of the two as a deadlock.

let database;
before(async () => {
  database = await openTestDatabase();
});
after(() => database?.close());

const lockWaits = async (pool) =>
  (
    await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
  ).rows[0].n;

test('truncateOAuthApps tries again when a reader deadlocks with it', async () => {
  const reader = await database.pool.connect();
  try {
    await reader.query('BEGIN');
    await reader.query('SELECT count(*) FROM oauth_grants');
    const cleaned = truncateOAuthApps(database.pool).then(
      () => null,
      (error) => error,
    );
    for (let i = 0; (await lockWaits(database.pool)) === 0; i += 1) {
      assert.ok(i < 200, 'the clean-up never waited for the reader');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    // The clean-up holds oauth_apps and waits for oauth_grants; this closes the circle.
    await reader.query('SELECT count(*) FROM oauth_apps');
    await reader.query('COMMIT');
    assert.equal(await cleaned, null);
  } finally {
    reader.release();
  }
});
