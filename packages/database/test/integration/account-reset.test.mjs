import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  ACCOUNT_RESET_TTL_MS,
  cancelAccountReset,
  mailSealing,
  maskEmail,
  openAccountResetFor,
  openSecret,
  startAccountReset,
} from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 8): staff start a reset, which emails the person a one-time
// link, and staff can cancel it; the ops card reads what is open (spec §5.1, §5.2, §5.8).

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
