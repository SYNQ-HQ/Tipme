import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cancelEmailRecoveries,
  changeEmail,
  completeDueRecoveries,
  confirmRecoveredEmail,
  confirmRecoveryEmail,
  createSession,
  mailSealing,
  pendingEmailRecoveries,
  proposeRecoveredEmail,
  recoveryEmailState,
  removeRecoveryEmail,
  requestEmailChangeCode,
  requestEmailSignInCode,
  requestRecoveryChangeCode,
  requestRecoveryEmailCode,
  resolveSession,
  startEmailRecovery,
  startStaffRecovery,
  verifyEmailSignInCode,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';

// Changing the sign-in email, the recovery email, and recoveries staff start (28 Dec 2026).

const sealing = mailSealing(Buffer.alloc(32, 7));
const secret = 'test-auth-code-secret-at-least-32-chars!';
const STAFF = '00000000-0000-7000-8000-000000007b11';
const HOUR = 3_600_000;
const HOLD = 72 * HOUR;
const wrongFor = (code) => (code === '000000' ? '000001' : '000000');

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const mails = () => queuedMail(db, sealing, { limit: 100 });
  const codeTo = async (to, type) =>
    (await mails()).find((m) => m.to === to && m.type === type)?.data.code;
  const account = async (email) => {
    await requestEmailSignInCode(db, sealing, { email, secret });
    const { userId } = await verifyEmailSignInCode(db, sealing, {
      email,
      code: await codeTo(email, 'sign_in_code'),
      secret,
      deviceHash: null,
      webOrigin: 'https://usetipme.xyz',
    });
    return userId;
  };
  const me = async (userId) =>
    (
      await rows(
        'SELECT email, recovery_email, recovery_email_verified_at IS NOT NULL AS ok FROM users WHERE id = $1',
        [userId],
      )
    )[0];
  /** Asks for both codes, and answers them. */
  const addRecovery = async (userId, recoveryEmail, now) => {
    const at = now ? { now } : {};
    const { email } = await me(userId);
    await requestRecoveryEmailCode(db, sealing, {
      userId,
      recoveryEmail,
      secret,
      ...at,
    });
    await requestRecoveryChangeCode(db, sealing, { userId, secret, ...at });
    return confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail,
      code: await codeTo(recoveryEmail, 'recovery_email_code'),
      signInCode: await codeTo(email, 'recovery_change_code'),
      secret,
      ...at,
    });
  };
  const askChange = (userId, email, now) =>
    requestEmailChangeCode(db, sealing, {
      userId,
      email,
      secret,
      ...(now ? { now } : {}),
    });
  const change = async (userId, email, codes, now) => {
    const { token } = await createSession(db, { userId, deviceLabel: 'Here' });
    const { sessionId } = await resolveSession(db, token, new Date());
    return changeEmail(db, sealing, {
      userId,
      email,
      secret,
      keepSessionId: sessionId,
      ...codes,
      ...(now ? { now } : {}),
    });
  };
  /** Both codes asked for and right. */
  const move = async (userId, email, now) => {
    const before = await me(userId);
    await askChange(userId, email, now);
    return change(
      userId,
      email,
      {
        code: await codeTo(email, 'email_change_code'),
        signInCode: await codeTo(before.email, 'email_change_approval_code'),
      },
      now,
    );
  };
  const recover = async (signInEmail, recoveryEmail, newEmail) => {
    await startEmailRecovery(db, sealing, { signInEmail, secret });
    assert.equal(
      await proposeRecoveredEmail(db, sealing, {
        signInEmail,
        recoveryCode: await codeTo(recoveryEmail, 'recovery_code'),
        newEmail,
        secret,
      }),
      'code_sent',
    );
    return confirmRecoveredEmail(db, sealing, {
      signInEmail,
      newEmail,
      code: await codeTo(newEmail, 'recovery_new_email_code'),
      secret,
    });
  };
  const staffStart = (userId, newEmail) =>
    startStaffRecovery(db, sealing, {
      staffUserId: STAFF,
      userId,
      newEmail,
      checks: 'Matched their last three tips and government ID',
      reason: 'Lost access to their email after a job change',
      secret,
    });
  const staffConfirm = async (signInEmail, newEmail) =>
    confirmRecoveredEmail(db, sealing, {
      signInEmail,
      newEmail,
      code: await codeTo(newEmail, 'recovery_new_email_code'),
      secret,
    });
  return {
    ...database,
    rows,
    mails,
    codeTo,
    account,
    me,
    addRecovery,
    askChange,
    change,
    move,
    recover,
    staffStart,
    staffConfirm,
  };
}

