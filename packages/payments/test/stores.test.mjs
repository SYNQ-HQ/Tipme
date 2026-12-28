import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync, verify } from 'node:crypto';
import { test } from 'node:test';
import {
  createAppleStore,
  createGoogleStore,
  StoreUnavailableError,
  storeReaders,
} from '../dist/index.js';

// Reading a subscription from Apple and Google (ADR-0019). Pretend stores: nothing reaches the network.
const NOW = new Date('2026-12-28T12:00:00Z');
const DAY = 86_400_000;
const ms = (days) => NOW.getTime() + days * DAY;
const PAGE = '0197f000-0000-7000-8000-000000000001';
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' });
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const jws = (payload) => `${b64({ alg: 'ES256' })}.${b64(payload)}.sig`;
const part = (token, i) =>
  JSON.parse(Buffer.from(token.split('.')[i], 'base64url').toString());

/** A store that answers each address from `answers`, and records what it was asked. */
function web(answers) {
  const asked = [];
  const fetchImpl = async (url, init = {}) => {
    asked.push({ url: String(url), init });
    const answer = answers(String(url), init);
    if (answer instanceof Error) throw answer;
    const [status, body] = answer;
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
    });
  };
  return { asked, fetchImpl };
}

// ---- Apple ----
const appleTxn = (over = {}) => ({
  transactionId: '2000000000000009',
  originalTransactionId: '2000000000000001',
  productId: 'xyz.usetipme.app.pro.month',
  bundleId: 'xyz.usetipme.app',
  type: 'Auto-Renewable Subscription',
  purchaseDate: ms(-3),
  expiresDate: ms(27),
  appAccountToken: PAGE.toUpperCase(),
  environment: 'Production',
  price: 4900000,
  currency: 'NGN',
  ...over,
});
const appleBody = (status, txn = {}, renewal = {}, top = {}) => ({
  environment: 'Production',
  bundleId: 'xyz.usetipme.app',
  data: [
    {
      subscriptionGroupIdentifier: '1',
      lastTransactions: [
        {
          originalTransactionId: '2000000000000001',
          status,
          signedTransactionInfo: jws(appleTxn(txn)),
          signedRenewalInfo: jws({ autoRenewStatus: 1, ...renewal }),
        },
      ],
    },
  ],
  ...top,
});
const apple = (answers, over = {}) => {
  const net = web(answers);
  return {
    ...net,
    store: createAppleStore({
      issuerId: 'issuer',
      keyId: 'KEY1',
      privateKey: pem(ec.privateKey),
      bundleId: 'xyz.usetipme.app',
      productId: 'xyz.usetipme.app.pro.month',
      fetchImpl: net.fetchImpl,
      now: () => NOW,
      ...over,
    }),
  };
};

