import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  claimAttemptStart,
  confirmAccountReset,
  createPaymentIntent,
  createQuote,
  invalidateFeatureSwitches,
  mailSealing,
  markAttemptInitiated,
  openSecret,
  reconcileAttempts,
  setPageState,
  setPayoutDestination,
  startAccountReset,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 12): a direct tip that starts while the person's confirm
// runs must never charge an account the confirm archived. The claim re-checks the account under
// the page's profile lock (attempt FOR UPDATE, then profile FOR SHARE; the confirm never locks
// attempts), so it either runs first, and the confirm's guard sees the payment, or waits and sees
// the account gone. A collect tip is on TipMe's own account and is unchanged.
//
// Task 13: a bank save names the account it added the bank on, and is refused (`ACCOUNT_CHANGED`)
// once a confirm has archived that account. It re-checks under the same profile lock the confirm
// holds, so a save that waited on the confirm sees the account gone.

const ADA_USER = '00000000-0000-7000-8000-00000000a0a1';
const sealing = mailSealing(Buffer.alloc(32, 7));

/** Rows written as they are, with triggers and their checks bypassed (as other tests place states). */
async function raw(pool, write) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await write((text, params) => client.query(text, params));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** A fresh database where Ada has a verified address, a staff member who may reset, and `begin`. */
async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA_USER],
  );
  const staffId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, phone_e164, email, email_verified_at)
     VALUES ($1, '+2348000000777', 'ops.lead@example.com', now())`,
    [staffId],
  );
  await pool.query(
    `INSERT INTO roles (id, name) VALUES ('resetter', 'resetter') ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('resetter', 'accounts.reset')
     ON CONFLICT DO NOTHING`,
  );
  await pool.query(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at)
     VALUES ($1, 'resetter', now(), now())`,
    [staffId],
  );
  /** Starts a reset and reads the link it emailed. */
  const begin = async () => {
    const { resetId } = await startAccountReset(db, {
      profileId: ADA,
      staffUserId: staffId,
      reason: 'She asked by email to start her page again',
      sealing,
    });
    const {
      rows: [mail],
    } = await pool.query(
      `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
      [`account_reset_confirm.${resetId}`],
    );
    const { token } = JSON.parse(openSecret(sealing.key, mail.data_sealed));
    return { resetId, token };
  };
  const confirm = (token) =>
    confirmAccountReset(db, { token, userId: ADA_USER, sealing });
  return { database, begin, confirm };
}

/** Ada's active, chargeable Bachs account `acct_old`; with `used`, a failed withdrawal from it. */
async function oldAccount(pool, { used = false } = {}) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_old', 'ACTIVE', true)`,
    [id, ADA],
  );
  if (used)
    await raw(pool, (q) =>
      q(
        `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
                idempotency_key, request_fingerprint, account_reference)
         VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'FAILED', 'bachs',
                 gen_random_uuid()::text, 'fp', 'acct_old')`,
        [ADA],
      ),
    );
  return id;
}

/** A direct tip on Ada's page whose first attempt EXPIRED: no money, nothing in progress. */
async function deadTip(database) {
  const quote = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  assert.notEqual(quote.collectionMode, 'collect');
  const intent = await createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await raw(database.pool, (q) =>
    q(`UPDATE payment_attempts SET status = 'EXPIRED' WHERE id = $1`, [
      intent.attemptId,
    ]),
  );
  return { ...intent, quoteId: quote.quoteId };
}

/**
 * A second client holding a row the confirm needs after its guard, uncommitted: `hold` runs its
 * statements in an open transaction, `waiting(n)` resolves once n backends wait on a lock and fails
 * the test if they never do within 5 s (a call that didn't wait proves nothing about the lock), and
 * `release` rolls back.
 */
