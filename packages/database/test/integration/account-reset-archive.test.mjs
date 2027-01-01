import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  archiveUnusedPaymentSetup,
  beginPaymentAccountCreation,
  DEMO_PROFILES,
  isArchivedAccountReference,
  mailSealing,
  openIssue,
  paymentSetupUsed,
  previewCollectionMode,
  recoverUnknownPaymentAccount,
  updatePaymentAccountStatus,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 5): a never-used payment account leaves `payment_accounts`
// for the archive (spec §4.3 steps 1–3); a used one stays exactly as it was.

const NOW = new Date('2026-12-01T12:00:00.000Z');
const NOTE = 'Account reset: this account was never used and is archived.';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  return database;
}

/** An open reset for Ada, as the confirm would hold it. */
async function openReset(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO account_resets (id, profile_id, user_id, requested_by, reason, email, token_sha256,
            created_at, expires_at)
     VALUES ($1, $2, $3, $4, 'Asked by email to start again', 'ada@example.com', $5,
             '2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z')`,
    [id, ADA, DEMO_PROFILES[0].userId, DEMO_PROFILES[1].userId, randomUUID()],
  );
  return id;
}

/** A Bachs sandbox account of Ada's, `ONBOARDING` with reference `acct_ada`, unless stated. */
async function account(
  pool,
  {
    provider = 'bachs',
    environment = 'sandbox',
    reference = 'acct_ada',
    status = 'ONBOARDING',
    manualPayoutsAt = '2026-11-20T08:00:00Z',
    createdAt = '2026-11-20T07:00:00Z',
  } = {},
) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled, manual_payouts_at, created_at,
            updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $9, $7, $8, $8)`,
    [
      id,
      ADA,
      provider,
      environment,
      reference,
      status,
      manualPayoutsAt,
      createdAt,
      status === 'ACTIVE',
    ],
  );
  return id;
}

async function destination(pool, provider = 'bachs') {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status, account_hash, name_digest)
     VALUES ($1, $2, $3, $4, '058', 'Test Bank', '1234', 'usable', 'hash', 'digest')`,
    [id, ADA, provider, `dest_${id}`],
  );
  return id;
}

/** A withdrawal from `reference`, which makes its account used (spec §4.1 signal 2). */
async function payout(pool, reference) {
  const id = randomUUID();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await client.query(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint, account_reference)
       VALUES ($1, $2, 'NGN', 100000, 'FAILED', 'bachs', $3, 'fp', $4)`,
      [id, ADA, `key-${id}`, reference],
    );
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}

/** The archive as the confirm would run it: the used check, then the archive, in one transaction. */
function archive(database, resetId) {
  return database.db.transaction(async (tx) => {
    const used = await paymentSetupUsed(tx, ADA);
    return archiveUnusedPaymentSetup(tx, {
      profileId: ADA,
      resetId,
      now: NOW,
      used,
    });
  });
}

const rowJson = async (pool, table, id) =>
  (
    await pool.query(
      `SELECT row_to_json(t)::text AS j FROM ${table} t WHERE id = $1`,
      [id],
    )
  ).rows[0]?.j;

