import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  getPayoutDestination,
  refreshPendingDestination,
  settlePendingPayoutDestination,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// You collect bank-name check, Task 3: the partner's status read can't lift a TipMe name review.

async function seed(pool, { status = 'pending_review', nameCheck = null }) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status, account_hash, name_digest, name_check)
     VALUES ($1, $2, 'bachs', $3, '058', 'Test Bank', '1234', $4, 'hash', 'digest', $5)`,
    [id, ADA, `dest_${id}`, status, nameCheck],
  );
  return id;
}

const statusOf = async (pool, id) =>
  (
    await pool.query(`SELECT status FROM payout_destinations WHERE id = $1`, [
      id,
    ])
  ).rows[0].status;

test('a partner read never lifts a TipMe name review', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const id = await seed(database.pool, { nameCheck: 'review' });
  assert.equal(
    await settlePendingPayoutDestination(database.db, { id, status: 'usable' }),
    false,
  );
  assert.equal(await statusOf(database.pool, id), 'pending_review');
  const provider = {
    name: 'bachs',
    payoutDestinationStatus: async () => 'usable',
  };
  assert.equal(
    await refreshPendingDestination(database.db, provider, {
      profileId: ADA,
      accountReference: 'acct_1',
    }),
    false,
  );
  assert.equal(await statusOf(database.pool, id), 'pending_review');
});

test('a partner read still settles a row not under name review', async (t) => {
  const database = await useDatabase(t);
  for (const nameCheck of ['matched', null]) {
    await database.fresh();
    const id = await seed(database.pool, { nameCheck });
    assert.equal(
      await settlePendingPayoutDestination(database.db, {
        id,
        status: 'usable',
      }),
      true,
      `name_check ${nameCheck}`,
    );
    assert.equal(await statusOf(database.pool, id), 'usable');
  }
});

test('the current row reports its name check', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await seed(database.pool, { nameCheck: 'review' });
  const row = await getPayoutDestination(database.db, {
    profileId: ADA,
    provider: 'bachs',
  });
  assert.equal(row?.nameCheck, 'review');
});
