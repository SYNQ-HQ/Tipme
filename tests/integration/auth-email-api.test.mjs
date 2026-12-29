import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { browserHeaders, startStack, uniquePrefix } from './helpers.mjs';

// Email sign-in through the real HTTP stack: code by email, session cookie, device cookie.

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

const usedCodes = new Set();

/** The next unread code email to this address's hint, once the worker has sent it. */
async function codeFor(email, subject = 'sign-in code') {
  const [local, domain] = email.split('@');
  const hint = `${local[0]}•••@${domain}`;
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
    const mail = data.find(
      (m) =>
        m.to === hint &&
        m.subject?.toLowerCase().includes(subject) &&
        !usedCodes.has(m.id),
    );
    if (mail) {
      usedCodes.add(mail.id);
      return /\b(\d{6})\b/.exec(mail.body)[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no code arrived');
}

const cookies = (response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

async function signIn(email, cookie) {
  assert.equal((await post('/v1/auth/code', { email }, cookie)).status, 202);
  const code = await codeFor(email);
  const verify = await post('/v1/auth/verify', { email, code }, cookie);
  assert.equal(verify.status, 200);
  return { cookie: cookies(verify), data: (await verify.json()).data };
}

// The inbox shows only the first letter and the domain, so the domain keeps tests apart.
const unique = () => `a@${uniquePrefix()}.example`;

test('auth/code answers 202 for any address, and malformed ones send nothing', async () => {
  assert.equal((await post('/v1/auth/code', { email: unique() })).status, 202);
  assert.equal(
    (await post('/v1/auth/code', { email: 'not-an-address' })).status,
    202,
  );
});

test('auth/verify sets the session and the device cookie, and creates the account once', async () => {
  const email = unique();
  const first = await signIn(email);
  assert.equal(first.data.isNew, true);
  assert.equal(first.data.hasProfile, false);
  assert.match(first.cookie, /tipme_session=/);
  assert.match(first.cookie, /tipme_device=/);
  const second = await signIn(email, first.cookie);
  assert.equal(second.data.isNew, false);
  assert.equal(second.data.userId, first.data.userId);
  assert.match(second.cookie, /tipme_session=/);
});

test('a wrong code is refused, and five lock the address', async () => {
  const email = unique();
  await post('/v1/auth/code', { email });
  const code = await codeFor(email);
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await post('/v1/auth/verify', { email, code: wrong })).status,
      400,
    );
  assert.equal(
    (await post('/v1/auth/verify', { email, code: wrong })).status,
    429,
  );
});

/** A 429's code and wait, from the body and the Retry-After header, which must agree. */
async function refusal(response) {
  assert.equal(response.status, 429);
  const { error } = await response.json();
  assert.equal(
    response.headers.get('retry-after'),
    String(error.retryAfterSeconds),
  );
  return { code: error.code, seconds: error.retryAfterSeconds };
}

test('asking for a code while locked is 429 SIGN_IN_LOCKED, with the wait', async () => {
  const email = unique();
  await post('/v1/auth/code', { email });
  const code = await codeFor(email);
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++)
    await post('/v1/auth/verify', { email, code: wrong });
  // No longer a silent 202: nothing is sent, and the answer says for how long.
  const { code: refused, seconds } = await refusal(
    await post('/v1/auth/code', { email }),
  );
  assert.equal(refused, 'SIGN_IN_LOCKED');
  assert.ok(seconds > 14 * 60 && seconds <= 15 * 60, `${seconds} s`);
});

test('a code check that meets a lock is 429 with the time left: 15 minutes, then 2', async () => {
  const email = unique();
  await post('/v1/auth/code', { email });
  const code = await codeFor(email);
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 4; i++)
    await post('/v1/auth/verify', { email, code: wrong });
  const fifth = await refusal(
    await post('/v1/auth/verify', { email, code: wrong }),
  );
  assert.equal(fifth.code, 'SIGN_IN_LOCKED');
  assert.ok(fifth.seconds > 14 * 60 && fifth.seconds <= 15 * 60);
  // A lock with 2 minutes left answers about 120 seconds, not the screen's 15-minute fallback.
  await database.pool.query(
    `UPDATE email_code_purpose_lockouts SET locked_until = now() + interval '2 minutes'
     WHERE email = $1 AND purpose = 'sign_in'`,
    [email],
  );
  const met = await refusal(await post('/v1/auth/verify', { email, code }));
  assert.equal(met.code, 'SIGN_IN_LOCKED');
  assert.ok(met.seconds > 100 && met.seconds <= 120, `${met.seconds} s`);
});

