import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  cancelRecoveries,
  changeEmail,
  changeRole,
  completeDueRecoveries,
  completeRecovery,
  confirmAccountReset,
  confirmEmail,
  confirmEmailForUser,
  createRole,
  deleteAccount,
  grantOwner,
  listPretendOutbox,
  mailSealing,
  openSecret,
  removeStaff,
  requestEmailChangeCode,
  requestSignInCode,
  setAccountEmail,
  setPageSuspension,
  setPersonalAccess,
  startAccountReset,
  updateRole,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { ADA, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 10): an open reset is cancelled by the system when its
// requester loses accounts.reset, when the account's email changes, when the account is deleted and
// when the page is paused (spec §5.8, R12). And the locks of §5.6: a confirm never deadlocks with a
// deletion or a recovery completing, and a staff change never waits on a confirm.

const ADA_USER = '00000000-0000-7000-8000-00000000a0a1';
const REASON = 'She asked by email to start her page again';
const CHANGE_REASON = 'Agreed with the owner in the weekly review';
const secret = 'test-auth-code-secret-at-least-32-chars!';
const sealing = mailSealing(Buffer.alloc(32, 7));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** A staff member on the `resetter` role, which holds accounts.reset only. */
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

/** The Owner, enrolled, who makes staff changes (staff-admin needs staff.manage and an authenticator). */
async function owner(database) {
  const { userId } = await grantOwner(database.db, { phone: '+2348000000888' });
  await database.pool.query(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, 'x', now())`,
    [userId],
  );
  return userId;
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
  /** Start a reset and read its link back from the sealed mail. */
  const begin = async (input = {}) => {
    const started = await start(input);
    return {
      ...started,
      token: await tokenOf(database.pool, started.resetId),
    };
  };
  const confirm = (token, userId = ADA_USER) =>
    confirmAccountReset(database.db, { token, userId, sealing });
  return { database, staffId, start, begin, confirm };
}

async function tokenOf(pool, resetId) {
  const {
    rows: [mail],
  } = await pool.query(
    `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${resetId}`],
  );
  return JSON.parse(openSecret(sealing.key, mail.data_sealed)).token;
}

const resetRow = async (pool, resetId) =>
  (await pool.query(`SELECT * FROM account_resets WHERE id = $1`, [resetId]))
    .rows[0];

const audits = async (pool, action) =>
  (
    await pool.query(
      `SELECT * FROM audit_events WHERE action = $1 ORDER BY created_at, seq`,
      [action],
    )
  ).rows;

const auditChange = (reason) =>
  JSON.parse(reason.slice(reason.indexOf('[change: ') + 9, -1));

/** Still open: neither confirmed nor cancelled, and no cancel audited. */
async function assertOpen(pool, resetId) {
  const row = await resetRow(pool, resetId);
  assert.equal(row.cancelled_at, null, row.cancel_reason ?? '');
  assert.equal(row.confirmed_at, null);
  const cancels = (await audits(pool, 'account_reset.cancelled')).filter(
    (audit) => auditChange(audit.reason).resetId === resetId,
  );
  assert.deepEqual(cancels, []);
}

/** Cancelled by the system with `reason`, and audited once with no staff member and `change`. */
async function assertCancelled(pool, resetId, reason, change) {
  const row = await resetRow(pool, resetId);
  assert.notEqual(row.cancelled_at, null, 'the reset is cancelled');
  assert.equal(row.confirmed_at, null);
  assert.equal(row.cancelled_by, null);
  assert.equal(row.cancel_reason, reason);
  const cancels = (await audits(pool, 'account_reset.cancelled')).filter(
    (audit) => auditChange(audit.reason).resetId === resetId,
  );
  assert.equal(cancels.length, 1);
  const [audit] = cancels;
  assert.equal(audit.staff_user_id, null);
  assert.equal(audit.permission, 'accounts.reset');
  assert.equal(audit.subject_type, 'profile');
  assert.equal(audit.subject_id, row.profile_id);
  assert.ok(audit.reason.startsWith(reason), audit.reason);
  assert.deepEqual(auditChange(audit.reason), { resetId, ...change });
}

// ---------------------------------------------------------------------------------------------
// The requester loses accounts.reset (each of the four staff changes).

test('a staff change that takes accounts.reset away cancels the open reset', async (t) => {
  const changes = [
    {
      trigger: 'staff.role_updated',
      run: (db, actorId) =>
        updateRole(db, {
          actorId,
          roleId: 'resetter',
          permissions: ['issues.view'],
          reason: CHANGE_REASON,
        }),
    },
    {
      trigger: 'staff.access_changed',
      run: (db, actorId, staffId) =>
        setPersonalAccess(db, {
          actorId,
          userId: staffId,
          additions: [],
          removals: ['accounts.reset'],
          reason: CHANGE_REASON,
        }),
    },
    {
      trigger: 'staff.role_changed',
      run: async (db, actorId, staffId) => {
        const role = await createRole(db, {
          actorId,
          name: 'Readers',
          description: '',
          permissions: ['issues.view'],
          reason: CHANGE_REASON,
        });
        return changeRole(db, {
          actorId,
          userId: staffId,
          roleId: role.id,
          reason: CHANGE_REASON,
        });
      },
    },
    {
      trigger: 'staff.removed',
      run: (db, actorId, staffId) =>
        removeStaff(db, {
          actorId,
          userId: staffId,
          reason: CHANGE_REASON,
        }),
    },
  ];
  for (const change of changes)
    await t.test(change.trigger, async (t) => {
      const { database, staffId, start } = await setup(t);
      const { db, pool } = database;
      const actorId = await owner(database);
      const { resetId } = await start();
      // A change that leaves the requester holding accounts.reset cancels nothing.
      await setPersonalAccess(db, {
        actorId,
        userId: staffId,
        additions: [],
        removals: ['issues.view'],
        reason: CHANGE_REASON,
      });
      await assertOpen(pool, resetId);

      await change.run(db, actorId, staffId);
      await assertCancelled(pool, resetId, 'Staff access changed', {
        trigger: 'staff_access',
        staffChange: change.trigger,
        requestedBy: staffId,
        triggeredBy: actorId,
      });
    });
});

test("a staff change doesn't wait on a confirm", async (t) => {
  const { database, staffId, begin, confirm } = await setup(t);
  const { db, pool } = database;
  const actorId = await owner(database);
  const { resetId, token } = await begin();
  // A second client holds the reset row, as a confirm does under §5.6.
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query('SELECT id FROM account_resets WHERE id = $1 FOR UPDATE', [
    resetId,
  ]);
  try {
    let timer;
    const stuck = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('the staff change waited on the reset row')),
        5000,
      );
    });
    await Promise.race([
      setPersonalAccess(db, {
        actorId,
        userId: staffId,
        additions: [],
        removals: ['accounts.reset'],
        reason: CHANGE_REASON,
      }),
      stuck,
    ]).finally(() => clearTimeout(timer));
  } finally {
    await client.query('COMMIT');
    client.release();
  }
  // The held row was skipped; the confirm's own check of the requester refuses it (R6).
  await assertOpen(pool, resetId);
  const answer = await confirm(token);
  assert.equal(answer.state, 'refused');
  assert.equal(answer.refusal, 'FORBIDDEN');
  assert.equal((await resetRow(pool, resetId)).last_refusal, 'FORBIDDEN');
});

// ---------------------------------------------------------------------------------------------
// The account's email changes: five paths, each only when the address really changes. Ada's stored
// address is " Ada@Example.com": the same address in another case or spacing is no change.

/** A confirmation link for `email`, as startEmailVerification stores it. */
async function verifyLink(pool, email) {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO email_tokens (token_sha256, user_id, email, purpose, expires_at)
     VALUES ($1, $2, $3, 'verify', now() + interval '1 hour')`,
    [sha256(token), ADA_USER, email],
  );
  return token;
}

