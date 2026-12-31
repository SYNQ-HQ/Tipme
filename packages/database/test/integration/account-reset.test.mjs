import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  ACCOUNT_RESET_TTL_MS,
  beginPaymentAccountCreation,
  cancelAccountReset,
  confirmAccountReset,
  createPaymentIntent,
  createQuote,
  declineAccountReset,
  DEMO_PROFILES,
  getMyProfile,
  legalNameDigest,
  mailSealing,
  markAttemptInitiated,
  maskEmail,
  openAccountResetFor,
  openSecret,
  previewAccountReset,
  recordProviderEvent,
  recordUnmatchedEvent,
  releaseWaitingTransfers,
  renameHandle,
  sendSupportRequest,
  setAvatar,
  setCover,
  setPayoutDestination,
  setPageState,
  startAccountReset,
} from '../../dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { seedOrganisation } from './giving-fixtures.mjs';
import { ADA, TOBI, useDatabase, waiveFee } from './helpers.mjs';

// Account reset (plan 2026-11-27, Tasks 8 and 9): staff start a reset, which emails the person a
// one-time link, and staff can cancel it; the ops card reads what is open (spec §5.1, §5.2, §5.8).
// The person previews, confirms or declines it (§5.4, §5.5).

const ADA_USER = '00000000-0000-7000-8000-00000000a0a1';
const ADA_EMAIL = 'ada@example.com';
const REASON = 'She asked by email to start her page again';
const sealing = mailSealing(Buffer.alloc(32, 7));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const rejects = (promise, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.code, code, error.message);
    return true;
  });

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

/** A staff member holding accounts.reset, with a verified address. */
async function staffMember(pool) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO users (id, phone_e164, email, email_verified_at)
     VALUES ($1, '+2348000000777', 'ops.lead@example.com', now())`,
    [id],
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
    [id],
  );
  return id;
}

/** A fresh database where Ada has a verified address, stored with odd case and spacing. */
async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  await database.pool.query(
    `UPDATE users SET email = ' Ada@Example.com', email_verified_at = now() WHERE id = $1`,
    [ADA_USER],
  );
  const staffId = await staffMember(database.pool);
  const start = (input = {}) =>
    startAccountReset(database.db, {
      profileId: ADA,
      staffUserId: staffId,
      reason: REASON,
      sealing,
      ...input,
    });
  return { database, staffId, start };
}

const resetsOf = async (pool) =>
  (
    await pool.query(
      `SELECT * FROM account_resets WHERE profile_id = $1 ORDER BY created_at, id`,
      [ADA],
    )
  ).rows;

const mails = async (pool) =>
  (
    await pool.query(
      `SELECT * FROM mail_messages WHERE type = 'account_reset_confirm' ORDER BY created_at`,
    )
  ).rows;

const audits = async (pool, action) =>
  (
    await pool.query(
      `SELECT * FROM audit_events WHERE action = $1 ORDER BY created_at, seq`,
      [action],
    )
  ).rows;

/** The JSON a withAuditChange reason carries after the person's words. */
const auditChange = (reason) =>
  JSON.parse(reason.slice(reason.indexOf('[change: ') + 9, -1));

/** Ada's Bachs account; with `used`, a failed withdrawal from it (spec §4.1 signal 2). */
async function paymentAccount(pool, { used = false } = {}) {
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status)
     VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', 'acct_ada', 'ONBOARDING')`,
    [ADA],
  );
  if (used)
    await raw(pool, (q) =>
      q(
        `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
                idempotency_key, request_fingerprint, account_reference)
         VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'FAILED', 'bachs',
                 gen_random_uuid()::text, 'fp', 'acct_ada')`,
        [ADA],
      ),
    );
}

test('start sends one link and records it', async (t) => {
  const { database, staffId, start } = await setup(t);
  const now = new Date('2026-12-03T10:00:00.000Z');
  const started = await start({ now });

  const [row] = await resetsOf(database.pool);
  assert.equal(row.id, started.resetId);
  assert.equal(row.user_id, ADA_USER);
  assert.equal(row.requested_by, staffId);
  assert.equal(row.reason, REASON);
  assert.equal(row.email, ADA_EMAIL);
  assert.match(row.token_sha256, /^[0-9a-f]{64}$/);
  assert.equal(row.created_at.toISOString(), now.toISOString());
  assert.equal(row.expires_at.getTime(), now.getTime() + 24 * 60 * 60 * 1000);
  assert.equal(ACCOUNT_RESET_TTL_MS, 24 * 60 * 60 * 1000);
  assert.equal(row.confirmed_at, null);
  assert.equal(row.cancelled_at, null);
  assert.equal(row.last_refusal, null);

  const sent = await mails(database.pool);
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.user_id, ADA_USER);
  assert.equal(openSecret(sealing.key, mail.to_sealed), ADA_EMAIL);
  assert.equal(mail.expires_at.getTime(), row.expires_at.getTime());
  assert.equal(mail.dedupe_key, `account_reset_confirm.${started.resetId}`);
  const data = JSON.parse(openSecret(sealing.key, mail.data_sealed));
  assert.equal(data.handle, 'ada');
  assert.equal(data.paymentSetup, 'clear');
  assert.match(data.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(sha256(data.token), row.token_sha256);

  const [audit] = await audits(database.pool, 'account_reset.requested');
  assert.equal(audit.staff_user_id, staffId);
  assert.equal(audit.permission, 'accounts.reset');
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, ADA);
  assert.ok(audit.reason.startsWith(REASON));
  assert.deepEqual(auditChange(audit.reason), {
    resetId: started.resetId,
    expiresAt: row.expires_at.toISOString(),
    paymentSetup: 'clear',
  });

  assert.deepEqual(started, {
    resetId: row.id,
    expiresAt: row.expires_at,
    maskedEmail: maskEmail(ADA_EMAIL),
    paymentSetup: 'clear',
  });
});

test('start reports keep for a used account', async (t) => {
  const { database, start } = await setup(t);
  await paymentAccount(database.pool, { used: true });
  const started = await start();
  assert.equal(started.paymentSetup, 'keep');
  const [audit] = await audits(database.pool, 'account_reset.requested');
  assert.equal(auditChange(audit.reason).paymentSetup, 'keep');
  const [mail] = await mails(database.pool);
  assert.equal(
    JSON.parse(openSecret(sealing.key, mail.data_sealed)).paymentSetup,
    'keep',
  );
});

test('start refuses, writing nothing', async (t) => {
  const { database, staffId, start } = await setup(t);
  const pool = database.pool;
  const nothingWritten = async (attempt, code) => {
    const before = await Promise.all(
      ['account_resets', 'mail_messages', 'audit_events'].map((table) =>
        database.count(table),
      ),
    );
    await rejects(attempt(), code);
    const after = await Promise.all(
      ['account_resets', 'mail_messages', 'audit_events'].map((table) =>
        database.count(table),
      ),
    );
    assert.deepEqual(after, before, code);
  };
  const restore = () =>
    raw(pool, (q) =>
      q(
        `UPDATE profiles SET page_state = 'live', status = 'active', rehearsal_run_id = NULL
          WHERE id = $1`,
        [ADA],
      ),
    );

  await nothingWritten(
    () => start({ profileId: randomUUID() }),
    'PROFILE_NOT_FOUND',
  );

  await raw(pool, (q) =>
    q(`UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [ADA]),
  );
  await nothingWritten(() => start(), 'PROFILE_NOT_FOUND');
  await restore();

  await raw(pool, (q) =>
    q(
      `UPDATE profiles SET rehearsal_run_id = gen_random_uuid() WHERE id = $1`,
      [ADA],
    ),
  );
  await nothingWritten(() => start(), 'INVALID_INPUT');
  await restore();

  await raw(pool, (q) =>
    q(`UPDATE profiles SET status = 'suspended' WHERE id = $1`, [ADA]),
  );
  await nothingWritten(() => start(), 'PAGE_SUSPENDED');
  await restore();

  await pool.query(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    ADA_USER,
  ]);
  await nothingWritten(() => start(), 'EMAIL_VERIFICATION_REQUIRED');
  await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [
    ADA_USER,
  ]);

  await nothingWritten(
    () => start({ staffUserId: ADA_USER }),
    'CANNOT_RESET_SELF',
  );

  await raw(pool, (q) =>
    q(
      `INSERT INTO phone_recoveries (id, user_id, new_phone_e164, effective_at)
       VALUES ($1, $2, '+2348000000888', now() + interval '1 day')`,
      [randomUUID(), ADA_USER],
    ),
  );
  await nothingWritten(() => start(), 'RECOVERY_OPEN');
  // A finished or cancelled recovery doesn't stop it.
  await pool.query(
    `UPDATE phone_recoveries SET cancelled_at = now() WHERE user_id = $1`,
    [ADA_USER],
  );
  await raw(pool, (q) =>
    q(
      `INSERT INTO email_recoveries (id, user_id, new_email, started_by, created_at)
       VALUES ($1, $2, 'ada.new@example.com', 'self', now())`,
      [randomUUID(), ADA_USER],
    ),
  );
  await nothingWritten(() => start(), 'RECOVERY_OPEN');
  await pool.query(
    `UPDATE email_recoveries SET completed_at = now() WHERE user_id = $1`,
    [ADA_USER],
  );

  // One of the guard's conditions (spec §5.3).
  await raw(pool, (q) =>
    q(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'REQUESTED', 'bachs',
               gen_random_uuid()::text, 'fp')`,
      [ADA],
    ),
  );
  await nothingWritten(() => start(), 'PAYOUT_IN_PROGRESS');

  // A bad reason is refused before anything is read.
  await pool.query(
    `UPDATE payouts SET status = 'FAILED' WHERE profile_id = $1`,
    [ADA],
  );
  await nothingWritten(() => start({ reason: 'short' }), 'INVALID_INPUT');
  assert.ok(await start({ staffUserId: staffId }));
});

test('a new link replaces the old one', async (t) => {
  const { database, staffId, start } = await setup(t);
  const first = await start({ now: new Date('2026-12-03T10:00:00Z') });
  const second = await start({ now: new Date('2026-12-03T11:00:00Z') });
  assert.notEqual(first.resetId, second.resetId);

  const rows = await resetsOf(database.pool);
  assert.equal(rows.length, 2);
  const [old, current] = rows;
  assert.equal(old.id, first.resetId);
  assert.equal(old.cancelled_at.toISOString(), '2026-12-03T11:00:00.000Z');
  assert.equal(old.cancel_reason, 'Replaced by a new reset link');
  assert.equal(old.cancelled_by, staffId);
  assert.notEqual(old.token_sha256, current.token_sha256);
  assert.equal(
    rows.filter((row) => !row.cancelled_at && !row.confirmed_at).length,
    1,
  );
  assert.equal(current.id, second.resetId);

  const [cancelled] = await audits(database.pool, 'account_reset.cancelled');
  assert.equal(cancelled.staff_user_id, staffId);
  assert.equal(cancelled.permission, 'accounts.reset');
  assert.equal(cancelled.subject_type, 'profile');
  assert.equal(cancelled.subject_id, ADA);
  assert.equal(auditChange(cancelled.reason).resetId, first.resetId);
  assert.equal((await mails(database.pool)).length, 2);
});