async function holder(pool) {
  const client = await pool.connect();
  await client.query('BEGIN');
  return {
    query: (text, params) => client.query(text, params),
    async waiting(count) {
      for (let tries = 0; tries < 250; tries++) {
        const { rows } = await pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail(`expected ${count} lock waiter(s), never saw them`);
    },
    async release() {
      await client.query('ROLLBACK');
      client.release();
    },
  };
}

/** A second attempt on the dead tip's intent, CREATED and committed, as a retry would make it. */
async function secondAttempt(pool, intentId) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payment_attempts (id, intent_id, attempt_number, status)
     VALUES ($1, $2, 2, 'CREATED')`,
    [id, intentId],
  );
  return id;
}

const attemptStatus = async (pool, id) =>
  (await pool.query(`SELECT status FROM payment_attempts WHERE id = $1`, [id]))
    .rows[0].status;

test('an attempt starting during the confirm never charges the archived account', async (t) => {
  const { database, begin, confirm } = await setup(t);
  const { db, pool } = database;
  const accountId = await oldAccount(pool);
  const tip = await deadTip(database);
  const { resetId, token } = await begin();

  // H's archive row under the same id: the confirm's own archive insert waits on it, after the
  // guard has passed and with Ada's profile row locked. Triggers are off in H, so its row takes no
  // key lock on the profile or the reset the confirm would wait on earlier.
  const h = await holder(pool);
  await h.query('SET LOCAL session_replication_role = replica');
  await h.query(
    `INSERT INTO payment_account_archive (id, profile_id, provider, environment,
            provider_account_reference, status, created_at, archived_at, reset_id)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_held', 'ACTIVE', now(), now(), $3)`,
    [accountId, ADA, resetId],
  );
  const confirming = confirm(token);
  confirming.catch(() => {});
  await h.waiting(1);

  const attemptId = await secondAttempt(pool, tip.intentId);
  const claiming = claimAttemptStart(db, {
    attemptId,
    provider: 'bachs',
    recipientAccountReference: 'acct_old',
  });
  claiming.catch(() => {});
  await h.waiting(2);
  await h.release();

  const [confirmed, claim] = await Promise.all([confirming, claiming]);
  assert.equal(confirmed.state, 'done', confirmed.refusal);
  assert.equal(confirmed.archived, true);
  assert.deepEqual(claim, { outcome: 'account_changed' });
  assert.equal(await attemptStatus(pool, attemptId), 'CREATED');
  assert.deepEqual(
    (
      await pool.query(
        `SELECT id FROM payment_account_archive WHERE reset_id = $1`,
        [resetId],
      )
    ).rows,
    [{ id: accountId }],
  );
});

test('the same race with a kept account starts normally', async (t) => {
  const { database, begin, confirm } = await setup(t);
  const { db, pool } = database;
  await oldAccount(pool, { used: true });
  const tip = await deadTip(database);
  const { token } = await begin();

  // A kept account is never archived, so H holds the dead tip's open quote instead: the confirm
  // expires it (plan R8) after its guard, with Ada's profile row locked.
  const h = await holder(pool);
  await h.query(`SELECT id FROM tip_quotes WHERE id = $1 FOR UPDATE`, [
    tip.quoteId,
  ]);
  const confirming = confirm(token);
  confirming.catch(() => {});
  await h.waiting(1);

  const attemptId = await secondAttempt(pool, tip.intentId);
  const claiming = claimAttemptStart(db, {
    attemptId,
    provider: 'bachs',
    recipientAccountReference: 'acct_old',
  });
  claiming.catch(() => {});
  await h.waiting(2);
  await h.release();

  const [confirmed, claim] = await Promise.all([confirming, claiming]);
  assert.equal(confirmed.state, 'done', confirmed.refusal);
  assert.equal(confirmed.archived, false);
  assert.deepEqual(claim, {
    outcome: 'claimed',
    status: 'STARTING',
    provider: 'bachs',
  });
  assert.equal(await attemptStatus(pool, attemptId), 'STARTING');
});

test('a collect tip after the confirm is credited as usual', async (t) => {
  const { database, begin, confirm } = await setup(t);
  const { db, pool } = database;
  await pool.query(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('you_collect', true, 'staff', now(), 'Set by a test')
     ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff', changed_at = now()`,
  );
  invalidateFeatureSwitches();
  t.after(() => invalidateFeatureSwitches());
  await pool.query(
    `UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`,
    [ADA],
  );
  await oldAccount(pool);
  const { token } = await begin();
  const confirmed = await confirm(token);
  assert.equal(confirmed.state, 'done', confirmed.refusal);
  assert.equal(confirmed.archived, true);
  // The reset leaves the page not live; Ada puts it live again before anyone can tip.
  await setPageState(db, ADA_USER, 'live');

  const quote = await createQuote(db, {
    handle: 'ada',
    tipMinor: 1_000_000n,
    currency: 'NGN',
  });
  assert.equal(quote.collectionMode, 'collect');
  const { tipId, attemptId } = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  // The collect path passes no recipient account: TipMe's own checkout needs none.
  assert.deepEqual(
    await claimAttemptStart(db, { attemptId, provider: 'bachs' }),
    { outcome: 'claimed', status: 'STARTING', provider: 'bachs' },
  );
  const reference = `platform:cs_${randomUUID().slice(0, 8)}`;
  assert.equal(
    await markAttemptInitiated(db, {
      attemptId,
      provider: 'bachs',
      providerReference: reference,
    }),
    'initiated',
  );
  await reconcileAttempts({
    db,
    provider: {
      environment: 'sandbox',
      async verifyTransaction() {
        return {
          status: 'succeeded',
          amountMinor: quote.breakdown.payerTotalMinor,
          currency: 'NGN',
          feeMinor: 20_000n,
          feePaidBy: 'platform',
          chargeReference: `ch_${randomUUID().slice(0, 8)}`,
        };
      },
    },
    now: new Date(),
    minAgeMs: 0,
    attemptId,
  });
  const {
    rows: [state],
  } = await pool.query(
    `SELECT a.status AS attempt, t.status AS tip
       FROM payment_attempts a JOIN tips t ON t.intent_id = a.intent_id
      WHERE a.id = $1`,
    [attemptId],
  );
  assert.deepEqual(state, { attempt: 'VERIFIED_SUCCEEDED', tip: 'SUCCEEDED' });
  // The held posting credits Ada her net, as collect-payment.test.mjs books it.
  const credits = (
    await pool.query(
      `SELECT a.code, e.side::text AS side, e.amount_minor::text AS amount
         FROM ledger_entries e
         JOIN ledger_transactions x ON x.id = e.transaction_id
         JOIN ledger_accounts a ON a.id = e.account_id
        WHERE x.tip_id = $1 AND a.profile_id = $2
        ORDER BY a.code, e.side`,
      [tipId, ADA],
    )
  ).rows;
  assert.deepEqual(credits, [
    { code: 'held_for_recipients', side: 'debit', amount: '950000' },
    { code: 'recipient_payable', side: 'credit', amount: '950000' },
  ]);
});

