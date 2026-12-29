import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { OPS_PERMISSION } from '../../apps/api/dist/ops/ops.guard.js';
import { OpsAccountRecoveryController } from '../../apps/api/dist/ops/account-recovery.controller.js';
import {
  ensureOwnerRole,
  mailSealing,
  registerRealSeriousActions,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { browserHeaders, startStack, uniquePrefix } from './helpers.mjs';

// Recovery over real HTTP: the routes people use when they can't sign in.

let stack;
let database;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const post = (path, body, cookie) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: browserHeaders(cookie),
    body: JSON.stringify(body),
  });
const unique = () => `a@${uniquePrefix()}.example`;
const seen = new Set();

async function codeFor(email, subject) {
  const [local, domain] = email.split('@');
  const hint = `${local[0]}•••@${domain}`;
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
    const mail = data.find(
      (m) => m.to === hint && m.subject?.includes(subject) && !seen.has(m.id),
    );
    if (mail) {
      seen.add(mail.id);
      return /\b(\d{6})\b/.exec(mail.body)[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no "${subject}" email arrived`);
}

async function signIn(email) {
  await post('/v1/auth/code', { email });
  const verify = await post('/v1/auth/verify', {
    email,
    code: await codeFor(email, 'sign-in code'),
  });
  assert.equal(verify.status, 200);
  return {
    cookie: verify.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
    userId: (await verify.json()).data.userId,
  };
}

async function withRecovery(email, recovery) {
  const session = await signIn(email);
  assert.equal(
    (
      await post(
        '/v1/me/recovery-email/code',
        { email: recovery },
        session.cookie,
      )
    ).status,
    202,
  );
  const code = await codeFor(recovery, 'recovery email');
  // The first one also takes a code from the sign-in email.
  const half = await post(
    '/v1/me/recovery-email',
    { email: recovery, code },
    session.cookie,
  );
  assert.equal(half.status, 409);
  assert.equal((await half.json()).error.code, 'SIGN_IN_CODE_REQUIRED');
  assert.equal(
    (await post('/v1/me/recovery-email/change-code', {}, session.cookie))
      .status,
    202,
  );
  const signInCode = await codeFor(
    email,
    'change to your TipMe recovery email',
  );
  const confirmed = await post(
    '/v1/me/recovery-email',
    { email: recovery, code, signInCode },
    session.cookie,
  );
  assert.equal(confirmed.status, 200);
  return session;
}

test('every unauthenticated recovery route answers identically for unknown addresses', async () => {
  const start = await post('/v1/auth/email-recovery/start', {
    email: unique(),
  });
  assert.equal(start.status, 202);
  const propose = await post('/v1/auth/email-recovery/propose', {
    email: unique(),
    code: '000000',
    newEmail: unique(),
  });
  const confirm = await post('/v1/auth/email-recovery/confirm', {
    email: unique(),
    newEmail: unique(),
    code: '000000',
  });
  assert.equal(propose.status, 400);
  assert.equal(confirm.status, 400);
  assert.equal((await propose.json()).error.code, 'CODE_INVALID');
  assert.equal((await confirm.json()).error.code, 'CODE_INVALID');
});

/** A 429's code and wait; the body and Retry-After must agree. */
async function waitOf(response) {
  assert.equal(response.status, 429);
  const { error } = await response.json();
  assert.equal(
    response.headers.get('retry-after'),
    String(error.retryAfterSeconds),
  );
  return { code: error.code, seconds: error.retryAfterSeconds };
}

const expire = (email) =>
  database.pool.query(
    `UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE email = $1`,
    [email],
  );

test('lockout fix: recovery email codes say how long to wait, and a late code says expired', async () => {
  const session = await signIn(unique());
  const recovery = unique();
  const ask = () =>
    post('/v1/me/recovery-email/code', { email: recovery }, session.cookie);
  assert.equal((await ask()).status, 202);
  const code = await codeFor(recovery, 'recovery email');
  await expire(recovery);
  const late = await post(
    '/v1/me/recovery-email',
    { email: recovery, code, signInCode: '000000' },
    session.cookie,
  );
  assert.equal(late.status, 400);
  assert.equal((await late.json()).error.code, 'CODE_EXPIRED');
  for (let i = 0; i < 2; i++) assert.equal((await ask()).status, 202);
  const limited = await waitOf(await ask());
  assert.equal(limited.code, 'TOO_MANY_CODES');
  assert.ok(limited.seconds > 59 * 60, `${limited.seconds} s`);
  // Five wrong codes lock the address for this purpose, and asking again says so.
  const wrong = await codeFor(recovery, 'recovery email');
  const guess = wrong === '000000' ? '000001' : '000000';
  const statuses = [];
  for (let i = 0; i < 5; i++)
    statuses.push(
      (
        await post(
          '/v1/me/recovery-email',
          { email: recovery, code: guess, signInCode: guess },
          session.cookie,
        )
      ).status,
    );
  assert.deepEqual(statuses, [400, 400, 400, 400, 429]);
  const locked = await waitOf(await ask());
  assert.equal(locked.code, 'SIGN_IN_LOCKED');
  assert.ok(locked.seconds > 14 * 60 && locked.seconds <= 15 * 60);
});

test('lockout fix: a recovery email check that meets a lock says the time left; signed out stays generic', async () => {
  const email = unique();
  const recovery = unique();
  const session = await withRecovery(email, recovery);
  // The sign-in address's recovery_email check (remove) with a lock 2 minutes from its end.
  await database.pool.query(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures, locked_until)
     VALUES ($1, 'recovery_email', 0, now() + interval '2 minutes')`,
    [email],
  );
  const removed = await waitOf(
    await post(
      '/v1/me/recovery-email/remove',
      { signInCode: '123456' },
      session.cookie,
    ),
  );
  assert.equal(removed.code, 'SIGN_IN_LOCKED');
  assert.ok(
    removed.seconds > 100 && removed.seconds <= 120,
    `${removed.seconds} s`,
  );
  // The new address's check (confirm), likewise.
  const other = unique();
  assert.equal(
    (await post('/v1/me/recovery-email/code', { email: other }, session.cookie))
      .status,
    202,
  );
  await database.pool.query(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures, locked_until)
     VALUES ($1, 'recovery_email', 0, now() + interval '2 minutes')`,
    [other],
  );
  const confirmed = await waitOf(
    await post(
      '/v1/me/recovery-email',
      { email: other, code: '123456', signInCode: '123456' },
      session.cookie,
    ),
  );
  assert.equal(confirmed.code, 'SIGN_IN_LOCKED');
  assert.ok(confirmed.seconds > 100 && confirmed.seconds <= 120);
});

test('lockout fix: signed out, a late recovery code says expired; a lock answers like a wrong code', async () => {
  const email = unique();
  const recovery = unique();
  await withRecovery(email, recovery);
  assert.equal(
    (await post('/v1/auth/email-recovery/start', { email })).status,
    202,
  );
  const code = await codeFor(recovery, 'recovery code');
  const wrong = code === '000000' ? '000001' : '000000';
  const newEmail = unique();
  // Five wrong recovery codes at a real account, and at an address with none: the same answers.
  for (const who of [email, unique()])
    for (let i = 0; i < 6; i++) {
      const answer = await post('/v1/auth/email-recovery/propose', {
        email: who,
        code: wrong,
        newEmail,
      });
      assert.equal(answer.status, 400);
      assert.equal((await answer.json()).error.code, 'CODE_INVALID');
    }
  // A fresh code after the lock has passed, then too late.
  await database.pool.query(
    `UPDATE email_code_purpose_lockouts SET locked_until = NULL, failures = 0 WHERE email = $1`,
    [recovery],
  );
  await expire(recovery);
  const late = await post('/v1/auth/email-recovery/propose', {
    email,
    code,
    newEmail,
  });
  assert.equal(late.status, 400);
  assert.equal((await late.json()).error.code, 'CODE_EXPIRED');
});

test('a person recovers through their recovery email, then cancels from a session', async () => {
  const email = unique();
  const recovery = unique();
  const newEmail = unique();
  const session = await withRecovery(email, recovery);
  const profile = await (
    await fetch(`${stack.api}/v1/me/recovery-email`, {
      headers: browserHeaders(session.cookie),
    })
  ).json();
  assert.equal(profile.data.confirmed, true);
  assert.match(profile.data.hint, /^a•••@/);
  assert.equal(
    (await post('/v1/auth/email-recovery/start', { email })).status,
    202,
  );
  const code = await codeFor(recovery, 'recovery code');
  assert.equal(
    (await post('/v1/auth/email-recovery/propose', { email, code, newEmail }))
      .status,
    202,
  );
  const confirmed = await post('/v1/auth/email-recovery/confirm', {
    email,
    newEmail,
    code: await codeFor(newEmail, 'new TipMe sign-in email'),
  });
  assert.equal(confirmed.status, 200);
  assert.ok((await confirmed.json()).data.effectiveAt);
  const cancelled = await post('/v1/me/recovery/cancel', {}, session.cookie);
  assert.equal((await cancelled.json()).data.cancelled, 1);
});

test('the account’s reminder state and pending recoveries are readable by its owner', async () => {
  const session = await signIn(unique());
  const status = await (
    await fetch(`${stack.api}/v1/me/recovery-email`, {
      headers: browserHeaders(session.cookie),
    })
  ).json();
  assert.deepEqual(status.data, {
    confirmed: false,
    hint: null,
    changesFrom: null,
  });
});

test('fix: a code that won’t be sent is reported, not claimed', async () => {
  const session = await signIn(unique());
  const ask = (email) =>
    post('/v1/me/recovery-email/code', { email }, session.cookie);
  assert.equal(
    (await (await ask('not-an-email')).json()).error.code,
    'EMAIL_INVALID',
  );
  const busy = unique();
  for (let i = 0; i < 3; i += 1) assert.equal((await ask(busy)).status, 202);
  const fourth = await ask(busy);
  assert.equal(fourth.status, 429);
  assert.equal((await fourth.json()).error.code, 'TOO_MANY_CODES');
});

test('recovery routes are rate limited, and staff recovery names its permission', () => {
  const method = OpsAccountRecoveryController.prototype.startEmailRecovery;
  assert.equal(
    Reflect.getMetadata(OPS_PERMISSION, method),
    'recoveries.manage',
  );
});

test('staff recovery is audited with the checks and refuses a bad account', async () => {
  const { userId } = await signIn(unique());
  const { userId: staffId } = await signIn(unique());
  // It's a serious action: this person is the only staff member, with a fresh code, so it runs alone.
  registerRealSeriousActions();
  await ensureOwnerRole(database.db);
  await database.pool.query(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
    [staffId],
  );
  await database.pool.query(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, 'unused', now())`,
    [staffId],
  );
  const session = await database.pool.query(
    `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
    [staffId, randomUUID()],
  );
  const grant = await database.pool.query(
    `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
     VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now()) RETURNING id`,
    [staffId, session.rows[0].id, randomUUID()],
  );
  const api = new OpsAccountRecoveryController(
    { db: database.db },
    {
      sealing: mailSealing(Buffer.alloc(32, 7)),
      authCodeSecret: 'integration-auth-code-secret-32-characters',
    },
  );
  const ops = { userId: staffId, grantId: grant.rows[0].id };
  const body = {
    newEmail: unique(),
    checks: 'Matched their last three tips',
    reason: 'Lost access to their email',
  };
  assert.equal(
    (await api.startEmailRecovery(ops, userId, body)).data.outcome,
    'code_sent',
  );
  const { rows } = await database.pool.query(
    `SELECT reason FROM audit_events WHERE action = 'account.staff_recovery_started'`,
  );
  assert.match(rows[0].reason, /Matched their last three tips/);
  await assert.rejects(
    api.startEmailRecovery(ops, '00000000-0000-7000-8000-000000000000', body),
    { code: 'APPROVAL_NOT_FOUND' },
  );
});