test('staff cancel', async (t) => {
  const { database, staffId, start } = await setup(t);
  const { resetId } = await start();
  const reason = 'Started on the wrong page by mistake';
  await cancelAccountReset(database.db, {
    resetId,
    staffUserId: staffId,
    reason,
  });

  const [row] = await resetsOf(database.pool);
  assert.ok(row.cancelled_at);
  assert.equal(row.cancel_reason, reason);
  assert.equal(row.cancelled_by, staffId);
  const [audit] = await audits(database.pool, 'account_reset.cancelled');
  assert.equal(audit.staff_user_id, staffId);
  assert.equal(audit.permission, 'accounts.reset');
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, ADA);
  assert.ok(audit.reason.startsWith(reason));
  assert.equal(auditChange(audit.reason).resetId, resetId);

  await rejects(
    cancelAccountReset(database.db, { resetId, staffUserId: staffId, reason }),
    'INVALID_INPUT',
  );
  await rejects(
    cancelAccountReset(database.db, {
      resetId: randomUUID(),
      staffUserId: staffId,
      reason,
    }),
    'INVALID_INPUT',
  );
  // A link that has lapsed is no longer open.
  const lapsed = await start({ now: new Date(Date.now() - 25 * 3600_000) });
  await rejects(
    cancelAccountReset(database.db, {
      resetId: lapsed.resetId,
      staffUserId: staffId,
      reason,
    }),
    'INVALID_INPUT',
  );
  assert.equal(
    (await audits(database.pool, 'account_reset.cancelled')).length,
    1,
  );
});

test('the card', async (t) => {
  const { database, start } = await setup(t);
  assert.deepEqual(await openAccountResetFor(database.db, ADA), {
    paymentSetup: 'clear',
    open: null,
  });

  const now = new Date();
  const started = await start({ now });
  assert.deepEqual(await openAccountResetFor(database.db, ADA, now), {
    paymentSetup: 'clear',
    open: {
      resetId: started.resetId,
      maskedEmail: maskEmail(ADA_EMAIL),
      requestedBy: maskEmail('ops.lead@example.com'),
      createdAt: now.toISOString(),
      expiresAt: started.expiresAt.toISOString(),
      lastRefusal: null,
    },
  });

  // A refused confirm (Task 9) records its code; placed directly here.
  await database.pool.query(
    `UPDATE account_resets SET last_refusal = 'HAS_BALANCE' WHERE id = $1`,
    [started.resetId],
  );
  // The payment line is read now, not when the link went out.
  await paymentAccount(database.pool, { used: true });
  const card = await openAccountResetFor(database.db, ADA, now);
  assert.equal(card.open.lastRefusal, 'HAS_BALANCE');
  assert.equal(card.paymentSetup, 'keep');

  // Past its expiry, nothing is open.
  assert.equal(
    (
      await openAccountResetFor(
        database.db,
        ADA,
        new Date(started.expiresAt.getTime() + 1),
      )
    ).open,
    null,
  );
});

test('the token is never stored or logged in the clear', async (t) => {
  const { database, staffId, start } = await setup(t);
  await start();
  await start();
  await cancelAccountReset(database.db, {
    resetId: (await resetsOf(database.pool)).at(-1).id,
    staffUserId: staffId,
    reason: 'Sent before she was ready for it',
  });
  const tokens = (await mails(database.pool)).map(
    (mail) => JSON.parse(openSecret(sealing.key, mail.data_sealed)).token,
  );
  assert.equal(tokens.length, 2);

  const dump = async (query) =>
    JSON.stringify((await database.pool.query(query)).rows);
  const stored = [
    await dump('SELECT * FROM account_resets'),
    await dump('SELECT * FROM audit_events'),
    await dump(
      `SELECT to_jsonb(m) - 'data_sealed' AS row FROM mail_messages m`,
    ),
  ].join('\n');
  for (const token of tokens) assert.ok(!stored.includes(token));
});

// Races (review I-1): the profile row lock serialises everything that writes a page's resets. A
// second client holds Ada's profile row while both calls start, so both queue on the same lock,
// then lets go. Each race runs ROUNDS times.

const ROUNDS = 10;

/** Holds Ada's profile row until `release`; `waiting(n)` resolves once n backends wait on a lock. */
async function holdProfile(pool) {
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query('SELECT id FROM profiles WHERE id = $1 FOR UPDATE', [ADA]);
  return {
    async waiting(count) {
      // Without the lock under test a call may never wait here, so this gives up after 1 s.
      for (let tries = 0; tries < 50; tries++) {
        const { rows } = await pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    },
    async release() {
      await client.query('COMMIT');
      client.release();
    },
  };
}

/** Every cancelled reset has exactly one cancel audit, and exactly one reset is open. */
async function consistent(pool) {
  const rows = await resetsOf(pool);
  assert.equal(rows.filter((row) => !row.cancelled_at).length, 1);
  const cancels = (await audits(pool, 'account_reset.cancelled')).map(
    (audit) => auditChange(audit.reason).resetId,
  );
  assert.deepEqual(
    [...cancels].sort(),
    rows
      .filter((row) => row.cancelled_at)
      .map((row) => row.id)
      .sort(),
  );
  return rows;
}

test('two starts at once: one link stays open, the other is replaced', async (t) => {
  const { database, start } = await setup(t);
  for (let round = 0; round < ROUNDS; round++) {
    const hold = await holdProfile(database.pool);
    const racing = Promise.allSettled([start(), start()]);
    await hold.waiting(2);
    await hold.release();
    const results = await racing;
    for (const result of results)
      assert.equal(
        result.status,
        'fulfilled',
        String(result.reason?.code ?? result.reason),
      );
    const rows = await consistent(database.pool);
    assert.equal(rows.length, 2 * (round + 1));
    for (const row of rows.filter((row) => row.cancelled_at))
      assert.equal(row.cancel_reason, 'Replaced by a new reset link');
  }
  assert.equal(
    (await audits(database.pool, 'account_reset.requested')).length,
    2 * ROUNDS,
  );
});

test('a start racing a cancel: one wins, nothing is cancelled twice', async (t) => {
  const { database, staffId, start } = await setup(t);
  const reason = 'Started on the wrong page by mistake';
  for (let round = 0; round < ROUNDS; round++) {
    // Alternate rounds queue the start first, then the cancel first, behind the held profile row.
    const startFirst = round % 2 === 0;
    const old = await start();
    const hold = await holdProfile(database.pool);
    const cancel = () =>
      cancelAccountReset(database.db, {
        resetId: old.resetId,
        staffUserId: staffId,
        reason,
      });
    const first = startFirst ? start() : cancel();
    first.catch(() => {});
    await hold.waiting(1);
    const second = startFirst ? cancel() : start();
    second.catch(() => {});
    await hold.waiting(2);
    await hold.release();
    const [started, cancelled] = await Promise.allSettled(
      startFirst ? [first, second] : [second, first],
    );
    assert.equal(
      started.status,
      'fulfilled',
      String(started.reason?.code ?? started.reason),
    );
    const rows = await consistent(database.pool);
    const oldRow = rows.find((row) => row.id === old.resetId);
    if (startFirst) {
      // The start replaced it; the cancel then found it no longer open.
      assert.equal(cancelled.status, 'rejected');
      assert.equal(cancelled.reason.code, 'INVALID_INPUT');
      assert.equal(oldRow.cancel_reason, 'Replaced by a new reset link');
    } else {
      // The cancel went first; the start found nothing open to replace.
      assert.equal(
        cancelled.status,
        'fulfilled',
        String(cancelled.reason?.code ?? cancelled.reason),
      );
      assert.equal(oldRow.cancel_reason, reason);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Task 9: the person previews, confirms or declines (spec §5.4, §5.5).

const TOBI_USER = DEMO_PROFILES[1].userId;

/** An in-memory stand-in for the R2 store. */
function memoryStore() {
  const objects = new Map();
  return {
    endpoint: 'memory://',
    objects,
    async put(key, webp) {
      objects.set(key, Buffer.from(webp));
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async remove(key) {
      objects.delete(key);
    },
  };
}

const webp = (label) => Buffer.from(`RIFF0000WEBPVP8 ${label}`);

/** The link a start emailed, read back from its sealed mail. */
async function tokenOf(pool, resetId) {
  const {
    rows: [mail],
  } = await pool.query(
    `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${resetId}`],
  );
  return JSON.parse(openSecret(sealing.key, mail.data_sealed)).token;
}

/** `setup` plus the person's side: begin (start and read the link), preview, confirm, decline. */
async function personSetup(t) {
  const context = await setup(t);
  const { database, start } = context;
  const begin = async (input = {}) => {
    const started = await start(input);
    return { ...started, token: await tokenOf(database.pool, started.resetId) };
  };
  const as =
    (fn) =>
    (token, input = {}) =>
      fn(database.db, { token, userId: ADA_USER, ...input });
  return {
    ...context,
    begin,
    preview: as(previewAccountReset),
    confirm: as((db, input) => confirmAccountReset(db, { sealing, ...input })),
    decline: as(declineAccountReset),
  };
}

/** One balanced posting: `side` on Ada's `code` account, the other side on a clearing account. */
async function post(q, code, side, amountMinor) {
  const account = async (profileId, accountCode) =>
    (
      await q(
        `INSERT INTO ledger_accounts (id, code, kind, currency, profile_id)
         VALUES (gen_random_uuid(), $1, 'liability', 'NGN', $2)
         ON CONFLICT (code, currency, profile_id, business_id, organisation_id, oauth_app_id) DO UPDATE SET code = EXCLUDED.code
         RETURNING id`,
        [accountCode, profileId],
      )
    ).rows[0].id;
  const mine = await account(ADA, code);
  const clearing = await account(null, 'provider_clearing');
  const [{ id: transactionId }] = (
    await q(
      `INSERT INTO ledger_transactions (id, operation_type, operation_key, currency)
       VALUES (gen_random_uuid(), 'payment', $1, 'NGN') RETURNING id`,
      [`test:${randomUUID()}`],
    )
  ).rows;
  const other = side === 'debit' ? 'credit' : 'debit';
  await q(
    `INSERT INTO ledger_entries (id, transaction_id, account_id, profile_id, side, amount_minor, currency)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $6, 'NGN'),
            (gen_random_uuid(), $1, $5, NULL, $7, $6, 'NGN')`,
    [transactionId, mine, ADA, side, clearing, amountMinor, other],
  );
}

/** A tip on Ada's page whose payment never went through (its attempt EXPIRED): no money, final. */
async function deadTip(database) {
  const quote = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await raw(database.pool, (q) =>
    q(`UPDATE payment_attempts SET status = 'EXPIRED' WHERE id = $1`, [
      intent.attemptId,
    ]),
  );
  return intent;
}

/** A payment account of Ada's, `acct_ada` at Bachs sandbox, ONBOARDING unless stated. */
async function anAccount(
  pool,
  { reference = 'acct_ada', status = 'ONBOARDING', provider = 'bachs' } = {},
) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status, charges_enabled)
     VALUES ($1, $2, $3, 'sandbox', $4, $5, $6)`,
    [id, ADA, provider, reference, status, status === 'ACTIVE'],
  );
  return id;
}

/** Ada's active bank at `provider`. */
async function aDestination(pool, provider = 'bachs') {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
            bank_name, account_last4, status, account_hash, name_digest)
     VALUES ($1, $2, $3, $4, '058', 'Test Bank', '1234', 'usable', 'hash', 'digest')`,
    [id, ADA, provider, `dest_${id}`],
  );
  return id;
}

/** Spec §4.1: what makes `acct_ada` used, each without leaving money with her or anything moving. */
const USED_SIGNALS = [
  {
    name: 'a tip charged on it',
    seed: async (database) => {
      const intent = await deadTip(database);
      await raw(database.pool, (q) =>
        q(
          `UPDATE payment_attempts SET provider = 'bachs', provider_reference = 'acct_ada:chk_1',
                  status = 'VERIFIED_SUCCEEDED' WHERE id = $1`,
          [intent.attemptId],
        ),
      );
    },
  },
  {
    name: 'a withdrawal from it',
    seed: ({ pool }) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
                  idempotency_key, request_fingerprint, account_reference)
           VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'FAILED', 'bachs',
                   gen_random_uuid()::text, 'fp', 'acct_ada')`,
          [ADA],
        ),
      ),
  },
  {
    name: 'a You collect transfer paid to it',
    seed: ({ pool }) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider,
                  environment, amount_minor, currency, status, idempotency_key, sent_at, paid_at)
           VALUES (gen_random_uuid(), 'share', $1::uuid, $2, 'acct_ada', 'bachs', 'sandbox', 1000,
                   'NGN', 'paid', 'tipme-collect-' || $1::text, now(), now())`,
          [randomUUID(), ADA],
        ),
      ),
  },
  {
    name: 'a fee top-up to it',
    seed: ({ pool }) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO provider_fee_credits (account_reference, provider, currency, amount_minor,
                  transfer_reference, payout_id)
           VALUES ('acct_ada', 'bachs', 'NGN', 5000, $1, gen_random_uuid())`,
          [`trf_${randomUUID()}`],
        ),
      ),
  },
  {
    name: 'a Pro month paid from it',
    seed: ({ pool }) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency,
                  status, idempotency_key, fingerprint, account_reference)
           VALUES (gen_random_uuid(), $1, 'balance', gen_random_uuid(), 500000, 'NGN', 'PAID',
                   'key', 'fp', 'acct_ada')`,
          [ADA],
        ),
      ),
  },
  {
    name: 'a business-share transfer from it',
    seed: ({ pool }) =>
      raw(pool, (q) =>
        q(
          `INSERT INTO share_transfers (id, tip_id, kind, business_id, profile_id, currency,
                  amount_minor, status, provider, reversal_transaction_id)
           VALUES (gen_random_uuid(), gen_random_uuid(), 'recover', gen_random_uuid(), $1, 'NGN',
                   1000, 'done', 'bachs', gen_random_uuid())`,
          [ADA],
        ),
      ),
  },
  {
    name: 'a payment event on it that matched nothing',
    seed: async ({ db }) =>
      assert.equal(
        await recordUnmatchedEvent(db, {
          provider: 'bachs',
          providerEventId: `evt_${randomUUID()}`,
          eventType: 'collection.succeeded',
          payload: {
            eventId: 'evt',
            kind: 'payment',
            eventType: 'collection.succeeded',
            accountReference: 'acct_ada',
            providerReference: 'acct_ada:chk_9',
            operationReference: null,
            status: 'pending',
          },
          reason: 'unknown_attempt',
        }),
        'stored',
      ),
  },
];

