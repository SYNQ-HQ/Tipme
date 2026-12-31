import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mailSealing,
  requestEmailSignInCode,
  verifyEmailSignInCode,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';

const sealing = mailSealing(Buffer.alloc(32, 7));
const secret = 'test-auth-code-secret-at-least-32-chars!';
const DEVICE = 'device-hash-1';
const MIN = 60_000;
const wrongFor = (code) => (code === '000000' ? '000001' : '000000');

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const request = (email, now) =>
    requestEmailSignInCode(db, sealing, {
      email,
      secret,
      ...(now ? { now } : {}),
    });
  const mails = (limit = 5) => queuedMail(db, sealing, { limit });
  const latestCode = async () =>
    (await mails(20)).find((m) => m.type === 'sign_in_code').data.code;
  const verify = (email, code, extra = {}) =>
    verifyEmailSignInCode(db, sealing, {
      email,
      code,
      secret,
      deviceHash: DEVICE,
      webOrigin: 'https://usetipme.xyz',
      ...extra,
    });
  const signIn = async (email, extra) => {
    await request(email);
    return verify(email, await latestCode(), extra);
  };
  return { ...database, rows, request, mails, latestCode, verify, signIn };
}

test('a code signs in, creating the account with a verified email', async (t) => {
  const { signIn, rows } = await fresh(t);
  const result = await signIn('New.Person@Example.com');
  assert.equal(result.status, 'ok');
  assert.equal(result.created, true);
  const [user] = await rows(
    'SELECT email, email_verified_at IS NOT NULL AS verified, phone_e164 FROM users WHERE id = $1',
    [result.userId],
  );
  assert.deepEqual(user, {
    email: 'new.person@example.com',
    verified: true,
    phone_e164: null,
  });
  const again = await signIn('new.person@example.com');
  assert.deepEqual(
    [again.status, again.userId, again.created],
    ['ok', result.userId, false],
  );
});

test('the answer is the same for unknown, known and malformed addresses', async (t) => {
  const { signIn, request, count } = await fresh(t);
  await signIn('known@example.com');
  // `unowned` is for the API's spike alert only; the API answers 202 to all three.
  assert.deepEqual(await request('known@example.com'), {
    status: 'sent',
    unowned: false,
  });
  assert.deepEqual(await request('unknown@example.com'), {
    status: 'sent',
    unowned: true,
  });
  const before = await count('email_codes');
  assert.deepEqual(await request('not an address'), {
    status: 'sent',
    unowned: false,
  });
  assert.equal(await count('email_codes'), before, 'nothing stored');
});

test('three codes an hour, then rate limited', async (t) => {
  const { request } = await fresh(t);
  for (let i = 0; i < 3; i++)
    assert.equal((await request('a@example.com')).status, 'sent');
  assert.equal((await request('a@example.com')).status, 'rate_limited');
  assert.equal((await request('b@example.com')).status, 'sent');
});

test('three codes an hour per inbox, however the address is written', async (t) => {
  const { request } = await fresh(t);
  for (const email of ['a+1@example.com', 'a@example.com', 'a+two@example.com'])
    assert.equal((await request(email)).status, 'sent', email);
  assert.equal((await request('a+3@example.com')).status, 'rate_limited');
  assert.equal((await request('a.b@gmail.com')).status, 'sent');
  assert.equal((await request('ab@googlemail.com')).status, 'sent');
  assert.equal((await request('a.b+x@gmail.com')).status, 'sent');
  assert.equal((await request('AB@gmail.com')).status, 'rate_limited');
});

test('five wrong codes lock for fifteen minutes', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  await request('a@example.com');
  const code = await latestCode();
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 4; i++)
    assert.equal((await verify('a@example.com', wrong)).status, 'invalid');
  assert.equal((await verify('a@example.com', wrong)).status, 'locked');
  assert.equal((await verify('a@example.com', code)).status, 'locked');
  const asked = await request('a@example.com');
  assert.equal(asked.status, 'locked');
  // When a new code can be asked for: the lock's end, about 15 minutes away.
  const left = asked.retryAt.getTime() - Date.now();
  assert.ok(left > 14 * 60_000 && left <= 15 * 60_000, `${left} ms left`);
  const later = new Date(Date.now() + 16 * 60_000);
  assert.equal(
    (await verify('a@example.com', code, { now: later })).status,
    'expired',
  );
});