test('an unused account moves to the archive', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  const accountId = await account(database.pool);
  const destinationId = await destination(database.pool);

  const result = await archive(database, resetId);

  assert.deepEqual(result, {
    archivedAccountIds: [accountId],
    replacedDestinationIds: [destinationId],
  });
  const archived = (
    await database.pool.query(
      `SELECT * FROM payment_account_archive WHERE id = $1`,
      [accountId],
    )
  ).rows;
  assert.equal(archived.length, 1);
  assert.deepEqual(
    {
      ...archived[0],
      manual_payouts_at: archived[0].manual_payouts_at.toISOString(),
      created_at: archived[0].created_at.toISOString(),
      archived_at: archived[0].archived_at.toISOString(),
    },
    {
      id: accountId,
      profile_id: ADA,
      provider: 'bachs',
      environment: 'sandbox',
      provider_account_reference: 'acct_ada',
      status: 'ONBOARDING',
      manual_payouts_at: '2026-11-20T08:00:00.000Z',
      created_at: '2026-11-20T07:00:00.000Z',
      archived_at: NOW.toISOString(),
      reset_id: resetId,
      move_id: null,
      next_sweep_at: null,
    },
  );
  assert.equal(
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM payment_accounts WHERE profile_id = $1`,
        [ADA],
      )
    ).rows[0].n,
    0,
  );
  const [bank] = (
    await database.pool.query(
      `SELECT replaced_at FROM payout_destinations WHERE id = $1`,
      [destinationId],
    )
  ).rows;
  assert.equal(bank.replaced_at.toISOString(), NOW.toISOString());
});

test('a used account is left exactly as it was', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  const accountId = await account(database.pool, { status: 'ACTIVE' });
  const destinationId = await destination(database.pool);
  await payout(database.pool, 'acct_ada');
  const accountBefore = await rowJson(
    database.pool,
    'payment_accounts',
    accountId,
  );
  const bankBefore = await rowJson(
    database.pool,
    'payout_destinations',
    destinationId,
  );

  const result = await archive(database, resetId);

  assert.deepEqual(result, {
    archivedAccountIds: [],
    replacedDestinationIds: [],
  });
  assert.equal(
    await rowJson(database.pool, 'payment_accounts', accountId),
    accountBefore,
  );
  assert.equal(
    await rowJson(database.pool, 'payout_destinations', destinationId),
    bankBefore,
  );
  assert.equal(await database.count('payment_account_archive'), 0);
});

test('with several providers only the unused account goes', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  const usedId = await account(database.pool, {
    status: 'ACTIVE',
    reference: 'acct_ada_used',
  });
  const unusedId = await account(database.pool, {
    provider: 'other_pay',
    reference: 'acct_ada_other',
  });
  const usedBank = await destination(database.pool, 'bachs');
  const unusedBank = await destination(database.pool, 'other_pay');
  await payout(database.pool, 'acct_ada_used');

  const result = await archive(database, resetId);

  assert.deepEqual(result, {
    archivedAccountIds: [unusedId],
    replacedDestinationIds: [unusedBank],
  });
  const left = (
    await database.pool.query(
      `SELECT id FROM payment_accounts WHERE profile_id = $1`,
      [ADA],
    )
  ).rows.map((row) => row.id);
  assert.deepEqual(left, [usedId]);
  const archivedIds = (
    await database.pool.query(`SELECT id FROM payment_account_archive`)
  ).rows.map((row) => row.id);
  assert.deepEqual(archivedIds, [unusedId]);
  const banks = (
    await database.pool.query(
      `SELECT id, replaced_at IS NULL AS active FROM payout_destinations WHERE profile_id = $1
        ORDER BY provider`,
      [ADA],
    )
  ).rows;
  assert.deepEqual(banks, [
    { id: usedBank, active: true },
    { id: unusedBank, active: false },
  ]);
});

test('a bank shared with a kept account at the same provider stays active', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  // payout_destinations has no environment: one active bank per page and provider serves both.
  const liveId = await account(database.pool, {
    environment: 'live',
    status: 'ACTIVE',
    reference: 'acct_ada_live',
  });
  const sandboxId = await account(database.pool, {
    reference: 'acct_ada_sandbox',
  });
  const bankId = await destination(database.pool, 'bachs');
  await payout(database.pool, 'acct_ada_live');
  const bankBefore = await rowJson(
    database.pool,
    'payout_destinations',
    bankId,
  );

  const result = await archive(database, resetId);

  assert.deepEqual(result, {
    archivedAccountIds: [sandboxId],
    replacedDestinationIds: [],
  });
  assert.equal(
    await rowJson(database.pool, 'payout_destinations', bankId),
    bankBefore,
  );
  const left = (
    await database.pool.query(
      `SELECT id FROM payment_accounts WHERE profile_id = $1`,
      [ADA],
    )
  ).rows.map((row) => row.id);
  assert.deepEqual(left, [liveId]);
});

test('the next setup gets a new id', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  const accountId = await account(database.pool, { status: 'FAILED' });
  await archive(database, resetId);

  const next = await beginPaymentAccountCreation(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
    now: NOW,
  });

  assert.equal(next.created, true);
  assert.notEqual(next.account.id, accountId);
});

test('nothing decides the mode from the archived account', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  await database.pool.query(
    `UPDATE profiles SET collection_mode = NULL WHERE id = $1`,
    [ADA],
  );
  await account(database.pool, { status: 'ACTIVE' });
  const inputs = {
    profileId: ADA,
    switchOn: true,
    provider: 'bachs',
    environment: 'sandbox',
  };
  // An ACTIVE account would place her on direct; with it archived, she is placed as a new sign-up.
  assert.equal(await previewCollectionMode(database.db, inputs), 'direct');

  await archive(database, resetId);

  assert.equal(await previewCollectionMode(database.db, inputs), 'collect');
});

test('the setup issue is closed by the system', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  const accountId = await account(database.pool);
  const { id: issueId } = await openIssue(database.db, {
    dedupeKey: `payment_account_setup.${accountId}`,
    kind: 'payment_account_setup_failed',
    subject: { profileId: ADA },
    now: new Date('2026-11-21T00:00:00Z'),
  });

  await archive(database, resetId);

  const [issue] = (
    await database.pool.query(
      `SELECT status, resolved_by, resolution_outcome, resolved_at FROM issues WHERE id = $1`,
      [issueId],
    )
  ).rows;
  assert.equal(issue.status, 'resolved');
  assert.equal(issue.resolved_by, 'system');
  assert.equal(issue.resolution_outcome, null);
  assert.equal(issue.resolved_at.toISOString(), NOW.toISOString());
  const notes = (
    await database.pool.query(
      `SELECT staff_user_id, text FROM issue_notes WHERE issue_id = $1`,
      [issueId],
    )
  ).rows;
  assert.deepEqual(notes, [{ staff_user_id: null, text: NOTE }]);
});

test('isArchivedAccountReference', async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  await account(database.pool, { reference: 'acct_old' });
  await archive(database, resetId);

  const archived = (input) =>
    isArchivedAccountReference(database.db, {
      provider: 'bachs',
      environment: 'sandbox',
      reference: 'acct_old',
      ...input,
    });
  assert.equal(await archived({}), true);
  assert.equal(await archived({ environment: 'live' }), false);
  assert.equal(await archived({ reference: 'acct_unknown' }), false);
});

// Task 6 (spec §4.3): an archived reference is never bound to anyone again, this person included.

/** The binding the onboarding request makes once the partner answers. */
const bind = (database, profileId, reference) =>
  updatePaymentAccountStatus(database.db, {
    profileId,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: reference,
    status: 'ONBOARDING',
    chargesEnabled: false,
    payoutsEnabled: false,
    feeCollector: 'platform',
    requirementsDue: [],
    sealing: mailSealing(Buffer.alloc(32, 7)),
    now: NOW,
  });

const invalidInput = (error) => error.code === 'INVALID_INPUT';

test("an archived reference can't be bound again", async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  await account(database.pool, { reference: 'acct_old' });
  await archive(database, resetId);
  const next = await beginPaymentAccountCreation(database.db, {
    profileId: ADA,
    provider: 'bachs',
    environment: 'sandbox',
    now: NOW,
  });
  assert.equal(next.account.status, 'CREATING');
  const before = await rowJson(
    database.pool,
    'payment_accounts',
    next.account.id,
  );

  await assert.rejects(bind(database, ADA, 'acct_old'), invalidInput);
  assert.equal(
    await rowJson(database.pool, 'payment_accounts', next.account.id),
    before,
  );

  // Another page's setup can't take the old reference either.
  await beginPaymentAccountCreation(database.db, {
    profileId: TOBI,
    provider: 'bachs',
    environment: 'sandbox',
    now: NOW,
  });
  await assert.rejects(bind(database, TOBI, 'acct_old'), invalidInput);
  const tobi = (
    await database.pool.query(
      `SELECT status, provider_account_reference FROM payment_accounts WHERE profile_id = $1`,
      [TOBI],
    )
  ).rows;
  assert.deepEqual(tobi, [
    { status: 'CREATING', provider_account_reference: null },
  ]);
});

test("recovery can't link an archived reference", async (t) => {
  const database = await fresh(t);
  const resetId = await openReset(database.pool);
  await account(database.pool, { reference: 'acct_old' });
  await archive(database, resetId);
  // Recovery is only for a verified inbox; hers is, so only the archive can refuse.
  await database.pool.query(
    `UPDATE users SET email_verified_at = $1 WHERE id = $2`,
    [NOW, DEMO_PROFILES[0].userId],
  );
  const unknownId = await account(database.pool, {
    reference: null,
    status: 'UNKNOWN',
    manualPayoutsAt: null,
  });
  const { id: issueId } = await openIssue(database.db, {
    dedupeKey: `payment_account_unresolved.${unknownId}`,
    kind: 'payment_account_unresolved',
    subject: { profileId: ADA },
    now: NOW,
  });
  const before = await rowJson(database.pool, 'payment_accounts', unknownId);

  await assert.rejects(
    recoverUnknownPaymentAccount(database.db, {
      issueId,
      profileId: ADA,
      environment: 'sandbox',
      providerAccountReference: 'acct_old',
      status: 'ONBOARDING',
      chargesEnabled: false,
      feeCollector: 'platform',
      requirementsDue: [],
      dashboardVerified: true,
      staffUserId: '00000000-0000-7000-8000-00000000a0a1',
      reason: 'Dashboard identity and fee settings confirmed',
      now: NOW,
    }),
    invalidInput,
  );
  assert.equal(
    (
      await database.pool.query(`SELECT status FROM issues WHERE id = $1`, [
        issueId,
      ])
    ).rows[0].status,
    'open',
  );
  assert.equal(
    await rowJson(database.pool, 'payment_accounts', unknownId),
    before,
  );
});