const PAYMENT_COLUMNS = `collection_mode, collect_verified_at, collect_legal_name,
  collect_partner_name_digest, collect_name_recheck_at`;

/** Ada's payment setup as rows of text: her accounts, her banks and the profile's payment columns. */
async function paymentSetupOf(pool) {
  const text = async (query) =>
    (await pool.query(query, [ADA])).rows.map((row) => JSON.stringify(row));
  return {
    accounts: await text(
      `SELECT row_to_json(a) AS r FROM payment_accounts a WHERE profile_id = $1 ORDER BY id`,
    ),
    destinations: await text(
      `SELECT row_to_json(d) AS r FROM payout_destinations d WHERE profile_id = $1 ORDER BY id`,
    ),
    profile: await text(
      `SELECT ${PAYMENT_COLUMNS} FROM profiles WHERE id = $1`,
    ),
  };
}

/** Everything a reset keeps (spec §3.1, rulings P-5 and P-7), as text, whole tables. */
const KEPT_TABLES = [
  // A reset is no way to shed a withdrawal PIN, its lock or its 24 hours (ADR-0017).
  'withdrawal_pins',
  'users',
  'sessions',
  'staff',
  'staff_permission_overrides',
  'businesses',
  'business_locations',
  'business_members',
  'business_managers',
  'business_shifts',
  'table_cards',
  'table_assignments',
  'pro_periods',
  'pro_purchases',
  'pro_auto_renew',
  'store_subscriptions',
  'store_payments',
  // The phone is the person's, and so are its choices (ADR-0020).
  'phones',
  'phone_alerts',
  'tips',
  'tip_messages',
  'payment_intents',
  'payment_attempts',
  'payouts',
  'payout_items',
  'ledger_accounts',
  'ledger_transactions',
  'ledger_entries',
  'tip_refunds',
  'disputes',
  'collect_transfers',
  'share_transfers',
  'share_holdbacks',
  'provider_fee_credits',
  'provider_events',
  'notifications',
  'support_requests',
  'handle_aliases',
  'handle_holds',
  'handle_take_backs',
  'analytics_events',
  'analytics_daily',
  'moments',
  'weekly_reports',
  'profile_reports',
  'message_flags',
  'mail_preferences',
  'changelog_reads',
  'reward_grants',
  'fee_free_credits',
  'fee_waivers',
  'fee_waiver_account_notices',
  'giving_organisations',
  'giving_admins',
  'giving_branches',
  'giving_categories',
  'giving_invitations',
  'giving_verifications',
  'giving_gifts',
];

/** The profile columns a reset clears (spec §3.2); every other column is kept. */
const CLEARED_COLUMNS = [
  'display_name',
  'role',
  'bio',
  'craft',
  'note',
  'avatar_path',
  'cover_design',
  'cover_colour',
  'cover_animation',
  'cover_motion',
  'cover_path',
  'links',
  'socials',
  'thanks_line',
  'thanks_style',
  'thanks_signed',
  'tip_presets_minor',
  'min_tip_minor',
  'tip_start_minor',
  'bio_public',
  'socials_public',
  'phone_public',
  'email_public',
  'qr_style',
  'qr_code_colour',
  'qr_card_colour',
  'qr_show_handle',
  'page_state',
];

async function keptSnapshot(pool) {
  const snapshot = {};
  for (const table of KEPT_TABLES)
    snapshot[table] = (
      await pool.query(
        `SELECT coalesce(string_agg(row_to_json(t)::text, E'\\n' ORDER BY row_to_json(t)::text), '')
                AS rows FROM ${table} t`,
      )
    ).rows[0].rows;
  snapshot.profiles = (
    await pool.query(
      `SELECT (to_jsonb(p) - $1::text[])::text AS row FROM profiles p ORDER BY id`,
      [CLEARED_COLUMNS],
    )
  ).rows.map((row) => row.row);
  return snapshot;
}

const doneMails = async (pool) =>
  (
    await pool.query(
      `SELECT * FROM mail_messages WHERE type = 'account_reset_done' ORDER BY created_at`,
    )
  ).rows;