test('only the latest code works, and only once', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  await request('a@example.com');
  const first = await latestCode();
  await new Promise((r) => setTimeout(r, 5));
  await request('a@example.com');
  const second = await latestCode();
  if (first !== second)
    assert.equal((await verify('a@example.com', first)).status, 'invalid');
  assert.equal((await verify('a@example.com', second)).status, 'ok');
  assert.equal((await verify('a@example.com', second)).status, 'invalid');
});

test('an expired code is refused', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  await request('a@example.com');
  const later = new Date(Date.now() + 11 * 60_000);
  assert.equal(
    (await verify('a@example.com', await latestCode(), { now: later })).status,
    'expired',
  );
});

test('an unverified claim of the address on another account is cleared and never signed into', async (t) => {
  const { signIn, rows, pool } = await fresh(t);
  const ATTACKER = '00000000-0000-7000-8000-000000007b11';
  await pool.query(
    `UPDATE users SET email = 'victim@example.com', email_verified_at = NULL WHERE id = $1`,
    [ATTACKER],
  );
  const result = await signIn('victim@example.com');
  assert.equal(result.status, 'ok');
  assert.notEqual(result.userId, ATTACKER);
  const [attacker] = await rows('SELECT email FROM users WHERE id = $1', [
    ATTACKER,
  ]);
  assert.equal(attacker.email, null);
});

test('a pending confirmation link for the address stops working once someone proves it', async (t) => {
  const { signIn, rows, pool } = await fresh(t);
  const OTHER = '00000000-0000-7000-8000-000000007b11';
  await pool.query(
    `INSERT INTO email_tokens (token_sha256, user_id, email, purpose, expires_at)
     VALUES ('abc', $1, 'victim@example.com', 'verify', now() + interval '1 day')`,
    [OTHER],
  );
  await signIn('victim@example.com');
  assert.deepEqual(
    await rows(`SELECT 1 FROM email_tokens WHERE token_sha256 = 'abc'`),
    [],
  );
});

test('the first sign-in gets a welcome, not a notice', async (t) => {
  const { signIn, mails } = await fresh(t);
  const result = await signIn('a@example.com');
  const types = async () => (await mails(50)).map((m) => m.type);
  assert.ok((await types()).includes('welcome'));
  assert.ok(!(await types()).includes('new_sign_in_notice'));
  assert.equal(result.created, true);
});

test('a sign-in from a new device sends a notice', async (t) => {
  const { signIn, mails, pool } = await fresh(t);
  const first = await signIn('a@example.com');
  await pool.query(
    `INSERT INTO sessions (id, user_id, token_sha256, device_hash, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, 't1', $2, now(), now(), now() + interval '1 day')`,
    [first.userId, DEVICE],
  );
  await signIn('a@example.com', { deviceLabel: 'Safari on iPhone' });
  assert.ok(
    !(await mails(50)).some((m) => m.type === 'new_sign_in_notice'),
    'seen before',
  );
  await signIn('a@example.com', {
    deviceHash: 'another-device',
    deviceLabel: 'Safari on iPhone',
  });
  const notice = (await mails(50)).find((m) => m.type === 'new_sign_in_notice');
  assert.equal(notice.data.deviceLabel, 'Safari on iPhone');
  // When it happened, so the email can say so (an ISO time, a moment ago).
  assert.match(notice.data.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Math.abs(Date.parse(notice.data.at) - Date.now()) < 60_000);
});

test('the code mail expires with the code, and the code is the only thing sealed in it', async (t) => {
  const { request, rows } = await fresh(t);
  await request('a@example.com');
  const [row] = await rows(
    `SELECT m.expires_at, c.expires_at AS code_expires, m.category, m.priority
       FROM mail_messages m, email_codes c WHERE m.type = 'sign_in_code'`,
  );
  assert.equal(row.expires_at.getTime(), row.code_expires.getTime());
  assert.equal(row.category, 'security');
  assert.equal(row.priority, 0);
});

test('deleting an account erases its email codes and lockouts', async (t) => {
  const { signIn, request, verify, latestCode, count, db } = await fresh(t);
  const { deleteAccount } = await import('../../dist/index.js');
  const { userId } = await signIn('gone@example.com');
  await request('gone@example.com');
  // A wrong guess leaves a count behind for deletion to erase.
  await verify('gone@example.com', wrongFor(await latestCode()));
  await deleteAccount(db, { userId, sealing });
  assert.equal(await count('email_codes'), 0);
  assert.equal(await count('email_code_purpose_lockouts'), 0);
});