test('changing the sign-in email takes a code from the current address and one from the new', async (t) => {
  const { account, askChange, change, codeTo, me, mails } = await fresh(t);
  const userId = await account('me@example.com');
  assert.deepEqual(await askChange(userId, 'new@example.com'), {
    status: 'sent',
    signInCode: true,
  });
  const code = await codeTo('new@example.com', 'email_change_code');
  const approval = (await mails()).find(
    (m) => m.type === 'email_change_approval_code',
  );
  assert.equal(approval.to, 'me@example.com');
  assert.equal(approval.data.newEmailHint, 'n•••@example.com');
  const signInCode = approval.data.code;
  assert.equal(
    (await change(userId, 'new@example.com', { code })).status,
    'needs_sign_in_code',
  );
  assert.equal(
    (
      await change(userId, 'new@example.com', {
        code,
        signInCode: wrongFor(signInCode),
      })
    ).status,
    'invalid',
  );
  assert.equal((await me(userId)).email, 'me@example.com');
  // A mistyped code spends neither: both still work.
  assert.equal(
    (await change(userId, 'new@example.com', { code, signInCode })).status,
    'ok',
  );
  assert.equal((await me(userId)).email, 'new@example.com');
});

test('the current address’s code approves the one new address it named', async (t) => {
  const { account, askChange, change, codeTo } = await fresh(t);
  const userId = await account('me@example.com');
  await askChange(userId, 'first@example.com');
  const signInCode = await codeTo(
    'me@example.com',
    'email_change_approval_code',
  );
  // A code for the second address exists, but the current address approved the first.
  const other = await account('other@example.com');
  await askChange(other, 'second@example.com');
  const code = await codeTo('second@example.com', 'email_change_code');
  assert.equal(
    (await change(userId, 'second@example.com', { code, signInCode })).status,
    'invalid',
  );
});

test('when one of the two codes can’t be sent, neither is', async (t) => {
  const { account, askChange, count } = await fresh(t);
  const userId = await account('me@example.com');
  const other = await account('other@example.com');
  for (let i = 0; i < 3; i++)
    assert.equal((await askChange(other, 'busy@example.com')).status, 'sent');
  const before = await count('email_codes');
  assert.equal(
    (await askChange(userId, 'busy@example.com')).status,
    'rate_limited',
  );
  assert.equal(await count('email_codes'), before);
});

test('an account with no proven address yet needs the new address’s code only', async (t) => {
  const { account, askChange, change, codeTo, pool } = await fresh(t);
  const userId = await account('me@example.com');
  await pool.query(
    'UPDATE users SET email = NULL, email_verified_at = NULL WHERE id = $1',
    [userId],
  );
  assert.deepEqual(await askChange(userId, 'first@example.com'), {
    status: 'sent',
    signInCode: false,
  });
  assert.equal(
    (
      await change(userId, 'first@example.com', {
        code: await codeTo('first@example.com', 'email_change_code'),
      })
    ).status,
    'ok',
  );
});

test('for 72 hours after the sign-in email changes, the recovery email can’t be added, changed or removed', async (t) => {
  const { db, account, addRecovery, move, me, count, codeTo } = await fresh(t);
  const userId = await account('me@example.com');
  assert.equal(await addRecovery(userId, 'safe@example.com'), 'confirmed');
  const start = new Date();
  const moved = new Date(start.getTime() + HOUR);
  assert.equal((await move(userId, 'new@example.com', moved)).status, 'ok');
  const until = new Date(moved.getTime() + HOLD);
  const during = new Date(until.getTime() - 1000);
  const before = await count('email_codes');
  const held = { status: 'held', until };
  assert.deepEqual(
    await requestRecoveryChangeCode(db, sealing, {
      userId,
      secret,
      now: during,
    }),
    held,
  );
  assert.deepEqual(
    await requestRecoveryEmailCode(db, sealing, {
      userId,
      recoveryEmail: 'theirs@example.com',
      secret,
      now: during,
    }),
    held,
  );
  assert.equal(await count('email_codes'), before, 'no code was sent');
  assert.deepEqual(
    await confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'theirs@example.com',
      code: '000000',
      signInCode: '000000',
      secret,
      now: during,
    }),
    held,
  );
  assert.deepEqual(
    await removeRecoveryEmail(db, {
      userId,
      signInCode: '000000',
      secret,
      now: during,
    }),
    held,
  );
  assert.deepEqual(await recoveryEmailState(db, userId, during), {
    email: 'safe@example.com',
    heldUntil: until,
  });
  assert.equal((await me(userId)).recovery_email, 'safe@example.com');

  assert.deepEqual(await recoveryEmailState(db, userId, until), {
    email: 'safe@example.com',
    heldUntil: null,
  });
  await requestRecoveryChangeCode(db, sealing, { userId, secret, now: until });
  assert.equal(
    await removeRecoveryEmail(db, {
      userId,
      signInCode: await codeTo('new@example.com', 'recovery_change_code'),
      secret,
      now: until,
    }),
    'removed',
  );
});

test('an account whose sign-in inbox is gone still moves through its recovery email', async (t) => {
  const { db, account, addRecovery, recover, me } = await fresh(t);
  const userId = await account('gone@example.com');
  await addRecovery(userId, 'safe@example.com');
  // Nothing sent to gone@example.com is read here: only the recovery and new addresses' codes.
  assert.equal(
    (await recover('gone@example.com', 'safe@example.com', 'new@example.com'))
      .status,
    'pending',
  );
  assert.equal(
    await completeDueRecoveries(db, sealing, new Date(Date.now() + 25 * HOUR)),
    1,
  );
  assert.deepEqual(await me(userId), {
    email: 'new@example.com',
    recovery_email: 'safe@example.com',
    ok: true,
  });
});