test('confirm clears the page', async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { db, pool } = database;
  const store = memoryStore();
  const rows = (query, params) => pool.query(query, params).then((r) => r.rows);

  await rows(
    `UPDATE profiles SET plan = 'pro', bio = 'Barista at Yaba', role = 'Barista', craft = 'Coffee',
            note = 'Thank you!', links = $2::jsonb, socials = $3::jsonb,
            cover_design = 'dark', cover_colour = 'ocean', cover_animation = 'drift',
            cover_motion = 'loop', thanks_line = 'You made my day', thanks_style = 'night',
            thanks_signed = true, tip_presets_minor = '{100000,200000,500000}',
            min_tip_minor = 100000, tip_start_minor = 200000, bio_public = false,
            socials_public = false, phone_public = true, email_public = true, qr_style = 'black',
            qr_code_colour = 'purple', qr_card_colour = 'black', qr_show_handle = false,
            page_state = 'live'
      WHERE id = $1`,
    [
      ADA,
      JSON.stringify([{ url: 'https://example.com/menu', label: 'Menu' }]),
      JSON.stringify({ instagram: 'ada.brews' }),
    ],
  );
  await setAvatar(db, ADA_USER, webp('avatar'), store);
  await setCover(db, ADA_USER, webp('cover'), store, [
    { width: 640, webp: webp('cover-640') },
  ]);
  const tip = await deadTip(database);
  const [{ id: campaignId }] = await rows(
    `INSERT INTO campaigns (id, profile_id, name, slug)
     VALUES (gen_random_uuid(), $1, 'Rent', 'rent') RETURNING id`,
    [ADA],
  );
  await rows(
    `INSERT INTO tip_campaigns (tip_id, campaign_id) VALUES ($1, $2)`,
    [tip.tipId, campaignId],
  );
  await rows(
    `INSERT INTO monthly_recaps (id, profile_id, month, data)
     VALUES (gen_random_uuid(), $1, '2026-10', '{}')`,
    [ADA],
  );
  const [{ id: supporterId }] = await rows(
    `INSERT INTO supporters (id, profile_id, key_hash, label, first_at, last_at)
     VALUES (gen_random_uuid(), $1, $2, 'Tobi', now(), now()) RETURNING id`,
    [ADA, Buffer.alloc(32, 1)],
  );
  await rows(
    `INSERT INTO tip_supporters (tip_id, supporter_id) VALUES ($1, $2)`,
    [tip.tipId, supporterId],
  );
  await rows(
    `INSERT INTO page_studios (profile_id, draft, rev) VALUES ($1, '{"v":2,"blocks":[]}', 1)`,
    [ADA],
  );
  const imageId = randomUUID();
  await rows(
    `INSERT INTO studio_images (id, profile_id, width, height) VALUES ($1, $2, 1200, 800)`,
    [imageId, ADA],
  );
  const studioKey = `studio/${ADA}/${imageId}/master.webp`;
  await rows(
    `INSERT INTO studio_image_files (image_id, name, size, object_key) VALUES ($1, 'master', 10, $2)`,
    [imageId, studioKey],
  );
  await store.put(studioKey, webp('studio'));
  assert.equal(
    store.objects.size,
    4,
    'avatar, cover, rendition and studio photo',
  );
  const [versions] = await rows(
    `SELECT avatar_version, cover_version FROM profiles WHERE id = $1`,
    [ADA],
  );
  assert.ok(versions.avatar_version > 0 && versions.cover_version > 0);

  const { token } = await begin();
  const now = new Date();
  const result = await confirm(token, { photos: store, now });
  assert.equal(result.state, 'done');
  assert.equal(result.handle, 'ada');
  assert.equal(result.archived, false);
  assert.equal(result.paymentSetup, 'clear');
  assert.equal(result.photoKeys.length, 4);
  assert.equal(store.objects.size, 0, "the page's photos left the store");

  const [page] = await rows(
    `SELECT handle, ${CLEARED_COLUMNS.join(', ')}, avatar_version, cover_version
       FROM profiles WHERE id = $1`,
    [ADA],
  );
  assert.deepEqual(page, {
    handle: 'ada',
    display_name: 'ada',
    role: null,
    bio: null,
    craft: null,
    note: null,
    avatar_path: null,
    cover_design: null,
    cover_colour: null,
    cover_animation: null,
    cover_motion: null,
    cover_path: null,
    links: [],
    socials: {},
    thanks_line: null,
    thanks_style: null,
    thanks_signed: false,
    tip_presets_minor: null,
    min_tip_minor: null,
    tip_start_minor: null,
    bio_public: true,
    socials_public: true,
    phone_public: false,
    email_public: false,
    qr_style: 'purple',
    qr_code_colour: null,
    qr_card_colour: null,
    qr_show_handle: true,
    page_state: 'not_live',
    avatar_version: versions.avatar_version,
    cover_version: versions.cover_version,
  });
  for (const [table, column, id] of [
    ['supporters', 'profile_id', ADA],
    ['tip_supporters', 'supporter_id', supporterId],
    ['tip_campaigns', 'campaign_id', campaignId],
    ['campaigns', 'profile_id', ADA],
    ['monthly_recaps', 'profile_id', ADA],
    ['profile_avatars', 'profile_id', ADA],
    ['profile_covers', 'profile_id', ADA],
    ['profile_cover_renditions', 'profile_id', ADA],
    ['page_studios', 'profile_id', ADA],
    ['studio_images', 'profile_id', ADA],
  ])
    assert.equal(
      (await rows(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id])).length,
      0,
      table,
    );
  // The tip itself stays.
  assert.equal(
    (await rows(`SELECT 1 FROM tips WHERE id = $1`, [tip.tipId])).length,
    1,
  );
});

test('confirm keeps the account, the money history and everything else', async (t) => {
  const { database, begin, confirm, staffId } = await personSetup(t);
  const { pool } = database;
  await pool.query(`UPDATE profiles SET collection_mode = NULL WHERE id = $1`, [
    ADA,
  ]);

  // A session, a notification, a support request, an old name, a held name and page views.
  await pool.query(
    `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '30 days')`,
    [ADA_USER, sha256(randomUUID())],
  );
  await pool.query(
    `INSERT INTO notifications (id, user_id, kind, title, body)
     VALUES (gen_random_uuid(), $1, 'tip', 'A tip', 'Someone tipped you')`,
    [ADA_USER],
  );
  await sendSupportRequest(database.db, {
    userId: ADA_USER,
    topic: 'tip',
    body: 'Please reset my page',
  });
  await pool.query(
    `INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ('ada-old', $1)`,
    [ADA],
  );
  await pool.query(
    `INSERT INTO handle_holds (handle_lower, until) VALUES ('ada-held', now() + interval '1 day')`,
  );
  await pool.query(
    `INSERT INTO analytics_events (id, at_minute, name) VALUES (gen_random_uuid(),
            date_trunc('minute', now()), 'page_view')`,
  );
  await pool.query(
    `INSERT INTO analytics_daily (date, metric, value) VALUES (current_date, 'page_views', 3)`,
  );
  // Pro, carried over, with its saved card.
  await pool.query(
    `INSERT INTO pro_periods (id, profile_id, starts_at, ends_at, grace_ends_at, status, paid_by,
            amount_minor, currency)
     VALUES (gen_random_uuid(), $1, now() - interval '1 day', now() + interval '29 days',
             now() + interval '32 days', 'ACTIVE', 'card', 500000, 'NGN')`,
    [ADA],
  );
  await raw(pool, (q) =>
    q(
      `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency,
              status, idempotency_key, fingerprint)
       VALUES (gen_random_uuid(), $1, 'card', gen_random_uuid(), 500000, 'NGN', 'PAID', 'key', 'fp')`,
      [ADA],
    ),
  );
  await pool.query(
    `INSERT INTO pro_auto_renew (profile_id, provider, enabled) VALUES ($1, 'bachs', true)`,
    [ADA],
  );
  // Money history: a tip with its message, postings that net to zero, a failed withdrawal, a
  // settled dispute, a paid You collect share and a finished business-share transfer.
  const tip = await deadTip(database);
  await pool.query(
    `INSERT INTO tip_messages (tip_id, body) VALUES ($1, 'Thank you!')`,
    [tip.tipId],
  );
  await raw(pool, async (q) => {
    await post(q, 'recipient_payable', 'credit', 1000);
    await post(q, 'recipient_payable', 'debit', 1000);
    await q(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'FAILED', 'bachs', gen_random_uuid()::text, 'fp')`,
      [ADA],
    );
    await q(
      `INSERT INTO disputes (id, provider, partner_dispute_id, tip_id, amount_minor, currency,
              status, held_minor, last_event_at, decided_at, settled_at)
       VALUES (gen_random_uuid(), 'mock', $1, $2, 1000, 'NGN', 'won', 0, now(), now(), now())`,
      [`dsp_${randomUUID()}`, tip.tipId],
    );
    await q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider,
              environment, amount_minor, currency, status, idempotency_key, sent_at, paid_at)
       VALUES (gen_random_uuid(), 'share', $1::uuid, $2::uuid, $2::text, 'mock', 'sandbox', 1000, 'NGN',
               'paid', 'tipme-collect-' || $1::text, now(), now())`,
      [tip.tipId, ADA],
    );
    await q(
      `INSERT INTO share_transfers (id, tip_id, kind, business_id, profile_id, currency,
              amount_minor, status, provider, reversal_transaction_id)
       VALUES (gen_random_uuid(), gen_random_uuid(), 'recover', gen_random_uuid(), $1, 'NGN',
               1000, 'done', 'mock', gen_random_uuid())`,
      [ADA],
    );
  });
  // Her business, her Giving organisation (P-5) and her fee waiver (P-7).
  await seedBusiness(database);
  await seedOrganisation(pool, { ownerId: ADA_USER });
  const waiverId = await waiveFee(database, {
    scope: 'account',
    kind: 'individual',
    profileId: ADA,
  });
  await pool.query(
    `INSERT INTO fee_waiver_account_notices (id, rule_id, kind, profile_id)
     VALUES (gen_random_uuid(), $1, 'ended', $2)`,
    [waiverId, ADA],
  );
  await pool.query(
    `INSERT INTO withdrawal_pins (user_id, pin_hash, version, failures, locked_at, wait_until, set_at)
     VALUES ($1, 'scrypt$15$8$1$a$b', gen_random_uuid(), 5, now(), now() + interval '1 day', now())`,
    [ADA_USER],
  );
  assert.ok(staffId);

  const { token } = await begin();
  const before = await keptSnapshot(pool);
  for (const table of [
    'withdrawal_pins',
    'sessions',
    'tips',
    'tip_messages',
    'pro_periods',
    'giving_organisations',
  ])
    assert.notEqual(before[table], '', `${table} is seeded`);
  const result = await confirm(token);
  assert.equal(result.state, 'done', result.refusal);
  const after = await keptSnapshot(pool);
  for (const key of Object.keys(before))
    assert.deepEqual(after[key], before[key], key);
});

test('a used payment setup is kept as it is', async (t) => {
  for (const signal of USED_SIGNALS)
    await t.test(signal.name, async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { pool } = database;
      await anAccount(pool, { status: 'ACTIVE' });
      await aDestination(pool);
      await pool.query(
        `UPDATE profiles SET collection_mode = 'direct', collect_verified_at = now(),
                collect_legal_name = 'Ada Obi', collect_partner_name_digest = 'digest'
          WHERE id = $1`,
        [ADA],
      );
      await signal.seed(database);
      const before = await paymentSetupOf(pool);
      const { token } = await begin();
      const result = await confirm(token);
      assert.equal(result.state, 'done', result.refusal);
      assert.equal(result.paymentSetup, 'keep');
      assert.equal(result.archived, false);
      assert.deepEqual(await paymentSetupOf(pool), before);
      assert.equal(await database.count('payment_account_archive'), 0);
    });
});