/** A confirmed email recovery for Ada, due now. */
async function dueRecovery(pool, email) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO email_recoveries (id, user_id, new_email, started_by, confirmed_at,
            effective_at, created_at)
     VALUES ($1, $2, $3, 'self', now() - interval '25 hours', now() - interval '1 minute',
             now() - interval '25 hours')`,
    [id, ADA_USER, email],
  );
  return id;
}

const EMAIL_PATHS = [
  {
    name: 'confirmEmail',
    async run({ db, pool }, email) {
      assert.equal(
        await confirmEmail(db, { token: await verifyLink(pool, email) }),
        'confirmed',
      );
    },
  },
  {
    name: 'confirmEmailForUser',
    async run({ db, pool }, email) {
      const answer = await confirmEmailForUser(db, {
        token: await verifyLink(pool, email),
      });
      assert.equal(answer.status, 'confirmed');
    },
  },
  {
    name: 'changeEmail',
    async run({ db }, email) {
      assert.equal(
        (
          await requestEmailChangeCode(db, sealing, {
            userId: ADA_USER,
            email,
            secret,
          })
        ).status,
        'sent',
      );
      const queued = await queuedMail(db, sealing, { limit: 20 });
      const codeOf = (type) => queued.find((mail) => mail.type === type);
      const changed = await changeEmail(db, sealing, {
        userId: ADA_USER,
        email,
        code: codeOf('email_change_code').data.code,
        signInCode: codeOf('email_change_approval_code')?.data.code,
        secret,
        keepSessionId: '00000000-0000-7000-8000-000000000000',
      });
      assert.equal(changed.status, 'ok');
    },
  },
  {
    name: 'setAccountEmail',
    async run({ db }, email) {
      assert.equal(
        await setAccountEmail(db, {
          handle: 'ada',
          email,
          reason: 'She proved the new address on a call',
          sealing,
        }),
        'set',
      );
    },
  },
  {
    name: 'completeDueRecoveries',
    async run({ db, pool }, email) {
      await dueRecovery(pool, email);
      assert.equal(await completeDueRecoveries(db, sealing, new Date()), 1);
    },
  },
];

test('an email change cancels the open reset; the same address cancels nothing', async (t) => {
  for (const path of EMAIL_PATHS)
    await t.test(path.name, async (t) => {
      const { database, start } = await setup(t);
      const { pool } = database;
      const { resetId } = await start();
      // completeDueRecoveries moves the account only when the hold has run, so it needs no open
      // recovery at the start (which refuses while one is open).
      await path.run(database, 'ADA@example.com ');
      await assertOpen(pool, resetId);

      await path.run(database, 'ada.new@example.com');
      const [user] = (
        await pool.query(`SELECT email FROM users WHERE id = $1`, [ADA_USER])
      ).rows;
      assert.equal(user.email, 'ada.new@example.com');
      await assertCancelled(pool, resetId, "The account's email changed", {
        trigger: 'email_changed',
      });
    });
});

// ---------------------------------------------------------------------------------------------
// Deletion and suspension.

test('deleting the account cancels the open reset', async (t) => {
  const { database, start } = await setup(t);
  const { pool } = database;
  const { resetId } = await start();
  await deleteAccount(database.db, { userId: ADA_USER, sealing });
  await assertCancelled(pool, resetId, 'The account was deleted', {
    trigger: 'account_deleted',
  });
});

test('pausing the page cancels the open reset; restoring it cancels nothing', async (t) => {
  const { database, staffId, start } = await setup(t);
  const { db, pool } = database;
  const { resetId } = await start();
  const suspend = (value) =>
    setPageSuspension(db, {
      profileId: ADA,
      staffUserId: staffId,
      suspend: value,
      reason: 'Reported for copying another page',
      sealing,
    });
  await suspend(false);
  await assertOpen(pool, resetId);
  await suspend(true);
  await assertCancelled(pool, resetId, 'The page was paused', {
    trigger: 'page_suspended',
  });
});

// ---------------------------------------------------------------------------------------------
// Lock order (§5.6): 20 rounds each, never a deadlock (SQLSTATE 40P01).

const ROUNDS = 20;

/** Holds one row until `release`; `waiting(n)` resolves once n backends wait on a lock. */
async function hold(pool, text, params) {
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query(text, params);
  return {
    async waiting(count) {
      for (let tries = 0; tries < 100; tries++) {
        const { rows } = await pool.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`fewer than ${count} calls waited on the held row`);
    },
    async release() {
      await client.query('COMMIT');
      client.release();
    },
  };
}

/** Fulfilled, or else shows the code (a deadlock would show 40P01). */
function fulfilled(result) {
  assert.doesNotMatch(
    `${result.reason?.code ?? ''} ${result.reason?.message ?? ''}`,
    /40P01/,
    'deadlock',
  );
  assert.equal(
    result.status,
    'fulfilled',
    String(result.reason?.code ?? result.reason),
  );
  return result.value;
}

/** A person of their own, with a verified address and a live page: a deletion ends them. */
async function person(pool, round) {
  const userId = randomUUID();
  const profileId = randomUUID();
  const handle = `racer${round}`;
  await pool.query(
    `INSERT INTO users (id, phone_e164, email, email_verified_at)
     VALUES ($1, $2, $3, now())`,
    [
      userId,
      `+23481000${String(round).padStart(5, '0')}`,
      `${handle}@example.com`,
    ],
  );
  await pool.query(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, plan)
     VALUES ($1, $2, $3, $3, 'Racer', 'live', 'free')`,
    [profileId, userId, handle],
  );
  return { userId, profileId };
}

