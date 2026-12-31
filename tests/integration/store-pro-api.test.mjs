import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, test } from 'node:test';
import { seedDemoProfiles } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  WEB,
  browserHeaders,
  signIn,
  startStack,
  setSwitch,
} from './helpers.mjs';

// Pro bought in the phone app, through the API (ADR-0019). Apple is a stand-in inside this process:
// its two addresses are answered here, and Google is not set up. Nothing reaches a real store.
const PRODUCT = 'xyz.usetipme.app.pro.month';
const DAY = 86_400_000;
const jws = (payload) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x`;
const sold = new Map();
let appleDown = false;
const sell = (id, account, { status = 1, days = 30 } = {}) =>
  sold.set(id, {
    environment: 'Sandbox',
    bundleId: 'xyz.usetipme.app',
    data: [
      {
        lastTransactions: [
          {
            originalTransactionId: id,
            status,
            signedTransactionInfo: jws({
              transactionId: id,
              originalTransactionId: id,
              productId: PRODUCT,
              bundleId: 'xyz.usetipme.app',
              type: 'Auto-Renewable Subscription',
              purchaseDate: Date.now() - 1000,
              expiresDate: Date.now() + days * DAY,
              appAccountToken: account,
              environment: 'Sandbox',
              price: 4900000,
              currency: 'NGN',
            }),
            signedRenewalInfo: jws({ autoRenewStatus: 1 }),
          },
        ],
      },
    ],
  });
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!url.hostname.endsWith('.apple.com')) return realFetch(input, init);
  if (appleDown) throw new TypeError('no route');
  const found =
    url.hostname === 'api.storekit-sandbox.apple.com' &&
    sold.get(url.pathname.split('/').at(-1));
  return found
    ? Response.json(found)
    : Response.json({ errorCode: 4040010 }, { status: 404 });
};

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const base64 = (text) => Buffer.from(text).toString('base64');
const ADA_PHONE = '+2348000000001';
const TOBI_PHONE = '+2348000000002';
let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  const store = {
    APPLE_STORE_ISSUER_ID: 'issuer',
    APPLE_STORE_KEY_ID: 'KEY1',
    APPLE_STORE_PRIVATE_KEY: base64(
      privateKey.export({ type: 'pkcs8', format: 'pem' }),
    ),
  };
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      PRO_BILLING_ENABLED: 'true',
      ...store,
    },
  });
});
after(async () => {
  globalThis.fetch = realFetch;
  await stack.stop();
  await database.close();
});

const sessions = new Map();
const session = (phone) => {
  if (!sessions.has(phone)) sessions.set(phone, signIn(stack.api, phone));
  return sessions.get(phone);
};
const pro = async (cookie) =>
  (
    await (
      await fetch(`${stack.api}/v1/me/pro`, { headers: { cookie } })
    ).json()
  ).data;
const send = async (cookie, body, headers = browserHeaders(cookie)) => {
  const response = await fetch(`${stack.api}/v1/me/pro/store-purchases`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};
const pageOf = async (handle) =>
  (
    await database.pool.query(
      'SELECT id FROM profiles WHERE handle_lower = $1',
      [handle],
    )
  ).rows[0].id;
const handleOf = async (cookie) =>
  (
    await (
      await fetch(`${stack.api}/v1/me/profile`, { headers: { cookie } })
    ).json()
  ).data.handle.toLowerCase();

test('the app is offered nothing until the switch is on, and nothing while live payments are held', async () => {
  const { cookie } = await session(TOBI_PHONE);
  assert.equal((await pro(cookie)).storeSales, null);
  await setSwitch(database.pool, 'pro_store_sales', true);
  const offer = (await pro(cookie)).storeSales;
  assert.deepEqual(offer, {
    account: await pageOf(await handleOf(cookie)),
    products: { apple: PRODUCT, google: null },
  });
  await setSwitch(database.pool, 'live_payments', false);
  try {
    assert.equal((await pro(cookie)).storeSales, null);
  } finally {
    await setSwitch(database.pool, 'live_payments', true);
  }
});

test('sending a purchase needs a session, the CSRF header and a known shape', async () => {
  const { cookie } = await session(TOBI_PHONE);
  const body = { store: 'apple', purchase: '5001' };
  assert.equal((await send(undefined, body)).status, 401);
  assert.equal(
    (
      await send(cookie, body, {
        origin: WEB,
        'content-type': 'application/json',
        cookie,
      })
    ).status,
    403,
  );
  assert.equal((await send(cookie, { ...body, plan: 'pro' })).status, 400);
  assert.equal((await send(cookie, { ...body, store: 'web' })).status, 400);
});

test('each refusal has its own answer, and none of them starts Pro', async () => {
  const { cookie } = await session(TOBI_PHONE);
  const mine = await pageOf(await handleOf(cookie));
  const { cookie: adas } = await session(ADA_PHONE);
  sell('5002', await pageOf(await handleOf(adas)));
  sell('5003', mine, { status: 2, days: -1 });
  for (const [body, status, code] of [
    [{ store: 'google', purchase: 'token' }, 404, 'STORE_SALES_OFF'],
    [{ store: 'apple', purchase: '5999' }, 404, 'STORE_PURCHASE_NOT_FOUND'],
    [{ store: 'apple', purchase: '5002' }, 409, 'STORE_PURCHASE_OTHER_ACCOUNT'],
    [{ store: 'apple', purchase: '5003' }, 409, 'STORE_PURCHASE_ENDED'],
  ]) {
    const answer = await send(cookie, body);
    assert.equal(answer.status, status, code);
    assert.equal(answer.body.error.code, code);
    // Said in plain words, and never the name of a store.
    assert.doesNotMatch(answer.body.error.message, /apple|google/i);
  }
  appleDown = true;
  try {
    const answer = await send(cookie, { store: 'apple', purchase: '5002' });
    assert.equal(answer.status, 503);
    assert.equal(answer.body.error.code, 'STORE_UNAVAILABLE');
  } finally {
    appleDown = false;
  }
  assert.equal((await pro(cookie)).plan, 'free');
});

test('a purchase starts Pro, even with the switch off again; the website then won’t charge for it too', async () => {
  const { cookie } = await session(TOBI_PHONE);
  sell('5010', await pageOf(await handleOf(cookie)));
  await setSwitch(database.pool, 'pro_store_sales', false);
  const answer = await send(cookie, { store: 'apple', purchase: '5010' });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, { data: { plan: 'pro' } });
  // Restoring sends it again: the same answer.
  assert.equal(
    (await send(cookie, { store: 'apple', purchase: '5010' })).status,
    200,
  );
  const now = await pro(cookie);
  assert.equal(now.plan, 'pro');
  assert.equal(now.source, 'paid');
  assert.equal(now.current.paidBy, 'app_store');
  assert.equal(now.store.name, 'apple');
  assert.equal(now.store.renews, true);
  assert.equal(now.store.paymentFailed, false);
  assert.match(now.store.paidUntil, /^\d{4}-\d\d-\d\dT.*Z$/);
  const paying = await fetch(`${stack.api}/v1/me/pro/purchases`, {
    method: 'POST',
    headers: browserHeaders(cookie, {
      'idempotency-key': crypto.randomUUID(),
    }),
    body: JSON.stringify({ expectedAmountMinor: '500000' }),
  });
  assert.equal(paying.status, 409);
  assert.equal((await paying.json()).error.code, 'PRO_PAID_IN_STORE');
});

test('one person can only have a store asked ten times a minute', async () => {
  const { cookie } = await session(ADA_PHONE);
  const statuses = [];
  for (let i = 0; i < 11; i += 1)
    statuses.push(
      (await send(cookie, { store: 'apple', purchase: '5999' })).status,
    );
  assert.deepEqual(statuses, [...Array(10).fill(404), 429]);
});

test('no purchase id, key or page id is logged', () => {
  const logs = JSON.stringify(stack.logs);
  for (const secret of ['5010', '5002', 'KEY1', 'appAccountToken'])
    assert.ok(!logs.includes(`"${secret}"`), secret);
});