test('collection mode after a reset', async (t) => {
  const cases = [
    { mode: 'collect', used: false, expected: 'collect' },
    { mode: 'collect', used: true, expected: 'collect' },
    { mode: 'direct', used: false, expected: null },
    { mode: null, used: false, expected: null },
    { mode: 'direct', used: true, expected: 'direct' },
  ];
  for (const each of cases)
    await t.test(
      `${each.mode} with a ${each.used ? 'used' : 'never-used'} account → ${each.expected}`,
      async (t) => {
        const { database, begin, confirm } = await personSetup(t);
        const { pool } = database;
        await anAccount(pool);
        if (each.used) await USED_SIGNALS[1].seed(database);
        await pool.query(
          `UPDATE profiles SET collection_mode = $2 WHERE id = $1`,
          [ADA, each.mode],
        );
        const { token } = await begin();
        const result = await confirm(token);
        assert.equal(result.state, 'done', result.refusal);
        assert.equal(result.archived, !each.used);
        const [{ collection_mode }] = (
          await pool.query(
            `SELECT collection_mode FROM profiles WHERE id = $1`,
            [ADA],
          )
        ).rows;
        assert.equal(collection_mode, each.expected);
      },
    );
});

test('a direct page with no payment accounts goes to undecided', async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { pool } = database;
  assert.equal(await database.count('payment_accounts'), 0);
  await pool.query(
    `UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`,
    [ADA],
  );
  const { token } = await begin();
  const result = await confirm(token);
  assert.equal(result.state, 'done', result.refusal);
  assert.equal(result.archived, false);
  const [{ collection_mode }] = (
    await pool.query(`SELECT collection_mode FROM profiles WHERE id = $1`, [
      ADA,
    ])
  ).rows;
  assert.equal(collection_mode, null);
});

test('the You collect legal name after a reset', async (t) => {
  await t.test(
    'verified, never-used account: the name stays locked and is checked again',
    async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { db, pool } = database;
      const verifiedAt = new Date('2026-11-01T09:00:00.000Z');
      await anAccount(pool, { status: 'ACTIVE' });
      await aDestination(pool);
      await pool.query(
        `UPDATE profiles SET collection_mode = 'collect', collect_verified_at = $2,
                collect_legal_name = 'Ada Obi', collect_partner_name_digest = 'digest'
          WHERE id = $1`,
        [ADA, verifiedAt],
      );
      const { token } = await begin();
      const now = new Date();
      const result = await confirm(token, { now });
      assert.equal(result.state, 'done', result.refusal);
      assert.equal(result.archived, true);
      const [page] = (
        await pool.query(
          `SELECT ${PAYMENT_COLUMNS} FROM profiles WHERE id = $1`,
          [ADA],
        )
      ).rows;
      assert.deepEqual(page, {
        collection_mode: 'collect',
        collect_verified_at: verifiedAt,
        collect_legal_name: 'Ada Obi',
        collect_partner_name_digest: null,
        collect_name_recheck_at: now,
      });

      // A collect tip lands after the reset (spec §4.5) and she adds a new account and bank: her
      // share still waits, because the partner hasn't checked the new bank against the name.
      await anAccount(pool, { reference: 'acct_ada_new', status: 'ACTIVE' });
      await aDestination(pool);
      await raw(pool, (q) =>
        q(
          `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, provider, environment,
                  amount_minor, currency, status, idempotency_key)
           VALUES (gen_random_uuid(), 'share', $1::uuid, $2, 'bachs', 'sandbox', 1000, 'NGN',
                   'waiting', 'tipme-collect-' || $1::text)`,
          [randomUUID(), ADA],
        ),
      );
      const later = new Date(now.getTime() + 1000);
      assert.equal(
        await releaseWaitingTransfers(db, { profileId: ADA, now: later }),
        0,
      );
      // Once the check clears, the same share goes: the recheck was what held it.
      await pool.query(
        `UPDATE profiles SET collect_name_recheck_at = NULL WHERE id = $1`,
        [ADA],
      );
      assert.equal(
        await releaseWaitingTransfers(db, { profileId: ADA, now: later }),
        1,
      );
    },
  );

  await t.test(
    'unverified, never-used account: nothing to check again',
    async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { pool } = database;
      await anAccount(pool);
      await pool.query(
        `UPDATE profiles SET collection_mode = 'collect', collect_partner_name_digest = 'digest'
        WHERE id = $1`,
        [ADA],
      );
      const { token } = await begin();
      const result = await confirm(token);
      assert.equal(result.state, 'done', result.refusal);
      assert.equal(result.archived, true);
      const [page] = (
        await pool.query(
          `SELECT ${PAYMENT_COLUMNS} FROM profiles WHERE id = $1`,
          [ADA],
        )
      ).rows;
      assert.deepEqual(page, {
        collection_mode: 'collect',
        collect_verified_at: null,
        collect_legal_name: null,
        collect_partner_name_digest: null,
        collect_name_recheck_at: null,
      });
    },
  );
});

async function openReview(t) {
  const setup = await personSetup(t);
  const { db, pool } = setup.database;
  const legal = { first: 'Grace', last: 'Nwosu' };
  await anAccount(pool);
  await pool.query(
    `UPDATE profiles SET collection_mode = 'collect', collect_legal_name = $2 WHERE id = $1`,
    [ADA, JSON.stringify(legal)],
  );
  await setPayoutDestination(db, {
    sealing,
    profileId: ADA,
    provider: 'bachs',
    destinationRef: 'dest_ada_review',
    bankCode: '058',
    bankName: 'Guaranty Trust Bank',
    last4: '6789',
    status: 'usable',
    accountHash: createHash('sha256').update('0123456789').digest('hex'),
    nameDigest: legalNameDigest(legal),
    nameCheck: 'review',
    nameReview: {
      outcome: 'partial',
      legalNameDigest: legalNameDigest(legal),
      bankAccountName: 'GRACE ADEYEMI',
    },
  });
  const [open] = (
    await pool.query(
      `SELECT id, issue_id FROM collect_bank_name_reviews WHERE status = 'open'`,
    )
  ).rows;
  assert.ok(open, 'the review is open before the reset');
  return { ...setup, open };
}

test("a reset closes an open bank-name review and wipes the bank's name", async (t) => {
  const { database, begin, confirm, open } = await openReview(t);
  const { pool } = database;

  const { token } = await begin();
  const result = await confirm(token);
  assert.equal(result.state, 'done', result.refusal);

  const [review] = (
    await pool.query(
      `SELECT status, bank_name_sealed FROM collect_bank_name_reviews WHERE id = $1`,
      [open.id],
    )
  ).rows;
  assert.equal(review.status, 'superseded');
  assert.equal(review.bank_name_sealed, null);
  const [issue] = (
    await pool.query(`SELECT status FROM issues WHERE id = $1`, [open.issue_id])
  ).rows;
  assert.equal(issue.status, 'resolved');
  // The note staff read says a reset replaced the bank, not a newer bank save.
  const [audit] = (
    await pool.query(
      `SELECT reason FROM audit_events WHERE action = 'issue.auto_resolved' AND subject_id = $1`,
      [open.issue_id],
    )
  ).rows;
  assert.match(audit.reason, /account reset replaced the bank/);
  const holds = (
    await pool.query(
      `SELECT released_at FROM withdrawal_holds WHERE issue_id = $1 AND reason = 'bank_name'`,
      [open.issue_id],
    )
  ).rows;
  assert.equal(holds.length, 1);
  assert.notEqual(holds[0].released_at, null);
});

test('a reset that keeps the bank leaves its open bank-name review and hold', async (t) => {
  const { database, begin, confirm, open } = await openReview(t);
  const { pool } = database;
  // A withdrawal from the account makes it used: the reset keeps it, and so its bank.
  await USED_SIGNALS[1].seed(database);
  const { token } = await begin();
  const result = await confirm(token);
  assert.equal(result.state, 'done', result.refusal);
  assert.equal(result.archived, false);

  const [review] = (
    await pool.query(
      `SELECT status, bank_name_sealed FROM collect_bank_name_reviews WHERE id = $1`,
      [open.id],
    )
  ).rows;
  assert.equal(review.status, 'open');
  assert.notEqual(review.bank_name_sealed, null);
  const [issue] = (
    await pool.query(`SELECT status FROM issues WHERE id = $1`, [open.issue_id])
  ).rows;
  assert.equal(issue.status, 'open');
  const holds = (
    await pool.query(
      `SELECT released_at FROM withdrawal_holds WHERE issue_id = $1 AND reason = 'bank_name'`,
      [open.issue_id],
    )
  ).rows;
  assert.equal(holds.length, 1);
  assert.equal(holds[0].released_at, null);
});

test('a reset that archives another bank leaves the open review of a kept bank and its hold', async (t) => {
  const { database, begin, confirm, open } = await openReview(t);
  const { pool } = database;
  // The reviewed bank's account is used, so the reset keeps it; a second provider's account was
  // never used, so the reset archives it and replaces its bank (final review M2).
  await USED_SIGNALS[1].seed(database);
  await anAccount(pool, { reference: 'acct_ada_b', provider: 'mock' });
  await aDestination(pool, 'mock');
  const { token } = await begin();
  const result = await confirm(token);
  assert.equal(result.state, 'done', result.refusal);

  const [other] = (
    await pool.query(
      `SELECT replaced_at FROM payout_destinations WHERE provider = 'mock'`,
    )
  ).rows;
  assert.notEqual(
    other.replaced_at,
    null,
    'the other provider bank was replaced',
  );
  const [kept] = (
    await pool.query(
      `SELECT replaced_at, name_check FROM payout_destinations WHERE destination_reference = 'dest_ada_review'`,
    )
  ).rows;
  assert.equal(kept.replaced_at, null);
  assert.equal(kept.name_check, 'review');
  const [review] = (
    await pool.query(
      `SELECT status, bank_name_sealed FROM collect_bank_name_reviews WHERE id = $1`,
      [open.id],
    )
  ).rows;
  assert.equal(review.status, 'open');
  assert.notEqual(review.bank_name_sealed, null);
  const [issue] = (
    await pool.query(`SELECT status FROM issues WHERE id = $1`, [open.issue_id])
  ).rows;
  assert.equal(issue.status, 'open');
  const holds = (
    await pool.query(
      `SELECT released_at FROM withdrawal_holds WHERE issue_id = $1 AND reason = 'bank_name'`,
      [open.issue_id],
    )
  ).rows;
  assert.equal(holds.length, 1);
  assert.equal(holds[0].released_at, null);
});