test('staff can be granted by email, and sign in to that same account', async (t) => {
  const { signIn, db } = await fresh(t);
  const { grantOwner } = await import('../../dist/index.js');
  const { userId } = await grantOwner(db, { email: 'Owner@Example.com' });
  const result = await signIn('owner@example.com');
  assert.equal(result.userId, userId);
  const again = await grantOwner(db, { email: 'owner@example.com' });
  assert.equal(again.userId, userId, 'an existing account is reused');
});

test('guesses when no code is live don’t lock anyone out', async (t) => {
  const { verify } = await fresh(t);
  for (let i = 0; i < 8; i++)
    assert.equal(
      (await verify('victim@example.com', '000000')).status,
      'invalid',
    );
});

test('codes for changing an email don’t use up the sign-in allowance', async (t) => {
  const { db, signIn, request } = await fresh(t);
  const { requestEmailChangeCode } = await import('../../dist/index.js');
  const { userId } = await signIn('attacker@example.com');
  for (let i = 0; i < 3; i++)
    await requestEmailChangeCode(db, sealing, {
      userId,
      email: 'victim@example.com',
      secret,
    });
  assert.equal((await request('victim@example.com')).status, 'sent');
});

test('old codes and quiet lockout rows are purged; a live lock stays', async (t) => {
  const { db, request, count, pool } = await fresh(t);
  const { purgeEmailCodes } = await import('../../dist/index.js');
  await request('a@example.com');
  await pool.query(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures, locked_until)
     VALUES ('old@example.com', 'sign_in', 2, NULL),
            ('locked@example.com', 'sign_in', 0, now() + interval '10 minutes')`,
  );
  // Rows the previous release may still write while both run (dropped in a later release).
  await pool.query(
    `INSERT INTO email_code_lockouts (email, failures, locked_until)
     VALUES ('legacy@example.com', 2, NULL)`,
  );
  assert.equal(await purgeEmailCodes(db, new Date()), 1, 'the stale counter');
  assert.equal(await count('email_code_lockouts'), 0, 'old counts go');
  assert.equal(await count('email_codes'), 1, 'a fresh code stays');
  await purgeEmailCodes(db, new Date(Date.now() + 2 * 86_400_000));
  assert.equal(await count('email_codes'), 0);
  const { rows } = await pool.query(
    `SELECT email FROM email_code_purpose_lockouts`,
  );
  assert.deepEqual(rows, []);
});

test('changing email ends any pending confirmation link, so it can’t move the account back', async (t) => {
  const { db, signIn, mails, pool } = await fresh(t);
  const {
    changeEmail,
    requestEmailChangeCode,
    startEmailVerification,
    confirmEmail,
  } = await import('../../dist/index.js');
  const { userId } = await signIn('me@example.com');
  await startEmailVerification(db, {
    sealing,
    userId,
    email: 'attacker@example.com',
    webOrigin: 'https://usetipme.xyz',
  });
  const token = (await mails(50)).find(
    (m) => m.type === 'email_verification_link',
  ).data.token;
  await requestEmailChangeCode(db, sealing, {
    userId,
    email: 'safe@example.com',
    secret,
  });
  const codeOf = async (type) =>
    (await mails(50)).find((m) => m.type === type).data.code;
  const changed = await changeEmail(db, sealing, {
    userId,
    email: 'safe@example.com',
    code: await codeOf('email_change_code'),
    signInCode: await codeOf('email_change_approval_code'),
    secret,
    keepSessionId: '00000000-0000-7000-8000-000000000000',
  });
  assert.equal(changed.status, 'ok');
  assert.equal(await confirmEmail(db, { token }), 'invalid');
  const { rows } = await pool.query('SELECT email FROM users WHERE id = $1', [
    userId,
  ]);
  assert.equal(rows[0].email, 'safe@example.com');
});

test('a wrong code is forgotten once an hour passes without another', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  const t0 = new Date();
  await request('a@example.com', t0);
  const wrong = wrongFor(await latestCode());
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await verify('a@example.com', wrong, { now: t0 })).status,
      'invalid',
    );
  // 61 minutes on, the four old mistakes no longer count: the count starts again at 1.
  const later = new Date(t0.getTime() + 61 * MIN);
  await request('a@example.com', later);
  const code = await latestCode();
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await verify('a@example.com', wrongFor(code), { now: later })).status,
      'invalid',
      `wrong code ${i + 1} after the hour`,
    );
  assert.equal(
    (await verify('a@example.com', code, { now: later })).status,
    'ok',
  );
});

test('five wrong codes still lock when each comes within an hour of the last', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  const t0 = Date.now();
  const at = (minutes) => new Date(t0 + minutes * MIN);
  // 50 minutes apart: never an hour between two mistakes, so all five count.
  for (let i = 0; i < 5; i++) {
    await request('a@example.com', at(i * 50));
    const answer = await verify('a@example.com', wrongFor(await latestCode()), {
      now: at(i * 50),
    });
    assert.equal(
      answer.status,
      i < 4 ? 'invalid' : 'locked',
      `mistake ${i + 1}`,
    );
  }
  assert.equal((await request('a@example.com', at(210))).status, 'locked');
  assert.equal((await request('a@example.com', at(216))).status, 'sent');
});

/** The account the bank codes below are for. */
const bank = {
  owner: 'me',
  bankCode: '058',
  accountNumber: '0123456789',
  bankName: 'Guaranty Trust Bank',
};

test('wrong bank codes don’t lock sign-in, and a lock answers when to ask again', async (t) => {
  const { db, signIn, request, verify, latestCode } = await fresh(t);
  const { requestPayoutDestinationCode, spendPayoutDestinationCode } =
    await import('../../dist/index.js');
  const { userId } = await signIn('owner@example.com');
  assert.equal(
    (await requestPayoutDestinationCode(db, sealing, { userId, secret, bank }))
      .status,
    'sent',
  );
  const answers = [];
  for (let i = 0; i < 5; i++)
    answers.push(
      await spendPayoutDestinationCode(db, {
        userId,
        code: `99999${i}`,
        secret,
        bank,
      }),
    );
  assert.deepEqual(answers.slice(0, 4), Array(4).fill('invalid'));
  assert.equal(answers[4].status, 'locked');
  const locked = await requestPayoutDestinationCode(db, sealing, {
    userId,
    secret,
    bank,
  });
  assert.equal(locked.status, 'locked');
  assert.ok(locked.retryAt instanceof Date);
  // Sign-in has its own count: one wrong code there is the first, and the right one works.
  assert.equal((await request('owner@example.com')).status, 'sent');
  const code = await latestCode();
  assert.equal(
    (await verify('owner@example.com', wrongFor(code))).status,
    'invalid',
  );
  assert.equal((await verify('owner@example.com', code)).status, 'ok');
  // A right sign-in code clears only sign-in's count: the bank stays locked.
  assert.equal(
    (await requestPayoutDestinationCode(db, sealing, { userId, secret, bank }))
      .status,
    'locked',
  );
});

test('the fourth code in an hour is refused with when the oldest one ages out', async (t) => {
  const { request } = await fresh(t);
  const t0 = Date.now();
  for (const minutes of [0, 10, 20])
    assert.equal(
      (await request('a@example.com', new Date(t0 + minutes * MIN))).status,
      'sent',
    );
  const refused = await request('a@example.com', new Date(t0 + 30 * MIN));
  assert.equal(refused.status, 'rate_limited');
  assert.equal(refused.retryAt.getTime(), t0 + 60 * MIN);
  assert.equal(
    (await request('a@example.com', new Date(t0 + 60 * MIN + 1))).status,
    'sent',
  );
});

test('ten wrong guesses at once: four are judged, then the lock holds the rest', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  await request('a@example.com');
  const wrong = wrongFor(await latestCode());
  const answers = await Promise.all(
    Array.from({ length: 10 }, () => verify('a@example.com', wrong)),
  );
  const statuses = answers.map((a) => a.status).sort();
  // Counted in order: four invalid, the fifth sets the lock, and the five behind it meet it.
  assert.deepEqual(statuses, [
    ...Array(4).fill('invalid'),
    ...Array(6).fill('locked'),
  ]);
});

test('a right code that was waiting while the fifth wrong one locked is refused as locked', async (t) => {
  const { request, verify, latestCode, pool } = await fresh(t);
  await request('a@example.com');
  const code = await latestCode();
  const wrong = wrongFor(code);
  for (let i = 0; i < 4; i++)
    assert.equal((await verify('a@example.com', wrong)).status, 'invalid');
  // Hold the code row, so the fifth wrong code and the right one both arrive while it is busy.
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query(
      `SELECT id FROM email_codes WHERE email = $1 FOR UPDATE`,
      ['a@example.com'],
    );
    const fifth = verify('a@example.com', wrong);
    await new Promise((r) => setTimeout(r, 300));
    const right = verify('a@example.com', code);
    await new Promise((r) => setTimeout(r, 300));
    await holder.query('COMMIT');
    assert.equal((await fifth).status, 'locked');
    assert.equal(
      (await right).status,
      'locked',
      'the right code came too late',
    );
  } finally {
    holder.release();
  }
  assert.equal((await request('a@example.com')).status, 'locked');
});

test('the hour is exact: a wrong code 60 minutes after the last starts again at 1, a millisecond less adds to it', async (t) => {
  const { request, verify, latestCode, rows } = await fresh(t);
  const failures = async (email) =>
    (
      await rows(
        `SELECT failures FROM email_code_purpose_lockouts WHERE email = $1`,
        [email],
      )
    )[0]?.failures;
  const t0 = Date.now();
  for (const [email, gap] of [
    ['edge@example.com', 60 * MIN],
    ['inside@example.com', 60 * MIN - 1],
  ]) {
    await request(email, new Date(t0));
    const wrong = wrongFor(await latestCode());
    for (let i = 0; i < 4; i++)
      await verify(email, wrong, { now: new Date(t0) });
    assert.equal(await failures(email), 4);
    const later = new Date(t0 + gap);
    await request(email, later);
    await verify(email, wrongFor(await latestCode()), { now: later });
  }
  assert.equal(await failures('edge@example.com'), 1, 'at exactly 60 minutes');
  // 59:59.999 after the last: the fifth, so the lock is set and the count goes back to 0.
  assert.equal(await failures('inside@example.com'), 0);
});

test('wrong guesses at a code that has run out don’t count towards a lock', async (t) => {
  const { request, verify, latestCode } = await fresh(t);
  const t0 = Date.now();
  await request('a@example.com', new Date(t0));
  const code = await latestCode();
  const late = new Date(t0 + 11 * MIN);
  for (let i = 0; i < 8; i++)
    assert.equal(
      (await verify('a@example.com', wrongFor(code), { now: late })).status,
      'invalid',
    );
  assert.equal(
    (await verify('a@example.com', code, { now: late })).status,
    'expired',
  );
  assert.equal((await request('a@example.com', late)).status, 'sent');
});

test('a limit of 0 codes an hour sends none', async (t) => {
  const { db } = await fresh(t);
  const answer = await requestEmailSignInCode(db, sealing, {
    email: 'a@example.com',
    secret,
    codesPerHour: 0,
  });
  assert.equal(answer.status, 'rate_limited');
});

test('a check that meets a lock says when it ends: the fifth wrong code, and one with 2 minutes left', async (t) => {
  const { db, request, verify, latestCode, rows, signIn } = await fresh(t);
  const { requestPayoutDestinationCode, spendPayoutDestinationCode } =
    await import('../../dist/index.js');
  const t0 = Date.now();
  await request('a@example.com', new Date(t0));
  const wrong = wrongFor(await latestCode());
  for (let i = 0; i < 4; i++)
    await verify('a@example.com', wrong, { now: new Date(t0 + MIN) });
  const fifth = await verify('a@example.com', wrong, {
    now: new Date(t0 + MIN),
  });
  assert.equal(fifth.status, 'locked');
  assert.equal(fifth.retryAt?.getTime(), t0 + 16 * MIN);
  // A lock already running, with 2 minutes left: the answer carries its real end, not a guess.
  const ends = new Date(t0 + 30 * MIN);
  await rows(
    `UPDATE email_code_purpose_lockouts SET locked_until = $2 WHERE email = $1`,
    ['a@example.com', ends],
  );
  const met = await verify('a@example.com', wrong, {
    now: new Date(t0 + 28 * MIN),
  });
  assert.equal(met.status, 'locked');
  assert.equal(met.retryAt?.getTime(), ends.getTime());
  // The same from a spend that returns a bare answer, such as a bank code.
  const { userId } = await signIn('owner@example.com');
  await requestPayoutDestinationCode(db, sealing, { userId, secret, bank });
  await rows(
    `INSERT INTO email_code_purpose_lockouts (email, purpose, failures, locked_until)
     VALUES ('owner@example.com', 'payout_destination', 0, $1)`,
    [new Date(Date.now() + 2 * MIN)],
  );
  const spent = await spendPayoutDestinationCode(db, {
    userId,
    code: '123456',
    secret,
    bank,
  });
  assert.equal(spent.status, 'locked');
  assert.ok(spent.retryAt instanceof Date);
});