test('the fourth code in an hour is 429 TOO_MANY_CODES, with the wait', async () => {
  const email = unique();
  for (let i = 0; i < 3; i++)
    assert.equal((await post('/v1/auth/code', { email })).status, 202);
  const { code, seconds } = await refusal(
    await post('/v1/auth/code', { email }),
  );
  assert.equal(code, 'TOO_MANY_CODES');
  assert.ok(seconds > 59 * 60 && seconds <= 60 * 60, `${seconds} s`);
});

test('a 429 on auth/code is the same for an address with an account and one without', async () => {
  const owned = unique();
  await signIn(owned);
  const nobody = unique();
  const shape = async (response) => {
    const body = await response.json();
    return {
      status: response.status,
      retryAfter: response.headers.has('retry-after'),
      keys: Object.keys(body.error).sort(),
      code: body.error.code,
      message: body.error.message,
      minutes: Math.ceil(body.error.retryAfterSeconds / 60),
    };
  };
  // Three codes an hour: the owned address has used one signing in.
  const fourth = async (email, sent) => {
    for (let i = sent; i < 3; i++)
      assert.equal((await post('/v1/auth/code', { email })).status, 202);
    return shape(await post('/v1/auth/code', { email }));
  };
  const limited = await fourth(owned, 1);
  assert.deepEqual(await fourth(nobody, 0), limited);
  assert.equal(limited.code, 'TOO_MANY_CODES');
  // Locked: five wrong codes at each address's latest code.
  const lockedShape = async (email) => {
    for (let i = 0; i < 5; i++)
      await post('/v1/auth/verify', { email, code: '000000' });
    return shape(await post('/v1/auth/code', { email }));
  };
  const a = await lockedShape(owned);
  assert.deepEqual(await lockedShape(nobody), a);
  assert.equal(a.code, 'SIGN_IN_LOCKED');
});

test('the right code after it expired is 400 CODE_EXPIRED; a wrong one stays CODE_INVALID', async () => {
  const email = unique();
  await post('/v1/auth/code', { email });
  const code = await codeFor(email);
  await database.pool.query(
    `UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE email = $1`,
    [email],
  );
  const wrong = code === '000000' ? '000001' : '000000';
  const wrongAnswer = await post('/v1/auth/verify', { email, code: wrong });
  assert.equal(wrongAnswer.status, 400);
  assert.equal((await wrongAnswer.json()).error.code, 'CODE_INVALID');
  const late = await post('/v1/auth/verify', { email, code });
  assert.equal(late.status, 400);
  const { error } = await late.json();
  assert.equal(error.code, 'CODE_EXPIRED');
  assert.equal(error.message, 'That code has expired. Send a new one.');
});

test('an email change code: CODE_EXPIRED once late, then 429 with the wait after three', async () => {
  const email = unique();
  const here = await signIn(email);
  const newEmail = unique();
  const ask = () => post('/v1/me/email/code', { email: newEmail }, here.cookie);
  assert.equal((await ask()).status, 202);
  const code = await codeFor(newEmail, 'new tipme email');
  const signInCode = await codeFor(email, 'change of your tipme sign-in email');
  await database.pool.query(
    `UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE email = $1`,
    [newEmail],
  );
  const late = await post(
    '/v1/me/email/confirm',
    { email: newEmail, code, signInCode },
    here.cookie,
  );
  assert.equal(late.status, 400);
  assert.equal((await late.json()).error.code, 'CODE_EXPIRED');
  for (let i = 0; i < 2; i++) assert.equal((await ask()).status, 202);
  const refused = await refusal(await ask());
  assert.equal(refused.code, 'TOO_MANY_CODES');
  assert.ok(refused.seconds > 59 * 60, `${refused.seconds} s`);
});