test("confirm expires the page's open quotes", async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { db, pool } = database;
  const mine = await createQuote(db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const tobis = await createQuote(db, {
    handle: 'tobi',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const expiryOf = async (id) =>
    (await pool.query(`SELECT expires_at FROM tip_quotes WHERE id = $1`, [id]))
      .rows[0].expires_at;
  const tobiBefore = await expiryOf(tobis.quoteId);
  const now = new Date();
  assert.ok((await expiryOf(mine.quoteId)) > now);
  const { token } = await begin();
  assert.equal((await confirm(token, { now })).state, 'done');
  assert.deepEqual(await expiryOf(mine.quoteId), now);
  assert.deepEqual(await expiryOf(tobis.quoteId), tobiBefore);
});

test('after the confirm: one done email and the audit row', async (t) => {
  const { database, begin, confirm, staffId } = await personSetup(t);
  const { pool } = database;
  const accountId = await anAccount(pool);
  const destinationId = await aDestination(pool);
  const { token, resetId } = await begin();
  const now = new Date();
  const result = await confirm(token, { now });
  assert.deepEqual(
    { ...result, photoKeys: undefined },
    {
      state: 'done',
      handle: 'ada',
      photoKeys: undefined,
      archived: true,
      paymentSetup: 'clear',
      // The route clears the partner-quote cache by it (Task 14).
      profileId: ADA,
    },
  );

  const [row] = await resetsOf(pool);
  assert.equal(row.confirmed_at.toISOString(), now.toISOString());
  assert.equal(row.cancelled_at, null);
  assert.equal(row.last_refusal, null);

  const sent = await doneMails(pool);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dedupe_key, `account_reset_done.${resetId}`);
  assert.equal(sent[0].user_id, ADA_USER);
  assert.equal(openSecret(sealing.key, sent[0].to_sealed), ADA_EMAIL);
  assert.deepEqual(JSON.parse(openSecret(sealing.key, sent[0].data_sealed)), {
    handle: 'ada',
  });

  const [audit] = await audits(pool, 'account_reset.completed');
  assert.equal(audit.staff_user_id, staffId);
  assert.equal(audit.permission, 'accounts.reset');
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, ADA);
  assert.ok(audit.reason.startsWith('Confirmed by the account owner'));
  assert.deepEqual(auditChange(audit.reason), {
    resetId,
    paymentSetup: 'clear',
    archivedAccountIds: [accountId],
    replacedDestinationIds: [destinationId],
  });
  // The token stays out of every row the confirm wrote.
  const stored =
    JSON.stringify((await pool.query(`SELECT * FROM audit_events`)).rows) +
    JSON.stringify(
      (
        await pool.query(
          `SELECT to_jsonb(m) - 'data_sealed' AS r FROM mail_messages m`,
        )
      ).rows,
    );
  assert.ok(!stored.includes(token));
});

test('a refused confirm changes nothing but last_refusal', async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { pool } = database;
  await anAccount(pool);
  await aDestination(pool);
  const { token, resetId } = await begin();
  const [{ id: payoutId }] = (
    await pool.query(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'PROCESSING', 'mock',
               gen_random_uuid()::text, 'fp')
       RETURNING id`,
      [ADA],
    )
  ).rows;
  const whole = async () => ({
    kept: await keptSnapshot(pool),
    payment: await paymentSetupOf(pool),
    profile: (
      await pool.query(
        `SELECT to_jsonb(p)::text AS r FROM profiles p WHERE id = $1`,
        [ADA],
      )
    ).rows[0].r,
    archive: await database.count('payment_account_archive'),
    done: (await doneMails(pool)).length,
    completed: (await audits(pool, 'account_reset.completed')).length,
  });
  const before = await whole();

  assert.deepEqual(await confirm(token), {
    state: 'refused',
    refusal: 'PAYOUT_IN_PROGRESS',
    photoKeys: [],
    archived: false,
  });
  assert.deepEqual(await whole(), before);
  const [row] = await resetsOf(pool);
  assert.equal(row.id, resetId);
  assert.equal(row.last_refusal, 'PAYOUT_IN_PROGRESS');
  assert.equal(row.confirmed_at, null);
  assert.equal(row.cancelled_at, null);

  // The same link works once the withdrawal has arrived.
  await raw(pool, (q) =>
    q(`UPDATE payouts SET status = 'PAID' WHERE id = $1`, [payoutId]),
  );
  assert.equal((await confirm(token)).state, 'done');
});

test('money arrives between start and confirm: the confirm refuses', async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { db } = database;
  const { token } = await begin();
  const { quoteId } = await createQuote(db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(db, {
    quoteId,
    idempotencyKey: randomUUID(),
  });
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: 200000n,
    currency: 'NGN',
    providerFeeMinor: 1500n,
    signatureVerified: true,
    payload: {},
  });
  const result = await confirm(token);
  assert.equal(result.state, 'refused');
  assert.equal(result.refusal, 'HAS_BALANCE');
});

test('a never-used account stuck mid-setup refuses before anything is archived', async (t) => {
  for (const status of ['CREATING', 'UNKNOWN'])
    await t.test(status, async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { pool } = database;
      // The start refuses it too, so the account gets stuck after the link went out.
      await anAccount(pool);
      await aDestination(pool);
      const { token } = await begin();
      await pool.query(
        `UPDATE payment_accounts SET status = $2, provider_account_reference = $3
          WHERE profile_id = $1`,
        [ADA, status, status === 'CREATING' ? null : 'acct_ada'],
      );
      const before = await paymentSetupOf(pool);
      const result = await confirm(token);
      assert.equal(result.state, 'refused');
      assert.equal(result.refusal, 'PAYMENT_SETUP_IN_PROGRESS');
      assert.equal(await database.count('payment_account_archive'), 0);
      assert.deepEqual(await paymentSetupOf(pool), before);
    });
});

test('preview', async (t) => {
  const { database, begin, preview } = await personSetup(t);
  const { pool } = database;
  const { token, expiresAt } = await begin();
  assert.deepEqual(await preview(token), {
    state: 'open',
    handle: 'ada',
    expiresAt: expiresAt.toISOString(),
    paymentSetup: 'clear',
  });

  // It says why a confirm would be refused now, and writes nothing.
  await raw(pool, (q) =>
    q(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint, account_reference)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'PROCESSING', 'bachs',
               gen_random_uuid()::text, 'fp', 'acct_ada')`,
      [ADA],
    ),
  );
  await anAccount(pool);
  const tables = ['account_resets', 'mail_messages', 'audit_events'];
  const dump = async () =>
    Promise.all(
      tables.map(async (table) =>
        JSON.stringify(
          (await pool.query(`SELECT * FROM ${table} ORDER BY id`)).rows,
        ),
      ),
    );
  const before = await dump();
  assert.deepEqual(await preview(token), {
    state: 'open',
    handle: 'ada',
    expiresAt: expiresAt.toISOString(),
    paymentSetup: 'keep',
    refusal: 'PAYOUT_IN_PROGRESS',
  });
  assert.deepEqual(await dump(), before);
  assert.equal((await resetsOf(pool))[0].last_refusal, null);
});

test('the link', async (t) => {
  const refused = (code) => ({
    state: 'refused',
    refusal: code,
    photoKeys: [],
    archived: false,
  });
  const nothing = (state) => ({ state, photoKeys: [], archived: false });

  await t.test('used: invalid', async (t) => {
    const { begin, preview, confirm, decline } = await personSetup(t);
    const { token } = await begin();
    assert.equal((await confirm(token)).state, 'done');
    assert.deepEqual(await confirm(token), nothing('invalid'));
    assert.deepEqual(await preview(token), { state: 'invalid' });
    assert.deepEqual(await decline(token), { state: 'invalid' });
  });

  await t.test('unknown: invalid', async (t) => {
    const { begin, preview, confirm, decline } = await personSetup(t);
    await begin();
    const unknown = randomUUID().replaceAll('-', '').padEnd(43, 'A');
    assert.deepEqual(await confirm(unknown), nothing('invalid'));
    assert.deepEqual(await preview(unknown), { state: 'invalid' });
    assert.deepEqual(await decline(unknown), { state: 'invalid' });
  });

  await t.test('at exactly expires_at the link is expired', async (t) => {
    const { database, begin, preview, confirm, decline } = await personSetup(t);
    const { token, expiresAt } = await begin();
    const now = new Date(expiresAt.getTime());
    assert.deepEqual(await preview(token, { now }), { state: 'expired' });
    assert.deepEqual(await confirm(token, { now }), nothing('expired'));
    assert.deepEqual(await decline(token, { now }), { state: 'expired' });
    // A millisecond earlier it is still open.
    const justBefore = new Date(expiresAt.getTime() - 1);
    assert.equal((await preview(token, { now: justBefore })).state, 'open');
    const [row] = await resetsOf(database.pool);
    assert.equal(row.confirmed_at, null);
    assert.equal(row.cancelled_at, null);
  });

  await t.test('after a new link the old one is cancelled', async (t) => {
    const { begin, preview, confirm, decline } = await personSetup(t);
    const old = await begin();
    await begin();
    assert.deepEqual(await preview(old.token), { state: 'cancelled' });
    assert.deepEqual(await confirm(old.token), nothing('cancelled'));
    assert.deepEqual(await decline(old.token), { state: 'cancelled' });
  });

  await t.test('another signed-in account: invalid', async (t) => {
    const { database, begin, preview, confirm, decline } = await personSetup(t);
    const { token } = await begin();
    const asTobi = { userId: TOBI_USER };
    assert.deepEqual(await preview(token, asTobi), { state: 'invalid' });
    assert.deepEqual(await confirm(token, asTobi), nothing('invalid'));
    assert.deepEqual(await decline(token, asTobi), { state: 'invalid' });
    const [row] = await resetsOf(database.pool);
    assert.equal(row.confirmed_at, null);
    assert.equal(row.cancelled_at, null);
    assert.equal(row.last_refusal, null);
  });

  await t.test('her address changed since: invalid', async (t) => {
    const { database, begin, preview, confirm, decline } = await personSetup(t);
    const { token } = await begin();
    await database.pool.query(
      `UPDATE users SET email = 'ada.new@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA_USER],
    );
    assert.deepEqual(await preview(token), { state: 'invalid' });
    assert.deepEqual(await confirm(token), nothing('invalid'));
    assert.deepEqual(await decline(token), { state: 'invalid' });
  });

  await t.test(
    'a confirm matches the address after normalising it',
    async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { token } = await begin();
      await database.pool.query(
        `UPDATE users SET email = 'Ada@Example.com ' WHERE id = $1`,
        [ADA_USER],
      );
      const [row] = await resetsOf(database.pool);
      assert.equal(row.email, 'ada@example.com');
      assert.equal((await confirm(token)).state, 'done');
    },
  );

  await t.test('the requester lost accounts.reset: FORBIDDEN', async (t) => {
    const { database, begin, preview, confirm } = await personSetup(t);
    const { token } = await begin();
    await database.pool.query(
      `DELETE FROM role_permissions WHERE role_id = 'resetter' AND permission = 'accounts.reset'`,
    );
    assert.equal((await preview(token)).refusal, 'FORBIDDEN');
    assert.deepEqual(await confirm(token), refused('FORBIDDEN'));
    assert.equal((await resetsOf(database.pool))[0].last_refusal, 'FORBIDDEN');
  });

  await t.test('every refusal of the start refuses the confirm', async (t) => {
    const { database, staffId, begin, confirm } = await personSetup(t);
    const { pool } = database;
    const restore = () =>
      raw(pool, (q) =>
        q(
          `UPDATE profiles SET page_state = 'live', status = 'active', rehearsal_run_id = NULL
            WHERE id = $1`,
          [ADA],
        ),
      );
    const { token } = await begin();
    const refusesWith = async (code) => {
      assert.deepEqual(await confirm(token), refused(code), code);
      assert.equal((await resetsOf(pool)).at(-1).last_refusal, code);
    };

    await raw(pool, (q) =>
      q(`UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [ADA]),
    );
    await refusesWith('PROFILE_NOT_FOUND');
    await restore();

    await raw(pool, (q) =>
      q(
        `UPDATE profiles SET rehearsal_run_id = gen_random_uuid() WHERE id = $1`,
        [ADA],
      ),
    );
    await refusesWith('INVALID_INPUT');
    await restore();

    await raw(pool, (q) =>
      q(`UPDATE profiles SET status = 'suspended' WHERE id = $1`, [ADA]),
    );
    await refusesWith('PAGE_SUSPENDED');
    await restore();

    await pool.query(
      `UPDATE users SET email_verified_at = NULL WHERE id = $1`,
      [ADA_USER],
    );
    await refusesWith('EMAIL_VERIFICATION_REQUIRED');
    await pool.query(
      `UPDATE users SET email_verified_at = now() WHERE id = $1`,
      [ADA_USER],
    );

    await raw(pool, (q) =>
      q(
        `INSERT INTO phone_recoveries (id, user_id, new_phone_e164, effective_at)
         VALUES ($1, $2, '+2348000000888', now() + interval '1 day')`,
        [randomUUID(), ADA_USER],
      ),
    );
    await refusesWith('RECOVERY_OPEN');
    await pool.query(
      `UPDATE phone_recoveries SET cancelled_at = now() WHERE user_id = $1`,
      [ADA_USER],
    );

    await raw(pool, (q) =>
      q(
        `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
                idempotency_key, request_fingerprint)
         VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'REQUESTED', 'mock',
                 gen_random_uuid()::text, 'fp')`,
        [ADA],
      ),
    );
    await refusesWith('PAYOUT_IN_PROGRESS');
    await pool.query(
      `UPDATE payouts SET status = 'FAILED' WHERE profile_id = $1`,
      [ADA],
    );

    // A link Ada's own staff account sent (placed directly; the start refuses it).
    await pool.query(
      `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at)
       VALUES ($1, 'resetter', now(), now())`,
      [ADA_USER],
    );
    await pool.query(`UPDATE account_resets SET requested_by = $1`, [ADA_USER]);
    await refusesWith('CANNOT_RESET_SELF');
    await pool.query(`UPDATE account_resets SET requested_by = $1`, [staffId]);

    // Nothing was cleared along the way, and the link still works.
    assert.equal(await database.count('payment_account_archive'), 0);
    assert.equal((await doneMails(pool)).length, 0);
    assert.equal((await confirm(token)).state, 'done');
  });
});