/** A bank save for Ada at Bachs, as the bank routes make it, on the account `accountReference`. */
const saveBank = (db, accountReference, last4 = '1234') =>
  setPayoutDestination(db, {
    sealing,
    profileId: ADA,
    provider: 'bachs',
    destinationRef: `dest_${accountReference}_${last4}`,
    bankCode: '058',
    bankName: 'Pretend Guaranty Bank',
    last4,
    status: 'usable',
    accountReference,
  });

const currentBanks = async (pool) =>
  (
    await pool.query(
      `SELECT destination_reference AS ref FROM payout_destinations
        WHERE profile_id = $1 AND replaced_at IS NULL ORDER BY created_at`,
      [ADA],
    )
  ).rows.map((row) => row.ref);

test('a bank saved on an account a reset archived is refused', async (t) => {
  const { database, begin, confirm } = await setup(t);
  const { db, pool } = database;
  await oldAccount(pool);
  const { token } = await begin();
  const confirmed = await confirm(token);
  assert.equal(confirmed.state, 'done', confirmed.refusal);
  assert.equal(confirmed.archived, true);

  await assert.rejects(saveBank(db, 'acct_old'), { code: 'ACCOUNT_CHANGED' });
  assert.deepEqual(await currentBanks(pool), []);
  assert.equal(
    (
      await pool.query(
        `SELECT count(*)::int AS n FROM payout_destinations WHERE profile_id = $1`,
        [ADA],
      )
    ).rows[0].n,
    0,
  );

  // The bank added again on the account set up after the reset is saved.
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_new', 'ACTIVE', true)`,
    [randomUUID(), ADA],
  );
  assert.deepEqual(await saveBank(db, 'acct_new'), {
    replaced: false,
    sharedBank: false,
  });
  assert.deepEqual(await currentBanks(pool), ['dest_acct_new_1234']);
});

test('a bank save waiting on the confirm sees the account archived', async (t) => {
  const { database, begin, confirm } = await setup(t);
  const { db, pool } = database;
  const accountId = await oldAccount(pool);
  const { resetId, token } = await begin();

  // As the first race: H's archive row holds the confirm after its guard, with the profile locked.
  const h = await holder(pool);
  await h.query('SET LOCAL session_replication_role = replica');
  await h.query(
    `INSERT INTO payment_account_archive (id, profile_id, provider, environment,
            provider_account_reference, status, created_at, archived_at, reset_id)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_held', 'ACTIVE', now(), now(), $3)`,
    [accountId, ADA, resetId],
  );
  const confirming = confirm(token);
  confirming.catch(() => {});
  await h.waiting(1);

  // The save read its account before the confirm and now waits on Ada's profile row.
  const saving = saveBank(db, 'acct_old');
  saving.catch(() => {});
  await h.waiting(2);
  await h.release();

  const confirmed = await confirming;
  assert.equal(confirmed.state, 'done', confirmed.refusal);
  assert.equal(confirmed.archived, true);
  await assert.rejects(saving, { code: 'ACCOUNT_CHANGED' });
  assert.deepEqual(await currentBanks(pool), []);
});

test('a save on the current account, or with no account named, is unchanged', async (t) => {
  const { database } = await setup(t);
  const { db, pool } = database;
  await oldAccount(pool);
  assert.deepEqual(await saveBank(db, 'acct_old'), {
    replaced: false,
    sharedBank: false,
  });
  // A save naming no account (the pretend provider's) is not checked.
  assert.deepEqual(
    await setPayoutDestination(db, {
      sealing,
      profileId: ADA,
      provider: 'mock',
      destinationRef: 'dest_mock_1234',
      bankCode: '058',
      bankName: 'Pretend Guaranty Bank',
      last4: '1234',
      status: 'usable',
    }),
    { replaced: false, sharedBank: false },
  );
  // Another provider's account with the same reference doesn't count.
  await assert.rejects(
    setPayoutDestination(db, {
      sealing,
      profileId: ADA,
      provider: 'mock',
      destinationRef: 'dest_mock_5678',
      bankCode: '058',
      bankName: 'Pretend Guaranty Bank',
      last4: '5678',
      status: 'usable',
      accountReference: 'acct_old',
    }),
    { code: 'ACCOUNT_CHANGED' },
  );
});