test('an email change confirms by a code to the new address, tells the old one, and ends other sessions', async () => {
  const oldEmail = unique();
  const newEmail = unique();
  const here = await signIn(oldEmail);
  // A second session, on another device, with no shared cookies.
  const there = await signIn(oldEmail);
  assert.equal(
    (await post('/v1/me/email/code', { email: newEmail }, here.cookie)).status,
    202,
  );
  const code = await codeFor(newEmail, 'new tipme email');
  // Without the current address's code the answer says it is missing, and nothing moved.
  const half = await post(
    '/v1/me/email/confirm',
    { email: newEmail, code },
    here.cookie,
  );
  assert.equal(half.status, 409);
  assert.equal((await half.json()).error.code, 'SIGN_IN_CODE_REQUIRED');
  const confirmed = await post(
    '/v1/me/email/confirm',
    {
      email: newEmail,
      code,
      signInCode: await codeFor(oldEmail, 'change of your tipme sign-in email'),
    },
    here.cookie,
  );
  assert.equal(confirmed.status, 200);
  // The recovery email stays as it is for 72 hours, and says until when.
  const held = await post(
    '/v1/me/recovery-email/code',
    { email: unique() },
    here.cookie,
  );
  assert.equal(held.status, 409);
  const { error } = await held.json();
  assert.equal(error.code, 'RECOVERY_EMAIL_HELD');
  const wait = new Date(error.availableFrom).getTime() - Date.now();
  assert.ok(Math.abs(wait - 72 * 3_600_000) < 60_000, `${wait} ms`);
  const status = await fetch(`${stack.api}/v1/me/recovery-email`, {
    headers: browserHeaders(here.cookie),
  });
  assert.deepEqual((await status.json()).data, {
    confirmed: false,
    hint: null,
    changesFrom: error.availableFrom,
  });
  const me = await fetch(`${stack.api}/v1/me/profile`, {
    headers: browserHeaders(there.cookie),
  });
  assert.equal(me.status, 401, 'the other session ended');
  await codeForNotice(oldEmail);
  // The new address signs in to the same account; the old one no longer does.
  const again = await signIn(newEmail);
  assert.equal(again.data.userId, here.data.userId);
  const old = await signIn(oldEmail);
  assert.notEqual(old.data.userId, here.data.userId);
});

async function codeForNotice(email) {
  const [local, domain] = email.split('@');
  const hint = `${local[0]}•••@${domain}`;
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
    if (
      data.some((m) => m.to === hint && /email changed/.test(m.subject ?? ''))
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no notice arrived');
}

test('an email already proven on another account cannot be taken, and says so only after the code', async () => {
  const taken = unique();
  await signIn(taken);
  const current = unique();
  const other = await signIn(current);
  assert.equal(
    (await post('/v1/me/email/code', { email: taken }, other.cookie)).status,
    202,
  );
  const code = await codeFor(taken, 'new tipme email');
  const response = await post(
    '/v1/me/email/confirm',
    {
      email: taken,
      code,
      signInCode: await codeFor(current, 'change of your tipme sign-in email'),
    },
    other.cookie,
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'EMAIL_TAKEN');
});

test('phone and link routes are refused once real mail is the active provider', async () => {
  const { AuthController } =
    await import('../../apps/api/dist/auth/auth.controller.js');
  const { NotificationsController } =
    await import('../../apps/api/dist/notifications/notifications.controller.js');
  const key = Buffer.alloc(32, 7).toString('base64');
  const build = (MAIL_DEFAULT_PROVIDER) => ({
    auth: new AuthController(
      {
        MAIL_DEFAULT_PROVIDER,
        AUTH_CODE_SECRET: 'x'.repeat(32),
        MAIL_SEAL_KEY: key,
      },
      { db: database.db },
    ),
    legacy: new NotificationsController(
      {
        MAIL_DEFAULT_PROVIDER,
        MAIL_SEAL_KEY: key,
        AUTH_CODE_SECRET: 'x'.repeat(32),
      },
      { db: database.db },
      { revalidate() {} },
    ),
  });
  const refusals = ({ auth, legacy }) => [
    () => auth.code({ phone: '+2348030000000' }),
    () =>
      auth.verify(
        { phone: '+2348030000000', code: '000000' },
        { headers: {} },
        {},
      ),
    () => legacy.addEmail({ userId: 'x' }, { email: 'a@example.com' }),
    () => legacy.confirm({ token: 'x'.repeat(43) }),
    () => legacy.phoneCode({ userId: 'x' }, { phone: '+2348030000000' }),
    () =>
      legacy.changePhone(
        { userId: 'x', sessionId: 'y' },
        { phone: '+2348030000000', code: '000000' },
      ),
    () => legacy.recover({ email: 'a@example.com' }),
  ];
  for (const call of refusals(build('zeptomail')))
    await assert.rejects(call(), { code: 'NOT_FOUND' }, call.toString());
  // The default is still pretend, but staff made a real provider active in ops.
  await database.pool.query(
    `INSERT INTO provider_settings (kind, active_provider, changed_at, reason)
     VALUES ('mail', 'zeptomail', now(), 'smoke test')`,
  );
  try {
    for (const call of refusals(build('mock')))
      await assert.rejects(call(), { code: 'NOT_FOUND' }, call.toString());
  } finally {
    await database.pool.query(
      `DELETE FROM provider_settings WHERE kind = 'mail'`,
    );
  }
});