test('decline', async (t) => {
  const { database, begin, decline, confirm, preview } = await personSetup(t);
  const { pool } = database;
  const { token, resetId } = await begin();
  const now = new Date();
  assert.deepEqual(await decline(token, { now }), { state: 'declined' });

  const [row] = await resetsOf(pool);
  assert.equal(row.cancelled_at.toISOString(), now.toISOString());
  assert.equal(row.cancelled_by, null);
  assert.equal(row.cancel_reason, 'Declined by the account owner');
  assert.equal(row.confirmed_at, null);

  const [audit] = await audits(pool, 'account_reset.declined');
  assert.equal(audit.staff_user_id, null);
  assert.equal(audit.permission, 'accounts.reset');
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, ADA);
  assert.ok(audit.reason.startsWith('Declined by the account owner'));
  assert.equal(auditChange(audit.reason).resetId, resetId);

  assert.deepEqual(await confirm(token), {
    state: 'cancelled',
    photoKeys: [],
    archived: false,
  });
  assert.deepEqual(await preview(token), { state: 'cancelled' });
  assert.deepEqual(await decline(token), { state: 'cancelled' });
  assert.equal((await audits(pool, 'account_reset.declined')).length, 1);
  assert.equal((await doneMails(pool)).length, 0);
});

// Races: as above, a second client holds Ada's profile row while both calls start, so both queue
// on the same lock, then lets go.

test('two confirms at once: one runs, the other is invalid', async (t) => {
  const { database, begin, confirm } = await personSetup(t);
  const { pool } = database;
  for (let round = 0; round < ROUNDS; round++) {
    // A never-used account and its bank each round (review T5 M-2: archived once, replaced once).
    const accountId = await anAccount(pool, { reference: `acct_ada_${round}` });
    const destinationId = await aDestination(pool);
    const { token, resetId } = await begin();
    const hold = await holdProfile(pool);
    const racing = Promise.allSettled([confirm(token), confirm(token)]);
    await hold.waiting(2);
    await hold.release();
    const results = await racing;
    for (const result of results)
      assert.equal(
        result.status,
        'fulfilled',
        String(result.reason?.code ?? result.reason),
      );
    assert.deepEqual(results.map((result) => result.value.state).sort(), [
      'done',
      'invalid',
    ]);

    const archived = (
      await pool.query(
        `SELECT id FROM payment_account_archive WHERE reset_id = $1`,
        [resetId],
      )
    ).rows;
    assert.deepEqual(archived, [{ id: accountId }]);
    const completed = (await audits(pool, 'account_reset.completed')).filter(
      (audit) => auditChange(audit.reason).resetId === resetId,
    );
    assert.equal(completed.length, 1);
    assert.deepEqual(auditChange(completed[0].reason).replacedDestinationIds, [
      destinationId,
    ]);
    assert.equal(
      (await doneMails(pool)).filter(
        (mail) => mail.dedupe_key === `account_reset_done.${resetId}`,
      ).length,
      1,
    );
  }
  assert.equal((await doneMails(pool)).length, ROUNDS);
  assert.equal((await audits(pool, 'account_reset.completed')).length, ROUNDS);
});

test('a confirm racing a new payment setup: the profile lock puts one first', async (t) => {
  for (const confirmFirst of [true, false])
    await t.test(confirmFirst ? 'confirm first' : 'setup first', async (t) => {
      const { database, begin, confirm } = await personSetup(t);
      const { db, pool } = database;
      // A creation that failed before the partner gave a reference: never used. A new setup
      // would restart this row under the same id.
      const oldId = await anAccount(pool, {
        reference: null,
        status: 'FAILED',
      });
      const { token } = await begin();
      const setUp = () =>
        beginPaymentAccountCreation(db, {
          profileId: ADA,
          provider: 'bachs',
          environment: 'sandbox',
        });
      const hold = await holdProfile(pool);
      const first = confirmFirst ? confirm(token) : setUp();
      first.catch(() => {});
      await hold.waiting(1);
      const second = confirmFirst ? setUp() : confirm(token);
      second.catch(() => {});
      await hold.waiting(2);
      await hold.release();
      const [confirmed, created] = await Promise.all(
        confirmFirst ? [first, second] : [second, first],
      );
      const accounts = (
        await pool.query(
          `SELECT id, status FROM payment_accounts WHERE profile_id = $1`,
          [ADA],
        )
      ).rows;
      const archived = (
        await pool.query(`SELECT id FROM payment_account_archive`)
      ).rows;
      if (confirmFirst) {
        // The old row left first, so the setup started a new one with fresh partner keys.
        assert.equal(confirmed.state, 'done');
        assert.deepEqual(archived, [{ id: oldId }]);
        assert.equal(created.created, true);
        assert.notEqual(created.account.id, oldId);
        assert.deepEqual(accounts, [
          { id: created.account.id, status: 'CREATING' },
        ]);
      } else {
        // The setup restarted the row first; the confirm then refuses rather than archive it.
        assert.deepEqual(confirmed, {
          state: 'refused',
          refusal: 'PAYMENT_SETUP_IN_PROGRESS',
          photoKeys: [],
          archived: false,
        });
        assert.deepEqual(archived, []);
        assert.deepEqual(accounts, [{ id: oldId, status: 'CREATING' }]);
      }
    });
});

// ---------------------------------------------------------------------------------------------
// Task 11: one free username change after a reset (spec §3.3, plan R4).

/** `personSetup` with a confirmed reset, plus Ada's side of renames and going live. */
async function afterResetSetup(t) {
  const context = await personSetup(t);
  const { database, begin, confirm } = context;
  const { db, pool } = database;
  const reset = async () => {
    const { token, resetId } = await begin();
    assert.equal((await confirm(token)).state, 'done');
    return resetId;
  };
  const resetId = await reset();
  const rename = (handle) =>
    renameHandle(db, { userId: ADA_USER, handle, sealing });
  const mine = () => getMyProfile(db, ADA_USER);
  const goLive = () => setPageState(db, ADA_USER, 'live');
  const goOffline = () => setPageState(db, ADA_USER, 'not_live');
  const page = async () =>
    (
      await pool.query(
        `SELECT handle_lower, handle_changes_used, plan FROM profiles WHERE id = $1`,
        [ADA],
      )
    ).rows[0];
  const resetRow = async (id = resetId) =>
    (await pool.query(`SELECT * FROM account_resets WHERE id = $1`, [id]))
      .rows[0];
  const aliases = async () =>
    (
      await pool.query(
        `SELECT handle_lower FROM handle_aliases WHERE profile_id = $1 ORDER BY created_at`,
        [ADA],
      )
    ).rows.map((row) => row.handle_lower);
  const freeChanges = () => audits(pool, 'username.free_change_used');
  return {
    ...context,
    resetId,
    reset,
    rename,
    mine,
    goLive,
    goOffline,
    page,
    resetRow,
    aliases,
    freeChanges,
  };
}