test('the first recovery email also takes a code from the sign-in email, and a notice goes there', async (t) => {
  const { db, account, codeTo, mails, me } = await fresh(t);
  const userId = await account('me@example.com');
  await requestRecoveryEmailCode(db, sealing, {
    userId,
    recoveryEmail: 'safe@example.com',
    secret,
  });
  const code = await codeTo('safe@example.com', 'recovery_email_code');
  const confirm = (signInCode) =>
    confirmRecoveryEmail(db, sealing, {
      userId,
      recoveryEmail: 'safe@example.com',
      code,
      secret,
      ...(signInCode ? { signInCode } : {}),
    });
  const notices = async () =>
    (await mails()).filter((m) => m.type === 'recovery_email_set_notice');
  assert.equal(await confirm(), 'needs_sign_in_code');
  assert.equal((await me(userId)).recovery_email, null);
  assert.deepEqual(await notices(), []);
  await requestRecoveryChangeCode(db, sealing, { userId, secret });
  assert.equal(
    await confirm(await codeTo('me@example.com', 'recovery_change_code')),
    'confirmed',
  );
  assert.equal((await me(userId)).recovery_email, 'safe@example.com');
  assert.deepEqual(
    (await notices()).map(({ to, data }) => ({ to, data })),
    [
      {
        to: 'me@example.com',
        data: { how: 'added', recoveryEmailHint: 's•••@example.com' },
      },
    ],
  );
});

test('replacing a recovery email says it was changed', async (t) => {
  const { account, addRecovery, mails } = await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await addRecovery(userId, 'safer@example.com');
  assert.deepEqual(
    (await mails())
      .filter((m) => m.type === 'recovery_email_set_notice')
      .map((m) => m.data.how)
      .sort(),
    ['added', 'changed'],
  );
});

test('a recovery staff started is not the session’s to cancel; the person’s own still is', async (t) => {
  const { db, account, addRecovery, recover, staffStart, staffConfirm, mails } =
    await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  assert.equal(await staffStart(userId, 'found@example.com'), 'code_sent');
  assert.equal(await cancelEmailRecoveries(db, userId), 0, 'not yet proven');
  assert.equal(
    (await staffConfirm('me@example.com', 'found@example.com')).status,
    'pending',
  );
  await recover('me@example.com', 'safe@example.com', 'mine@example.com');
  assert.deepEqual(
    (await pendingEmailRecoveries(db, userId))
      .map((r) => [r.newEmailHint, r.startedBy])
      .sort(),
    [
      ['f•••@example.com', 'staff'],
      ['m•••@example.com', 'self'],
    ],
  );
  assert.equal(await cancelEmailRecoveries(db, userId), 1);
  assert.deepEqual(
    (await pendingEmailRecoveries(db, userId)).map((r) => r.startedBy),
    ['staff'],
  );
  // The email about it says who to write to, not to cancel in Settings.
  assert.deepEqual(
    (await mails())
      .filter((m) => m.type === 'recovery_started_notice')
      .map((m) => m.data.byStaff ?? false)
      .sort(),
    [false, true],
  );
});

test('a recovery the person starts leaves one staff started in place', async (t) => {
  const { db, account, addRecovery, staffStart, staffConfirm, codeTo } =
    await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await staffStart(userId, 'found@example.com');
  await startEmailRecovery(db, sealing, {
    signInEmail: 'me@example.com',
    secret,
  });
  await proposeRecoveredEmail(db, sealing, {
    signInEmail: 'me@example.com',
    recoveryCode: await codeTo('safe@example.com', 'recovery_code'),
    newEmail: 'mine@example.com',
    secret,
  });
  assert.equal(
    (await staffConfirm('me@example.com', 'found@example.com')).status,
    'pending',
  );
});

test('a finished staff recovery clears the recovery email and ends any other recovery', async (t) => {
  const { db, account, addRecovery, recover, staffStart, staffConfirm, me } =
    await fresh(t);
  const userId = await account('me@example.com');
  await addRecovery(userId, 'safe@example.com');
  await staffStart(userId, 'found@example.com');
  await staffConfirm('me@example.com', 'found@example.com');
  // The same account, waiting out its own hold an hour behind.
  await recover('me@example.com', 'safe@example.com', 'mine@example.com');
  await db.$client.query(
    `UPDATE email_recoveries SET effective_at = effective_at + interval '1 hour' WHERE started_by = 'self'`,
  );
  const due = new Date(Date.now() + 24 * HOUR + 60_000);
  assert.equal(await completeDueRecoveries(db, sealing, due), 1);
  assert.deepEqual(await me(userId), {
    email: 'found@example.com',
    recovery_email: null,
    ok: false,
  });
  assert.equal(
    await completeDueRecoveries(
      db,
      sealing,
      new Date(due.getTime() + 2 * HOUR),
    ),
    0,
  );
  assert.equal((await me(userId)).email, 'found@example.com');
});