test('a confirm and a deletion at once never deadlock', async (t) => {
  const { database, staffId } = await setup(t);
  const { db, pool } = database;
  const seen = new Set();
  for (let round = 0; round < ROUNDS; round++) {
    const { userId, profileId } = await person(pool, round);
    const { resetId } = await startAccountReset(db, {
      profileId,
      staffUserId: staffId,
      reason: REASON,
      sealing,
    });
    const token = await tokenOf(pool, resetId);
    const confirm = () => confirmAccountReset(db, { token, userId, sealing });
    const remove = () => deleteAccount(db, { userId, sealing });
    // Both queue behind a held profile row, in turn first, then go at once.
    const held = await hold(
      pool,
      'SELECT id FROM profiles WHERE id = $1 FOR UPDATE',
      [profileId],
    );
    const confirmFirst = round % 2 === 0;
    const first = confirmFirst ? confirm() : remove();
    first.catch(() => {});
    await held.waiting(1);
    const second = confirmFirst ? remove() : confirm();
    second.catch(() => {});
    await held.waiting(2);
    await held.release();
    const [confirmed, deleted] = await Promise.allSettled(
      confirmFirst ? [first, second] : [second, first],
    );
    const answer = fulfilled(confirmed);
    fulfilled(deleted);
    const row = await resetRow(pool, resetId);
    const [page] = (
      await pool.query(`SELECT page_state FROM profiles WHERE id = $1`, [
        profileId,
      ])
    ).rows;
    assert.equal(page.page_state, 'deleted');
    if (answer.state === 'done') {
      // Confirmed, then deleted: nothing was left open to cancel.
      assert.notEqual(row.confirmed_at, null);
      assert.equal(row.cancelled_at, null);
    } else {
      assert.ok(['cancelled', 'invalid'].includes(answer.state), answer.state);
      assert.equal(row.confirmed_at, null);
      assert.equal(row.cancel_reason, 'The account was deleted');
    }
    seen.add(answer.state === 'done' ? 'confirmed first' : 'deleted first');
  }
  assert.deepEqual([...seen].sort(), ['confirmed first', 'deleted first']);
});

