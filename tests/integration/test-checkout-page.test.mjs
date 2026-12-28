import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  createTestCheckout,
  DEMO_PROFILES,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
  testCheckoutPage,
} from '../../packages/database/dist/index.js';
import { clearOfMinuteEnd, setSwitch, startStack, WEB } from './helpers.mjs';

// The pretend pay page's routes on the app API (public API step 2): they read and decide test
// checkouts only, behind developer_test_mode; the message never shows; the return link carries the
// checkout's id once there is an outcome. No payment partner, no mock provider.

const [ADA] = DEMO_PROFILES;
const RETURN = 'https://shop.example.com/done?from=tipme';

let database;
let stack;
let make;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({ databaseUrl: database.url });
  const { key } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Test',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [RETURN],
  });
  const apiKey = await findApiKeyByHash(database.db, hashApiKey(key));
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  make = (now = new Date()) =>
    createTestCheckout(database.db, {
      userId: ADA.userId,
      keyUuid: apiKey.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'A private note',
      returnUrl: RETURN,
      metadata: {},
      now,
    });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(() => setSwitch(database.pool, 'developer_test_mode', true));

const read = (id) => fetch(`${stack.api}/v1/test-checkouts/${id}`);
const decide = (id, outcome) =>
  fetch(`${stack.api}/v1/test-checkouts/${id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: WEB },
    body: JSON.stringify({ outcome }),
  });

test('closed while developer_test_mode is off; unknown ids are 404', async () => {
  const checkout = await make();
  await setSwitch(database.pool, 'developer_test_mode', false);
  assert.equal((await read(checkout.publicId)).status, 404);
  assert.equal((await decide(checkout.publicId, 'pay')).status, 404);
  await setSwitch(database.pool, 'developer_test_mode', true);
  assert.equal((await read('chk_000000000000000000000000')).status, 404);
  assert.equal((await read('nonsense')).status, 404);
});

test('the view hides the message; pay returns with the checkout id', async () => {
  const checkout = await make();
  const view = await (await read(checkout.publicId)).json();
  assert.deepEqual(view.data, {
    status: 'pending',
    amountMinor: '500000',
    currency: 'NGN',
    recipientDisplayName: ADA.displayName,
    supporterName: 'Bola',
    returnUrl: null,
    expiresAt: checkout.expiresAt.toISOString(),
  });
  assert.ok(!JSON.stringify(view).includes('private note'));
  const paid = await decide(checkout.publicId, 'pay');
  assert.equal(paid.status, 200);
  const { data } = await paid.json();
  assert.equal(data.status, 'paid');
  const back = new URL(data.returnUrl);
  assert.equal(back.origin + back.pathname, 'https://shop.example.com/done');
  assert.equal(back.searchParams.get('from'), 'tipme');
  assert.equal(back.searchParams.get('checkout_id'), checkout.publicId);
  // A second press changes nothing.
  assert.equal(
    (await (await decide(checkout.publicId, 'fail')).json()).data.status,
    'paid',
  );
});

test('fail, and an expired checkout refused', async () => {
  const failed = await make();
  assert.equal(
    (await (await decide(failed.publicId, 'fail')).json()).data.status,
    'failed',
  );
  const old = await make(new Date(Date.now() - 3_700_000));
  const refused = await decide(old.publicId, 'pay');
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error.code, 'TIP_NOT_PAYABLE');
  const view = (await (await read(old.publicId)).json()).data;
  assert.equal(view.status, 'expired');
  assert.match(view.returnUrl, /checkout_id=chk_/);
  const tips = await database.pool.query(
    'SELECT count(*)::int AS n FROM dev_test_tips',
  );
  assert.equal(tips.rows[0].n, 1);
});

test('the pay page routes are rate-limited per address, by RATE_LIMIT_TEST_CHECKOUTS_PER_MIN', async () => {
  const limited = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_TEST_CHECKOUTS_PER_MIN: '2' },
  });
  try {
    // The limiter fails open while Redis is still connecting; wait until the API is ready.
    const deadline = Date.now() + 10_000;
    while (
      Date.now() < deadline &&
      (await fetch(`${limited.api}/health/ready`)).status !== 200
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    const checkout = await make();
    await clearOfMinuteEnd();
    const statuses = [];
    for (let i = 0; i < 3; i++)
      statuses.push(
        (await fetch(`${limited.api}/v1/test-checkouts/${checkout.publicId}`))
          .status,
      );
    assert.deepEqual(statuses, [200, 200, 429]);
  } finally {
    await limited.stop();
  }
});