test('after a reset, a Free page changes its username once for free', async (t) => {
  const {
    resetId,
    rename,
    mine,
    goLive,
    page,
    resetRow,
    aliases,
    freeChanges,
  } = await afterResetSetup(t);
  const before = await mine();
  assert.equal(before.plan, 'free');
  assert.deepEqual(before.afterReset, { freeRename: true });

  assert.deepEqual(await rename('ada_fresh'), {
    previous: 'ada',
    handle: 'ada_fresh',
  });
  assert.deepEqual(await page(), {
    handle_lower: 'ada_fresh',
    handle_changes_used: 0,
    plan: 'free',
  });
  // The old name keeps leading to the page, as for any rename.
  assert.deepEqual(await aliases(), ['ada']);
  const row = await resetRow();
  assert.ok(row.free_rename_used_at, 'the offer is used');
  assert.equal(row.live_again_at, null);
  const [audit, ...more] = await freeChanges();
  assert.equal(more.length, 0);
  assert.equal(audit.staff_user_id, ADA_USER);
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, ADA);
  assert.deepEqual(auditChange(audit.reason), {
    resetId,
    from: 'ada',
    to: 'ada_fresh',
  });

  const after = await mine();
  assert.deepEqual(after.afterReset, { freeRename: false });
  assert.deepEqual(after.handleChanges, {
    used: 0,
    allowed: before.handleChanges.allowed,
  });
  assert.deepEqual(after.previousHandles, ['ada']);

  // A second change is an ordinary one: Pro only.
  await rejects(rename('ada_again'), 'HANDLE_CHANGE_PRO_REQUIRED');
  assert.equal((await page()).handle_lower, 'ada_fresh');
  assert.equal((await freeChanges()).length, 1);

  // Once the page is live again, it is no longer "after a reset".
  await goLive();
  assert.equal((await mine()).afterReset, null);
  assert.ok((await resetRow()).live_again_at, 'live again is recorded');
});

test('going live ends the offer, even unused', async (t) => {
  const { rename, mine, goLive, goOffline, page, resetRow, freeChanges } =
    await afterResetSetup(t);
  assert.deepEqual((await mine()).afterReset, { freeRename: true });
  await goLive();
  const { live_again_at: firstLive } = await resetRow();
  assert.ok(firstLive);
  await goOffline();
  assert.equal((await mine()).afterReset, null);
  await rejects(rename('ada_late'), 'HANDLE_CHANGE_PRO_REQUIRED');
  assert.equal((await page()).handle_lower, 'ada');
  assert.equal((await resetRow()).free_rename_used_at, null);
  assert.equal((await freeChanges()).length, 0);
  // Going live again later keeps the first time.
  await goLive();
  assert.equal((await resetRow()).live_again_at.getTime(), firstLive.getTime());
});

test('a take-back under way still wins; the offer stays unused', async (t) => {
  const {
    database,
    staffId,
    resetId,
    rename,
    mine,
    page,
    resetRow,
    aliases,
    freeChanges,
  } = await afterResetSetup(t);
  const { pool } = database;
  const {
    rows: [{ id: takeBackId }],
  } = await pool.query(
    `INSERT INTO handle_take_backs (id, profile_id, handle_lower, kind, category, notice_days,
            reason, state, requested_by, approved_at, noticed_at, noticed_via, due_at)
     VALUES (gen_random_uuid(), $1, 'ada', 'current', 'ordinary', 7, 'Brand protection',
             'noticed', $2, now(), now(), 'banner', now() + interval '7 days')
     RETURNING id`,
    [ADA, staffId],
  );
  assert.deepEqual(await rename('ada_chosen'), {
    previous: 'ada',
    handle: 'ada_chosen',
    takeBack: true,
  });
  const takeBack = (
    await pool.query(`SELECT * FROM handle_take_backs WHERE id = $1`, [
      takeBackId,
    ])
  ).rows[0];
  assert.equal(takeBack.state, 'done');
  assert.equal(takeBack.outcome, 'user_chose');
  assert.equal((await page()).handle_changes_used, 0);
  // The taken name is not an alias.
  assert.deepEqual(await aliases(), []);
  assert.equal((await resetRow()).free_rename_used_at, null);
  assert.equal((await freeChanges()).length, 0);
  assert.deepEqual((await mine()).afterReset, { freeRename: true });

  // The reset's offer is still there for the next change.
  await rename('ada_next');
  assert.deepEqual(await page(), {
    handle_lower: 'ada_next',
    handle_changes_used: 0,
    plan: 'free',
  });
  const [audit] = await freeChanges();
  assert.deepEqual(auditChange(audit.reason), {
    resetId,
    from: 'ada_chosen',
    to: 'ada_next',
  });
});

test("an assigned username's free change is used before the reset's", async (t) => {
  const {
    database,
    staffId,
    resetId,
    rename,
    mine,
    page,
    resetRow,
    freeChanges,
  } = await afterResetSetup(t);
  const { pool } = database;
  await pool.query(
    `UPDATE profiles SET handle = 'page_assigned', handle_lower = 'page_assigned' WHERE id = $1`,
    [ADA],
  );
  const {
    rows: [{ id: takeBackId }],
  } = await pool.query(
    `INSERT INTO handle_take_backs (id, profile_id, handle_lower, kind, category, notice_days,
            reason, state, requested_by, approved_at, noticed_at, noticed_via, due_at, done_at,
            outcome, new_handle, free_change_until)
     VALUES (gen_random_uuid(), $1, 'ada', 'current', 'ordinary', 7, 'Brand protection', 'done',
             $2, now() - interval '9 days', now() - interval '8 days', 'banner',
             now() - interval '1 day', now() - interval '1 day', 'assigned', 'page_assigned',
             now() + interval '29 days')
     RETURNING id`,
    [ADA, staffId],
  );

  await rename('ada_one');
  const takeBack = (
    await pool.query(
      `SELECT free_change_used_at FROM handle_take_backs WHERE id = $1`,
      [takeBackId],
    )
  ).rows[0];
  assert.ok(takeBack.free_change_used_at, "the take-back's change is used");
  assert.equal((await resetRow()).free_rename_used_at, null);
  assert.deepEqual((await mine()).afterReset, { freeRename: true });
  let changes = await freeChanges();
  assert.equal(changes.length, 1);
  assert.equal(auditChange(changes[0].reason).takeBackId, takeBackId);

  await rename('ada_two');
  assert.ok((await resetRow()).free_rename_used_at, "the reset's is used next");
  changes = await freeChanges();
  assert.equal(changes.length, 2);
  assert.deepEqual(auditChange(changes[1].reason), {
    resetId,
    from: 'ada_one',
    to: 'ada_two',
  });
  assert.equal((await page()).handle_changes_used, 0);

  await rejects(rename('ada_three'), 'HANDLE_CHANGE_PRO_REQUIRED');
});

test('on Pro, the free change after a reset is not counted either', async (t) => {
  const { database, rename, page, resetRow } = await afterResetSetup(t);
  await database.pool.query(`UPDATE profiles SET plan = 'pro' WHERE id = $1`, [
    ADA,
  ]);
  await rename('ada_pro');
  assert.equal((await page()).handle_changes_used, 0);
  assert.ok((await resetRow()).free_rename_used_at);
  await rename('ada_pro_two');
  assert.equal((await page()).handle_changes_used, 1, 'the next one counts');
});

test('a page that never had a reset has no after-reset offer', async (t) => {
  const { database } = await setup(t);
  const mine = await getMyProfile(database.db, ADA_USER);
  assert.equal(mine.afterReset, null);
  await rejects(
    renameHandle(database.db, { userId: ADA_USER, handle: 'ada_x', sealing }),
    'HANDLE_CHANGE_PRO_REQUIRED',
  );
  // Going live with no reset touches nothing.
  await setPageState(database.db, ADA_USER, 'live');
  assert.equal((await resetsOf(database.pool)).length, 0);
});

test('only the latest reset counts: a new reset offers a new change', async (t) => {
  const {
    reset,
    resetId,
    rename,
    mine,
    goLive,
    goOffline,
    resetRow,
    freeChanges,
  } = await afterResetSetup(t);
  await goLive();
  await goOffline();
  assert.equal((await mine()).afterReset, null);
  const secondId = await reset();
  assert.deepEqual((await mine()).afterReset, { freeRename: true });
  await rename('ada_second');
  assert.equal((await resetRow(resetId)).free_rename_used_at, null);
  assert.ok((await resetRow(secondId)).free_rename_used_at);
  const [audit] = await freeChanges();
  assert.equal(auditChange(audit.reason).resetId, secondId);
  // Going live marks the latest reset only.
  await goLive();
  assert.equal((await mine()).afterReset, null);
  assert.ok((await resetRow(secondId)).live_again_at);
});

test('two renames at once after a reset: only one is free', async (t) => {
  const { database, rename, page, resetRow, freeChanges } =
    await afterResetSetup(t);
  const hold = await holdProfile(database.pool);
  const racing = Promise.allSettled([rename('ada_left'), rename('ada_right')]);
  await hold.waiting(2);
  await hold.release();
  const results = await racing;
  const done = results.filter((result) => result.status === 'fulfilled');
  const refused = results.filter((result) => result.status === 'rejected');
  assert.equal(done.length, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason.code, 'HANDLE_CHANGE_PRO_REQUIRED');
  assert.equal((await page()).handle_lower, done[0].value.handle);
  assert.equal((await page()).handle_changes_used, 0);
  assert.ok((await resetRow()).free_rename_used_at);
  assert.equal((await freeChanges()).length, 1);
});

test('a rename racing going live: the profile lock puts one first', async (t) => {
  for (const renameFirst of [true, false])
    await t.test(renameFirst ? 'rename first' : 'live first', async (t) => {
      const { database, rename, goLive, page, resetRow, freeChanges } =
        await afterResetSetup(t);
      const hold = await holdProfile(database.pool);
      const first = renameFirst ? rename('ada_race') : goLive();
      first.catch(() => {});
      await hold.waiting(1);
      const second = renameFirst ? goLive() : rename('ada_race');
      second.catch(() => {});
      await hold.waiting(2);
      await hold.release();
      const [renamed, live] = await Promise.allSettled(
        renameFirst ? [first, second] : [second, first],
      );
      assert.equal(live.status, 'fulfilled');
      const row = await resetRow();
      assert.ok(row.live_again_at);
      if (renameFirst) {
        assert.equal(renamed.status, 'fulfilled');
        assert.equal((await page()).handle_lower, 'ada_race');
        assert.ok(row.free_rename_used_at);
        assert.equal((await freeChanges()).length, 1);
      } else {
        assert.equal(renamed.status, 'rejected');
        assert.equal(renamed.reason.code, 'HANDLE_CHANGE_PRO_REQUIRED');
        assert.equal((await page()).handle_lower, 'ada');
        assert.equal(row.free_rename_used_at, null);
        assert.equal((await freeChanges()).length, 0);
      }
    });
});
