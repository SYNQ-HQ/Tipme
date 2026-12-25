import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  invalidateFeatureSwitches,
  markAttemptInitiated,
  recordProviderEvent,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  AUTH_CODE_SECRET,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
  WEB,
} from './helpers.mjs';

// The withdrawal PIN on the app API (owner, 24 Dec 2026; ADR-0017): GET, POST code and PUT
// /v1/me/withdrawal-pin, and `pin` on POST /v1/me/withdrawals. Pretend money only.

const TOBI = DEMO_PROFILES[1];
const EMAIL = 'tobi-pin@example.com';
const PIN = '4826';
const HOUR = 3_600_000;

let database;
let stack;
let tobi;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  tobi = await signIn(stack.api, TOBI.phone);
  const { db } = database;
  const quote = await createQuote(db, {
    handle: 'tobi',
    tipMinor: 2000000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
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
    amountMinor: 2000000n,
    currency: 'NGN',
    providerFeeMinor: 3000n,
    signatureVerified: true,
    payload: {},
  });
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'withdrawal_pin', true);
  invalidateFeatureSwitches();
  await database.pool.query('DELETE FROM withdrawal_pins');
  await database.pool.query('DELETE FROM email_codes');
  await database.pool.query('DELETE FROM email_code_purpose_lockouts');
  await database.pool.query(
    `UPDATE users SET email = $2, email_verified_at = now(), email_changed_at = NULL
      WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [TOBI.id, EMAIL],
  );
});

const PATH = '/v1/me/withdrawal-pin';
const call = (method, path, body, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers:
      method === 'GET'
        ? { cookie: tobi.cookie }
        : { ...browserHeaders(tobi.cookie), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const withdraw = (pin, key = randomUUID()) =>
  call(
    'POST',
    '/v1/me/withdrawals',
    { amountMinor: '200000', ...(pin === undefined ? {} : { pin }) },
    { 'idempotency-key': key },
  );
async function refused(response, status, code, message) {
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.equal(response.status, status, code);
  if (message) assert.equal(error.message, message);
  return error;
}
/** Asks for a code through the route, then replaces its stored hash so the test knows it. */
async function emailCode(code = '123456') {
  const sent = await call('POST', `${PATH}/code`);
  assert.equal(sent.status, 202);
  assert.deepEqual((await sent.json()).data, { sent: true });
  await database.pool.query(
    `UPDATE email_codes SET code_hmac = $1
      WHERE id = (SELECT id FROM email_codes WHERE purpose = 'withdrawal_pin'
                  ORDER BY created_at DESC LIMIT 1)`,
    [
      createHmac('sha256', AUTH_CODE_SECRET)
        .update(`email:${EMAIL}:withdrawal_pin:${code}`)
        .digest('hex'),
    ],
  );
  return code;
}
const setPin = async (pin = PIN) =>
  call('PUT', PATH, { emailCode: await emailCode(), pin });
const state = async () => {
  const response = await call('GET', PATH);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  return (await response.json()).data;
};

test('signed out, or from another site: nothing', async () => {
  assert.equal((await fetch(`${stack.api}${PATH}`)).status, 401);
  for (const [method, path] of [
    ['POST', `${PATH}/code`],
    ['PUT', PATH],
  ])
    assert.equal(
      (
        await fetch(`${stack.api}${path}`, {
          method,
          headers: {
            cookie: tobi.cookie,
            origin: 'https://evil.example',
            'content-type': 'application/json',
          },
          body: '{}',
        })
      ).status,
      403,
      path,
    );
});

test('off: not required, the routes that set one are not there, withdrawals take no PIN', async () => {
  await setSwitch(database.pool, 'withdrawal_pin', false);
  assert.equal((await state()).required, false);
  await refused(await call('POST', `${PATH}/code`), 404, 'NOT_FOUND');
  await refused(
    await call('PUT', PATH, { emailCode: '123456', pin: PIN }),
    404,
    'NOT_FOUND',
  );
  assert.equal((await withdraw()).status, 201);
  assert.equal((await withdraw('9043')).status, 201);
});

test('set, withdraw, wrong tries, locked, a new PIN, the wait', async () => {
  await refused(
    await withdraw(PIN),
    409,
    'WITHDRAWAL_PIN_NOT_SET',
    'Set a withdrawal PIN first. You’ll enter it each time you withdraw.',
  );
  const set = await setPin();
  assert.equal(set.status, 200);
  assert.deepEqual((await set.json()).data, {
    required: true,
    set: true,
    locked: false,
    triesLeft: 5,
    withdrawalsFrom: null,
    resetFrom: null,
  });
  await refused(
    await withdraw(),
    409,
    'WITHDRAWAL_PIN_REQUIRED',
    'Enter your withdrawal PIN.',
  );
  const key = randomUUID();
  const paid = await withdraw(PIN, key);
  assert.equal(paid.status, 201);
  const { payoutId } = (await paid.json()).data;

  for (const left of [4, 3, 2, 1]) {
    const error = await refused(
      await withdraw('9043'),
      400,
      'WITHDRAWAL_PIN_WRONG',
      `That PIN isn’t right. ${left === 1 ? '1 try' : `${left} tries`} left.`,
    );
    assert.equal(error.triesLeft, left);
  }
  await refused(
    await withdraw('9043'),
    409,
    'WITHDRAWAL_PIN_LOCKED',
    'The wrong PIN was entered 5 times. Your balance is safe. Set a new PIN to withdraw again.',
  );
  assert.equal((await state()).locked, true);
  // The lost answer of the accepted one can still be asked for again.
  const again = await withdraw(PIN, key);
  assert.equal(again.status, 201);
  assert.equal((await again.json()).data.payoutId, payoutId);

  const before = Date.now();
  const reset = (await (await setPin('7391')).json()).data;
  const from = Date.parse(reset.withdrawalsFrom);
  assert.ok(from >= before + 24 * HOUR && from <= Date.now() + 24 * HOUR);
  const error = await refused(
    await withdraw('7391'),
    409,
    'WITHDRAWAL_PIN_WAIT',
    'You set a new PIN, so withdrawals wait 24 hours. This protects your money if someone else changed it.',
  );
  assert.equal(error.availableFrom, reset.withdrawalsFrom);
});

test('what setting one refuses', async () => {
  await refused(
    await call('PUT', PATH, { emailCode: '123456', pin: '1234' }),
    400,
    'WITHDRAWAL_PIN_TOO_EASY',
    'That PIN is too easy to guess. Try another.',
  );
  const shape = await refused(
    await call('PUT', PATH, { emailCode: '123456', pin: '48261' }),
    400,
    'VALIDATION_FAILED',
  );
  assert.deepEqual(shape.fields, ['pin']);
  await emailCode();
  await refused(
    await call('PUT', PATH, { emailCode: '654321', pin: PIN }),
    400,
    'CODE_INVALID',
  );
  await database.pool.query(
    `UPDATE email_codes SET expires_at = now() - interval '1 second'`,
  );
  await refused(
    await call('PUT', PATH, { emailCode: '123456', pin: PIN }),
    400,
    'CODE_EXPIRED',
  );
  await emailCode();
  for (let i = 0; i < 3; i += 1)
    await refused(
      await call('PUT', PATH, { emailCode: '654321', pin: PIN }),
      400,
      'CODE_INVALID',
    );
  const locked = await refused(
    await call('PUT', PATH, { emailCode: '654321', pin: PIN }),
    429,
    'SIGN_IN_LOCKED',
  );
  assert.ok(locked.retryAfterSeconds > 0);
  assert.equal((await state()).set, false);
  await database.pool.query(`UPDATE users SET email_verified_at = NULL`);
  await refused(
    await call('POST', `${PATH}/code`),
    409,
    'EMAIL_VERIFICATION_REQUIRED',
  );
});

test('the 72 hours after the sign-in email moved hold a replacement, with until when', async () => {
  assert.equal((await setPin()).status, 200);
  await emailCode();
  await database.pool.query(`UPDATE users SET email_changed_at = now()`);
  const { resetFrom } = await state();
  for (const response of [
    await call('POST', `${PATH}/code`),
    await call('PUT', PATH, { emailCode: '123456', pin: '7391' }),
  ]) {
    const error = await refused(
      response,
      409,
      'WITHDRAWAL_PIN_HELD',
      'Your sign-in email changed recently, so your PIN can’t be changed yet.',
    );
    assert.equal(error.availableFrom, resetFrom);
  }
  assert.equal((await withdraw(PIN)).status, 201);
});

test('a person’s tries with a PIN are also limited per minute, so checking can’t be used to load the server', async () => {
  assert.equal((await setPin()).status, 200);
  await database.pool.query(
    `UPDATE withdrawal_pins SET wait_until = now() + interval '1 hour'`,
  );
  const codes = [];
  for (let i = 0; i < 45; i += 1)
    codes.push((await (await withdraw(PIN)).json()).error.code);
  assert.ok(codes.includes('WITHDRAWAL_PIN_WAIT'));
  assert.ok(codes.includes('RATE_LIMITED'));
});

test('no PIN is ever logged', () => {
  const logs = JSON.stringify(stack.logs);
  for (const pin of [PIN, '9043', '7391'])
    assert.ok(!logs.includes(`"${pin}"`) && !logs.includes(`:${pin},`), pin);
});
