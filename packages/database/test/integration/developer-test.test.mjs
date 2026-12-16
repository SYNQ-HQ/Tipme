import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  createApiKey,
  createTestCheckout,
  decideTestCheckout,
  expireTestCheckouts,
  findApiKeyByHash,
  findTestCheckout,
  hashApiKey,
  OperationError,
  planFeeRatesInForce,
  purgeDeveloperTestData,
  purgeIdempotencyKeys,
  testCheckoutPage,
  withIdempotency,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public developer API step 2 (test mode): test checkouts, their pretend tips and events, and
// idempotency. Only dev_test_* and api_idempotency_keys are written; nothing holding money.

const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const count = async (pool, table) =>
  Number((await rows(pool, `SELECT count(*) AS n FROM ${table}`))[0].n);

const MONEY_TABLES = [
  'tips',
  'tip_quotes',
  'payment_attempts',
  'ledger_entries',
  'ledger_transactions',
  'outbox_events',
  'payouts',
];
async function moneyCounts(pool) {
  const out = {};
  for (const table of MONEY_TABLES) {
    out[table] = await count(pool, table);
  }
  return out;
}

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const [ada] = await rows(
    database.pool,
    'SELECT user_id, handle_lower FROM profiles WHERE id = $1',
    [ADA],
  );
  const { key } = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Test',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: ['https://shop.example.com/done', 'http://localhost:3000/back'],
  });
  const apiKey = await findApiKeyByHash(database.db, hashApiKey(key));
  const page = await testCheckoutPage(
    database.db,
    ada.user_id,
    ada.handle_lower,
  );
  const make = (now = new Date(), extra = {}) =>
    createTestCheckout(database.db, {
      userId: ada.user_id,
      keyUuid: apiKey.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'Thanks',
      returnUrl: 'https://shop.example.com/done',
      metadata: { order: 'A-1' },
      now,
      ...extra,
    });
  return { database, ada, apiKey, page, make };
}

test('a key keeps its return URLs; http is refused on live keys', async (t) => {
  const { database, ada, apiKey } = await setup(t);
  assert.deepEqual(apiKey.returnUrls, [
    'https://shop.example.com/done',
    'http://localhost:3000/back',
  ]);
  await assert.rejects(
    createApiKey(database.db, {
      userId: ada.user_id,
      name: 'Live',
      mode: 'live',
      kind: 'secret',
      scopes: ['checkouts:write'],
      returnUrls: ['http://localhost:3000/back'],
    }),
    (error) => error instanceof OperationError && error.detail === 'returnUrls',
  );
});

test('the page must be the account’s own', async (t) => {
  const { database, ada, page } = await setup(t);
  assert.ok(page);
  assert.ok(page.minMinor >= 200_000n);
  const [tobi] = await rows(
    database.pool,
    'SELECT handle_lower FROM profiles WHERE id = $1',
    [TOBI],
  );
  assert.equal(
    await testCheckoutPage(database.db, ada.user_id, tobi.handle_lower),
    null,
  );
});

test('pay makes one test tip and one tip.paid, and touches no money table', async (t) => {
  const { database, ada, page, make } = await setup(t);
  const before = await moneyCounts(database.pool);
  const checkout = await make();
  assert.match(checkout.publicId, /^chk_[0-9A-Za-z]{24}$/);
  assert.equal(checkout.status, 'pending');
  assert.equal(
    checkout.expiresAt.getTime() - checkout.createdAt.getTime(),
    3_600_000,
  );
  const paid = await decideTestCheckout(database.db, checkout.publicId, 'pay');
  assert.equal(paid.status, 'paid');
  assert.match(paid.tipPublicId, /^tip_[0-9A-Za-z]{24}$/);
  const again = await decideTestCheckout(database.db, checkout.publicId, 'pay');
  assert.equal(again.tipPublicId, paid.tipPublicId);
  const failLater = await decideTestCheckout(
    database.db,
    checkout.publicId,
    'fail',
  );
  assert.equal(failLater.status, 'paid');

  const tips = await rows(database.pool, 'SELECT * FROM dev_test_tips');
  assert.equal(tips.length, 1);
  const rates = await planFeeRatesInForce(database.db);
  const bps = page.plan === 'pro' ? rates.proBps : rates.freeBps;
  assert.equal(BigInt(tips[0].fee_minor), (500_000n * bps) / 10_000n);
  assert.equal(BigInt(tips[0].net_minor), 500_000n - BigInt(tips[0].fee_minor));
  const events = await rows(database.pool, 'SELECT * FROM dev_test_events');
  assert.deepEqual(
    events.map((e) => [e.type, e.object_id, e.user_id]),
    [['tip.paid', paid.tipPublicId, ada.user_id]],
  );
  assert.deepEqual(await moneyCounts(database.pool), before);
});

test('fail is final and makes no tip', async (t) => {
  const { database, make } = await setup(t);
  const checkout = await make();
  assert.equal(
    (await decideTestCheckout(database.db, checkout.publicId, 'fail')).status,
    'failed',
  );
  assert.equal(
    (await decideTestCheckout(database.db, checkout.publicId, 'pay')).status,
    'failed',
  );
  assert.equal(await count(database.pool, 'dev_test_tips'), 0);
  assert.equal(await count(database.pool, 'dev_test_events'), 0);
});