test('Apple: a paid subscription is read from Apple itself, with a short-lived signed key', async () => {
  const { store, asked } = apple(() => [200, appleBody(1)]);
  const sub = await store.read('2000000000000009', { sandbox: false });
  assert.equal(
    asked[0].url,
    'https://api.storekit.apple.com/inApps/v1/subscriptions/2000000000000009',
  );
  const token = asked[0].init.headers.authorization.replace('Bearer ', '');
  assert.deepEqual(part(token, 0), { alg: 'ES256', kid: 'KEY1', typ: 'JWT' });
  const claims = part(token, 1);
  assert.equal(claims.iss, 'issuer');
  assert.equal(claims.aud, 'appstoreconnect-v1');
  assert.equal(claims.bid, 'xyz.usetipme.app');
  assert.ok(claims.exp - claims.iat <= 3600);
  const [head, body, signature] = token.split('.');
  assert.ok(
    verify(
      'sha256',
      Buffer.from(`${head}.${body}`),
      { key: ec.publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    ),
  );
  assert.deepEqual(sub, {
    store: 'apple',
    reference: '2000000000000001',
    productId: 'xyz.usetipme.app.pro.month',
    sandbox: false,
    account: PAGE,
    state: 'ACTIVE',
    startedAt: new Date(ms(-3)),
    paidUntil: new Date(ms(27)),
    coveredUntil: new Date(ms(27)),
    renews: true,
    payment: {
      reference: '2000000000000009',
      priceMilli: 4900000n,
      currency: 'NGN',
    },
    replaces: null,
  });
});

test('Apple: every status becomes one of TipMe’s', async () => {
  const grace = ms(4);
  for (const [status, renewal, state, covered] of [
    [1, {}, 'ACTIVE', ms(27)],
    [2, {}, 'ENDED', ms(27)],
    [3, {}, 'RETRY', ms(27)],
    [4, { gracePeriodExpiresDate: grace }, 'GRACE', grace],
    [5, {}, 'REVOKED', ms(27)],
    [99, {}, null],
  ]) {
    const { store } = apple(() => [200, appleBody(status, {}, renewal)]);
    if (state === null) {
      await assert.rejects(
        store.read('1', { sandbox: false }),
        StoreUnavailableError,
      );
      continue;
    }
    const sub = await store.read('1', { sandbox: false });
    assert.equal(sub.state, state);
    assert.equal(sub.coveredUntil.getTime(), covered);
  }
});

test('Apple: renewing turned off is told; a refunded month is never one that counts', async () => {
  const off = apple(() => [200, appleBody(1, {}, { autoRenewStatus: 0 })]);
  assert.equal((await off.store.read('1', { sandbox: false })).renews, false);
  const refunded = apple(() => [200, appleBody(1, { revocationDate: ms(-1) })]);
  assert.equal(
    (await refunded.store.read('1', { sandbox: false })).state,
    'REVOKED',
  );
});

test('Apple: another app’s, another product’s and a family member’s purchase is not ours', async () => {
  for (const body of [
    appleBody(1, { bundleId: 'com.other' }),
    appleBody(1, {}, {}, { bundleId: 'com.other' }),
    appleBody(1, { productId: 'other' }),
    appleBody(1, { inAppOwnershipType: 'FAMILY_SHARED' }),
    { ...appleBody(1), data: [] },
  ]) {
    const { store } = apple(() => [200, body]);
    assert.equal(await store.read('1', { sandbox: false }), null);
  }
});

test('Apple: a test purchase is looked for only when allowed, after the real store said no', async () => {
  const answers = (url) =>
    url.startsWith('https://api.storekit-sandbox.apple.com/')
      ? [
          200,
          appleBody(
            1,
            { environment: 'Sandbox' },
            {},
            { environment: 'Sandbox' },
          ),
        ]
      : [
          404,
          { errorCode: 4040010, errorMessage: 'Transaction id not found.' },
        ];
  const refused = apple(answers);
  assert.equal(await refused.store.read('1', { sandbox: false }), null);
  assert.equal(refused.asked.length, 1);
  const allowed = apple(answers);
  const sub = await allowed.store.read('1', { sandbox: true });
  assert.equal(sub.sandbox, true);
  assert.equal(allowed.asked.length, 2);
});

test('Apple: before the app’s first release the real store refuses the key, and the test store is still asked', async () => {
  const answers = (sandbox) => (url) =>
    url.startsWith('https://api.storekit-sandbox.apple.com/')
      ? sandbox
      : [401, {}];
  const tested = apple(
    answers([200, appleBody(1, {}, {}, { environment: 'Sandbox' })]),
  );
  const sub = await tested.store.read('1', { sandbox: true });
  assert.equal(sub.sandbox, true);
  // Without a yes from the test store, a refused key still says nothing about the purchase.
  for (const answer of [
    [401, {}],
    [404, { errorCode: 4040010 }],
  ])
    await assert.rejects(
      apple(answers(answer)).store.read('1', { sandbox: true }),
      StoreUnavailableError,
    );
  const real = apple(
    answers([200, appleBody(1, {}, {}, { environment: 'Sandbox' })]),
  );
  await assert.rejects(
    real.store.read('1', { sandbox: false }),
    StoreUnavailableError,
  );
  assert.equal(real.asked.length, 1);
});

test('Apple: a purchase id that is not one never leaves TipMe', async () => {
  const { store, asked } = apple(() => [200, appleBody(1)]);
  for (const bad of ['', '../x', '1/2', 'abc', '1'.repeat(65)])
    assert.equal(await store.read(bad, { sandbox: true }), null);
  assert.equal(asked.length, 0);
});

test('Apple: no answer, a refused key, too many questions or nonsense is “unavailable”, never “not yours”', async () => {
  for (const answer of [
    new TypeError('down'),
    [500],
    [401, {}],
    [429, {}],
    [404, { errorCode: 4040002 }],
    [200, { nope: true }],
    [200, appleBody(1, { expiresDate: 'soon' })],
  ]) {
    const { store } = apple(() => answer);
    await assert.rejects(
      store.read('1', { sandbox: true }),
      StoreUnavailableError,
    );
  }
});

// ---- Google ----
const googleBody = (over = {}, line = {}) => ({
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
  startTime: new Date(ms(-3)).toISOString(),
  acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  externalAccountIdentifiers: { obfuscatedExternalAccountId: PAGE },
  lineItems: [
    {
      productId: 'pro_month',
      expiryTime: new Date(ms(27)).toISOString(),
      latestSuccessfulOrderId: 'GPA.1-2',
      autoRenewingPlan: {
        autoRenewEnabled: true,
        recurringPrice: {
          units: '4900',
          nanos: 500_000_000,
          currencyCode: 'NGN',
        },
      },
      ...line,
    },
  ],
  ...over,
});
const google = (answers) => {
  const net = web((url, init) =>
    url === 'https://oauth2.googleapis.com/token'
      ? [200, { access_token: 'at', expires_in: 3600, token_type: 'Bearer' }]
      : answers(url, init),
  );
  return {
    ...net,
    store: createGoogleStore({
      clientEmail: 'robot@example.com',
      privateKey: pem(rsa.privateKey),
      packageName: 'xyz.usetipme.app',
      productId: 'pro_month',
      fetchImpl: net.fetchImpl,
      now: () => NOW,
    }),
  };
};
const TOKEN = 'abcdefghij.AO-J1Oz_klmnopqrstuvwxyz';

test('Google: a paid subscription is read from Google itself, on one short-lived key', async () => {
  const { store, asked } = google(() => [200, googleBody()]);
  const sub = await store.read(TOKEN, { sandbox: false });
  const assertion = new URLSearchParams(asked[0].init.body).get('assertion');
  const [head, body, signature] = assertion.split('.');
  assert.deepEqual(part(assertion, 1), {
    iss: 'robot@example.com',
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: NOW.getTime() / 1000,
    exp: NOW.getTime() / 1000 + 3600,
  });
  assert.ok(
    createVerify('RSA-SHA256')
      .update(`${head}.${body}`)
      .verify(rsa.publicKey, signature, 'base64url'),
  );
  assert.equal(
    asked[1].url,
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/xyz.usetipme.app/purchases/subscriptionsv2/tokens/${TOKEN}`,
  );
  assert.equal(asked[1].init.headers.authorization, 'Bearer at');
  assert.deepEqual(sub, {
    store: 'google',
    reference: TOKEN,
    productId: 'pro_month',
    sandbox: false,
    account: PAGE,
    state: 'ACTIVE',
    startedAt: new Date(ms(-3)),
    paidUntil: new Date(ms(27)),
    coveredUntil: new Date(ms(27)),
    renews: true,
    payment: {
      reference: 'GPA.1-2',
      priceMilli: 4900500n,
      currency: 'NGN',
    },
    replaces: null,
  });
  await store.read(TOKEN, { sandbox: false });
  assert.equal(asked.length, 3, 'the key is kept while it lasts');
});

test('Google: every state becomes one of TipMe’s', async () => {
  const past = { expiryTime: new Date(ms(-1)).toISOString() };
  for (const [state, line, expected] of [
    ['ACTIVE', {}, 'ACTIVE'],
    ['CANCELED', {}, 'ACTIVE'],
    ['CANCELED', past, 'ENDED'],
    ['IN_GRACE_PERIOD', {}, 'GRACE'],
    ['ON_HOLD', past, 'RETRY'],
    ['PAUSED', past, 'RETRY'],
    ['EXPIRED', past, 'ENDED'],
    ['PENDING', {}, 'PENDING'],
    ['PENDING_PURCHASE_CANCELED', {}, 'ENDED'],
  ]) {
    const { store } = google(() => [
      200,
      googleBody({ subscriptionState: `SUBSCRIPTION_STATE_${state}` }, line),
    ]);
    const sub = await store.read(TOKEN, { sandbox: false });
    assert.equal(sub.state, expected, state);
  }
});

test('Google: a test purchase counts only when allowed; another product never does', async () => {
  const tested = google(() => [200, googleBody({ testPurchase: {} })]);
  assert.equal(await tested.store.read(TOKEN, { sandbox: false }), null);
  assert.equal(
    (await tested.store.read(TOKEN, { sandbox: true })).sandbox,
    true,
  );
  const other = google(() => [200, googleBody({}, { productId: 'other' })]);
  assert.equal(await other.store.read(TOKEN, { sandbox: true }), null);
});

test('Google: the subscription it replaced is named, and an unconfirmed one can be confirmed', async () => {
  const { store, asked } = google((url) =>
    url.endsWith(':acknowledge')
      ? [200, {}]
      : [
          200,
          googleBody({
            linkedPurchaseToken: 'old-token',
            acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
          }),
        ],
  );
  assert.equal(
    (await store.read(TOKEN, { sandbox: false })).replaces,
    'old-token',
  );
  await store.confirm(TOKEN);
  assert.equal(asked.at(-1).init.method, 'POST');
  assert.equal(
    asked.at(-1).url,
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/xyz.usetipme.app/purchases/subscriptions/pro_month/tokens/${TOKEN}:acknowledge`,
  );
});

test('Google: signing up again from Google Play itself is still the same page’s', async () => {
  const { store } = google(() => [
    200,
    googleBody({
      externalAccountIdentifiers: undefined,
      outOfAppPurchaseContext: {
        expiredExternalAccountIdentifiers: {
          obfuscatedExternalAccountId: PAGE,
        },
        expiredPurchaseToken: 'expired-token',
      },
    }),
  ]);
  const sub = await store.read(TOKEN, { sandbox: false });
  assert.equal(sub.account, PAGE);
  assert.equal(sub.replaces, 'expired-token');
});

test('Google: unknown and old tokens are not ours; trouble is “unavailable”', async () => {
  for (const status of [400, 404, 410]) {
    const { store } = google(() => [status, {}]);
    assert.equal(await store.read(TOKEN, { sandbox: true }), null);
  }
  for (const answer of [
    new TypeError('down'),
    [500],
    [401],
    [403],
    [429],
    [200, {}],
  ]) {
    const { store } = google(() => answer);
    await assert.rejects(
      store.read(TOKEN, { sandbox: true }),
      StoreUnavailableError,
    );
  }
});

// ---- Settings ----
test('a store with no keys is simply not there; half a set, or a broken key, is refused by name only', () => {
  assert.deepEqual(storeReaders({}), { apple: null, google: null });
  const key = Buffer.from(pem(ec.privateKey)).toString('base64');
  const readers = storeReaders({
    APPLE_STORE_ISSUER_ID: 'i',
    APPLE_STORE_KEY_ID: 'k',
    APPLE_STORE_PRIVATE_KEY: key,
    GOOGLE_PLAY_SERVICE_ACCOUNT: Buffer.from(
      JSON.stringify({
        client_email: 'robot@example.com',
        private_key: pem(rsa.privateKey),
      }),
    ).toString('base64'),
  });
  assert.equal(readers.apple.store, 'apple');
  assert.equal(readers.google.store, 'google');
  assert.throws(
    () => storeReaders({ APPLE_STORE_ISSUER_ID: 'i' }),
    /APPLE_STORE_KEY_ID/,
  );
  assert.throws(
    () => storeReaders({ GOOGLE_PLAY_SERVICE_ACCOUNT: 'c2VjcmV0LXZhbHVl' }),
    (error) =>
      /GOOGLE_PLAY_SERVICE_ACCOUNT/.test(error.message) &&
      !/secret-value|c2VjcmV0/.test(error.message),
  );
});