test('a confirm and a recovery completing at once never deadlock', async (t) => {
  await t.test('phone (completeRecovery)', async (t) => {
    const { database, begin, confirm } = await setup(t);
    const { db, pool } = database;
    for (let round = 0; round < ROUNDS; round++) {
      const { token, resetId } = await begin();
      // The recovery link Ada's verified address got, and a code sent to the new number.
      const link = randomBytes(32).toString('base64url');
      await pool.query(
        `INSERT INTO email_tokens (token_sha256, user_id, email, purpose, expires_at)
         VALUES ($1, $2, 'ada@example.com', 'recover', now() + interval '30 minutes')`,
        [sha256(link), ADA_USER],
      );
      const newPhone = `+23480399${String(round).padStart(5, '0')}`;
      await requestSignInCode(db, {
        phone: newPhone,
        secret,
        purpose: 'change_phone',
      });
      const code = /\b(\d{6})\b/.exec(
        (await listPretendOutbox(db, { limit: 1 }))[0].body,
      )[1];
      const recover = () =>
        completeRecovery(db, { sealing, token: link, newPhone, code, secret });
      // Even rounds: the confirm waits on Ada's held profile while the recovery runs; odd rounds
      // run free.
      const held =
        round % 2 === 0
          ? await hold(
              pool,
              'SELECT id FROM profiles WHERE id = $1 FOR UPDATE',
              [ADA],
            )
          : null;
      const confirming = confirm(token);
      confirming.catch(() => {});
      if (held) await held.waiting(1);
      const recovering = recover();
      recovering.catch(() => {});
      if (held) {
        await recovering.catch(() => {});
        await held.release();
      }
      const [confirmed, recovered] = await Promise.allSettled([
        confirming,
        recovering,
      ]);
      const answer = fulfilled(confirmed);
      fulfilled(recovered);
      if (answer.state === 'refused')
        assert.equal(answer.refusal, 'RECOVERY_OPEN');
      else assert.equal(answer.state, 'done');
      if (held) assert.equal(answer.state, 'refused');
      assert.ok((await resetRow(pool, resetId)) !== undefined);
      // Ada stops the recovery, so the next round's start isn't refused.
      assert.equal(await cancelRecoveries(db, ADA_USER), 1);
    }
  });

  await t.test('email (completeDueRecoveries)', async (t) => {
    const { database, begin, confirm } = await setup(t);
    const { db, pool } = database;
    const seen = new Set();
    for (let round = 0; round < ROUNDS; round++) {
      const { token, resetId } = await begin();
      const recoveryId = await dueRecovery(pool, `ada.r${round}@example.com`);
      const recover = () => completeDueRecoveries(db, sealing, new Date());
      // Both queue behind the held recovery row (§5.6 step 1), in turn first, then go at once.
      const held = await hold(
        pool,
        'SELECT id FROM email_recoveries WHERE id = $1 FOR UPDATE',
        [recoveryId],
      );
      const confirmFirst = round % 2 === 0;
      const first = confirmFirst ? confirm(token) : recover();
      first.catch(() => {});
      await held.waiting(1);
      const second = confirmFirst ? recover() : confirm(token);
      second.catch(() => {});
      await held.waiting(2);
      await held.release();
      const [confirmed, recovered] = await Promise.allSettled(
        confirmFirst ? [first, second] : [second, first],
      );
      const answer = fulfilled(confirmed);
      assert.equal(fulfilled(recovered), 1);
      if (answer.state === 'refused') {
        // The confirm went first and found the recovery open; the recovery then moved the address.
        assert.equal(answer.refusal, 'RECOVERY_OPEN');
        seen.add('confirm first');
      } else {
        // The recovery went first and cancelled the link.
        assert.equal(answer.state, 'cancelled');
        seen.add('recovery first');
      }
      const row = await resetRow(pool, resetId);
      assert.equal(row.confirmed_at, null);
      assert.equal(row.cancel_reason, "The account's email changed");
    }
    assert.deepEqual([...seen].sort(), ['confirm first', 'recovery first']);
  });
});