test('pay after expiry (before any sweep) expires it, with one checkout.expired', async (t) => {
  const { database, make } = await setup(t);
  const checkout = await make(new Date(Date.now() - 3_700_000));
  const decided = await decideTestCheckout(
    database.db,
    checkout.publicId,
    'pay',
  );
  assert.equal(decided.status, 'expired');
  assert.equal(decided.tipPublicId, null);
  assert.equal(await expireTestCheckouts(database.db, new Date()), 0);
  const events = await rows(
    database.pool,
    'SELECT type, object_id FROM dev_test_events',
  );
  assert.deepEqual(events, [
    { type: 'checkout.expired', object_id: checkout.publicId },
  ]);
});

test('the sweep expires due checkouts once, even run twice at once', async (t) => {
  const { database, make } = await setup(t);
  const old = new Date(Date.now() - 3_700_000);
  await make(old);
  await make(old);
  const fresh = await make();
  const results = await Promise.all([
    expireTestCheckouts(database.db, new Date()),
    expireTestCheckouts(database.db, new Date()),
  ]);
  assert.equal(results[0] + results[1], 2);
  assert.equal(await count(database.pool, 'dev_test_events'), 2);
  assert.equal(
    (await findTestCheckout(database.db, fresh.publicId)).status,
    'pending',
  );
});

test('a read expires a due checkout and finds only the account’s own', async (t) => {
  const { database, ada, make } = await setup(t);
  const checkout = await make(new Date(Date.now() - 3_700_000));
  const found = await findTestCheckout(database.db, checkout.publicId, {
    userId: ada.user_id,
  });
  assert.equal(found.status, 'expired');
  const [tobi] = await rows(
    database.pool,
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  assert.equal(
    await findTestCheckout(database.db, checkout.publicId, {
      userId: tobi.user_id,
    }),
    null,
  );
  assert.equal(await findTestCheckout(database.db, 'chk_nope'), null);
});

test('purge removes only test rows older than the cutoff', async (t) => {
  const { database, make } = await setup(t);
  const old = await make(new Date(Date.now() - 31 * 86_400_000));
  await decideTestCheckout(
    database.db,
    old.publicId,
    'pay',
    new Date(Date.now() - 31 * 86_400_000 + 1000),
  );
  const kept = await make();
  const removed = await purgeDeveloperTestData(
    database.db,
    new Date(Date.now() - 30 * 86_400_000),
  );
  assert.equal(removed, 2);
  assert.equal(await count(database.pool, 'dev_test_tips'), 0);
  assert.deepEqual(
    (await rows(database.pool, 'SELECT public_id FROM dev_test_checkouts')).map(
      (r) => r.public_id,
    ),
    [kept.publicId],
  );
});

const hash = (text) => createHash('sha256').update(text).digest();

test('idempotency: the first answer again, a conflict on another request, nothing kept on a refusal', async (t) => {
  const { database, ada } = await setup(t);
  const caller = (key, body, now = new Date()) => ({
    userId: ada.user_id,
    mode: 'test',
    key,
    requestHash: hash(body),
    now,
  });
  let runs = 0;
  const run = async () => ({ status: 201, body: { n: ++runs } });
  const first = await withIdempotency(database.db, caller('k1', 'a'), run);
  assert.deepEqual(first, { status: 201, body: { n: 1 }, replayed: false });
  const replay = await withIdempotency(database.db, caller('k1', 'a'), run);
  assert.deepEqual(replay, { status: 201, body: { n: 1 }, replayed: true });
  await assert.rejects(
    withIdempotency(database.db, caller('k1', 'b'), run),
    (error) => error.code === 'IDEMPOTENCY_CONFLICT',
  );
  // Live and test never share a key.
  const live = await withIdempotency(
    database.db,
    { ...caller('k1', 'a'), mode: 'live' },
    run,
  );
  assert.equal(live.replayed, false);

  await assert.rejects(
    withIdempotency(database.db, caller('k2', 'a'), async () => {
      throw new Error('refused');
    }),
    /refused/,
  );
  assert.equal(
    (await withIdempotency(database.db, caller('k2', 'a'), run)).replayed,
    false,
  );

  // After 24 hours the key is free again.
  const later = new Date(Date.now() + 25 * 3_600_000);
  assert.equal(
    (await withIdempotency(database.db, caller('k1', 'b', later), run))
      .replayed,
    false,
  );
  assert.equal(
    await purgeIdempotencyKeys(database.db, new Date(Date.now() + 1000)),
    2,
  );
});

test('idempotency: two requests at once run once and answer alike', async (t) => {
  const { database, ada } = await setup(t);
  let runs = 0;
  const run = async () => {
    runs += 1;
    await new Promise((r) => setTimeout(r, 100));
    return { status: 201, body: { n: runs } };
  };
  const caller = {
    userId: ada.user_id,
    mode: 'test',
    key: 'same',
    requestHash: hash('x'),
    now: new Date(),
  };
  const [a, b] = await Promise.all([
    withIdempotency(database.db, caller, run),
    withIdempotency(database.db, caller, run),
  ]);
  assert.equal(runs, 1);
  assert.deepEqual(a.body, b.body);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
});
