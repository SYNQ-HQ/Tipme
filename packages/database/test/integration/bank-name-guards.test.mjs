import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  getPayoutDestination,
  legalNameDigest,
  refreshPendingDestination,
  settleCollectVerification,
  settlePendingPayoutDestination,
  sweepPayoutSetup,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// You collect bank-name check, Task 3: the partner's status read can't lift a TipMe name review.

async function seed(
  pool,
  { status = 'pending_review', nameCheck = null, digest = 'digest' },
) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status, account_hash, name_digest, name_check)
     VALUES ($1, $2, 'bachs', $3, '058', 'Test Bank', '1234', $4, 'hash', $5, $6)`,
    [id, ADA, `dest_${id}`, status, digest, nameCheck],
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

// Task 6: verification needs a bank whose name TipMe checked (matched) or staff approved.

const LEGAL = { first: 'Ada', last: 'Okafor' };

/** Ada on You collect with a legal name, not yet verified (or verified and under a name change). */
async function collectAda(pool, { recheck = false } = {}) {
  await pool.query(
    `UPDATE profiles SET collection_mode = 'collect', collect_legal_name = $2,
            collect_verified_at = $3, collect_name_recheck_at = $3
      WHERE id = $1`,
    [ADA, JSON.stringify(LEGAL), recheck ? new Date() : null],
  );
}

// The partner's side, all clear: the bank is usable and the account can receive.
const activePartner = {
  name: 'bachs',
  payoutDestinationStatus: async () => 'usable',
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  requestPayoutCapabilities: async () => {},
};

const settle = (database) =>
  settleCollectVerification(database.db, {
    profileId: ADA,
    provider: activePartner,
    accountReference: 'acct_1',
    now: new Date(),
  });

const profileOf = async (pool) =>
  (
    await pool.query(
      `SELECT collect_verified_at, collect_name_recheck_at FROM profiles WHERE id = $1`,
      [ADA],
    )
  ).rows[0];

test('markVerified refuses an unchecked bank', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await collectAda(database.pool);
  await seed(database.pool, {
    status: 'usable',
    digest: legalNameDigest(LEGAL),
  });
  assert.equal(await settle(database), 'checking');
  assert.equal((await profileOf(database.pool)).collect_verified_at, null);
});

for (const [name, nameCheck] of [
  ['markVerified verifies a matched bank', 'matched'],
  ['markVerified verifies a staff-approved bank', 'approved'],
])
  test(name, async (t) => {
    const database = await useDatabase(t);
    await database.fresh();
    await collectAda(database.pool);
    await seed(database.pool, {
      status: 'usable',
      nameCheck,
      digest: legalNameDigest(LEGAL),
    });
    assert.equal(await settle(database), 'verified');
    assert.ok((await profileOf(database.pool)).collect_verified_at);
  });

test('markVerified refuses a bank under review', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await collectAda(database.pool);
  // Forced usable: only the name check stands between this bank and verification.
  await seed(database.pool, {
    status: 'usable',
    nameCheck: 'review',
    digest: legalNameDigest(LEGAL),
  });
  assert.equal(await settle(database), 'checking');
  assert.equal((await profileOf(database.pool)).collect_verified_at, null);
});

test('a support name change is not finished by an unchecked bank', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await collectAda(database.pool, { recheck: true });
  await seed(database.pool, {
    status: 'usable',
    digest: legalNameDigest(LEGAL),
  });
  assert.equal(await settle(database), 'checking');
  assert.ok((await profileOf(database.pool)).collect_name_recheck_at);
});

// Final review M3: the 15-minute sweep spends its limited partner reads on banks the partner can
// settle, never on ones TipMe's own review pins.
test('the pending sweep does not read a bank under TipMe review', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { pool } = database;
  const underReview = await seed(pool, { nameCheck: 'review' });
  await pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status, account_hash, name_digest, name_check)
     VALUES (gen_random_uuid(), $1, 'bachs', 'dest_tobi', '058', 'Test Bank', '1234',
             'pending_review', 'hash', 'digest', NULL)`,
    [TOBI],
  );
  for (const [profileId, reference] of [
    [ADA, 'acct_ada'],
    [TOBI, 'acct_tobi'],
  ])
    await pool.query(
      `INSERT INTO payment_accounts (id, profile_id, provider, environment,
              provider_account_reference, status, charges_enabled, manual_payouts_at,
              payout_capabilities_requested_at)
       VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', $2, 'ACTIVE', true, now(), now())`,
      [profileId, reference],
    );
  const [{ destination_reference: reviewRef }] = (
    await pool.query(
      `SELECT destination_reference FROM payout_destinations WHERE id = $1`,
      [underReview],
    )
  ).rows;
  const read = [];
  const provider = {
    name: 'bachs',
    environment: 'sandbox',
    setManualPayouts: async () => {},
    payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
    requestPayoutCapabilities: async () => {},
    payoutDestinationStatus: async (_account, destinationRef) => {
      read.push(destinationRef);
      return 'pending_review';
    },
  };
  // One read a run, the review row would take half the slots at random without the filter.
  for (let run = 0; run < 8; run += 1)
    await sweepPayoutSetup(database.db, { provider, maxDestinationReads: 1 });
  assert.equal(read.length, 8);
  assert.ok(
    read.every((ref) => ref === 'dest_tobi'),
    `the review bank was read: ${read.includes(reviewRef)}`,
  );
});
