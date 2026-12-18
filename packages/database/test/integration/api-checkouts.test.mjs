import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  apiCheckoutIntentKey,
  apiCheckoutPage,
  apiCheckoutReturnLink,
  apiCheckoutsMadeSince,
  cardTestingPause,
  claimApiCheckout,
  createApiCheckout,
  createApiKey,
  createPaymentIntent,
  createQuote,
  developerLimits,
  expireApiCheckouts,
  findApiCheckout,
  findApiKeyByHash,
  hashApiKey,
  openApiCheckoutsOf,
  releaseApiCheckoutClaim,
  releaseStaleApiCheckoutClaims,
  rollApiKey,
  rollChainOf,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public developer API step 3 (live checkouts): pending checkouts that hold no money until Pay claims
// a quote made by today's checkout service; paid and failed read from that quote's tip.

const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const RETURN = 'https://shop.example.com/done';
const HOUR = 3_600_000;

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const [ada] = await rows(
    database.pool,
    'SELECT user_id, handle_lower FROM profiles WHERE id = $1',
    [ADA],
  );
  const [tobi] = await rows(
    database.pool,
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  const { key } = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Shop',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [RETURN],
  });
  const apiKey = await findApiKeyByHash(database.db, hashApiKey(key));
  const page = await apiCheckoutPage(database.db, ada.user_id, 'ada');
  const make = (now = new Date(), extra = {}) =>
    createApiCheckout(database.db, {
      userId: ada.user_id,
      keyUuid: apiKey.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'Thanks',
      returnUrl: RETURN,
      metadata: { order: 'A-1' },
      now,
      ...extra,
    });
  const quote = () =>
    createQuote(database.db, {
      handle: 'ada',
      tipMinor: 500_000n,
      currency: 'NGN',
    });
  /** Today's intent for a claimed checkout: the tip the hosted page's Pay makes. */
  const pay = async (record) =>
    createPaymentIntent(database.db, {
      quoteId: record.quoteId,
      idempotencyKey: apiCheckoutIntentKey(record),
    });
  return { database, ada, tobi, apiKey, page, make, quote, pay };
}

const setTip = (pool, tipId, status) =>
  pool.query('UPDATE tips SET status = $2 WHERE id = $1', [tipId, status]);

test('a live checkout is pending for 60 minutes and holds no money', async (t) => {
  const { database, ada, tobi, make } = await setup(t);
  const tipsBefore = await database.count('tips');
  const now = new Date();
  const record = await make(now);
  assert.match(record.publicId, /^chk_[0-9A-Za-z]{24}$/);
  assert.equal(record.status, 'pending');
  assert.equal(record.expiresAt.getTime() - now.getTime(), HOUR);
  assert.equal(record.quoteId, null);
  assert.equal(record.tipPublicId, null);
  assert.equal(record.handle, 'ada');
  assert.equal(await database.count('tips'), tipsBefore);
  assert.equal(await database.count('tip_quotes'), 0);
  // Only its own account reads it.
  assert.equal(
    (
      await findApiCheckout(database.db, record.publicId, {
        userId: ada.user_id,
      })
    )?.publicId,
    record.publicId,
  );
  assert.equal(
    await findApiCheckout(database.db, record.publicId, {
      userId: tobi.user_id,
    }),
    null,
  );
  assert.equal(await findApiCheckout(database.db, 'chk_nope'), null);
});

test('the page must be the account’s own, live and public', async (t) => {
  const { database, ada, tobi } = await setup(t);
  assert.equal(
    (await apiCheckoutPage(database.db, ada.user_id, 'ada')).handle,
    'ada',
  );
  assert.equal(await apiCheckoutPage(database.db, tobi.user_id, 'ada'), null);
  await database.pool.query(
    `UPDATE profiles SET visibility = 'hidden' WHERE id = $1`,
    [ADA],
  );
  assert.equal(await apiCheckoutPage(database.db, ada.user_id, 'ada'), null);
});

test('expiry: once, with one checkout.expired, and a read never sees a stale pending', async (t) => {
  const { database, make } = await setup(t);
  const past = new Date(Date.now() - 2 * HOUR);
  const record = await make(past);
  const read = await findApiCheckout(database.db, record.publicId);
  assert.equal(read.status, 'expired');
  assert.equal(await expireApiCheckouts(database.db, new Date()), 0);
  const events = await rows(
    database.pool,
    'SELECT type, object_id, public_id FROM api_events',
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'checkout.expired');
  assert.equal(events[0].object_id, record.publicId);
  assert.match(events[0].public_id, /^evt_[0-9A-Za-z]{24}$/);
  // The sweep path too.
  await make(past);
  assert.equal(await expireApiCheckouts(database.db, new Date()), 1);
  assert.equal(await expireApiCheckouts(database.db, new Date()), 0);
});

test('Pay claims once: a second quote never replaces the first', async (t) => {
  const { database, make, quote } = await setup(t);
  const record = await make();
  const first = await quote();
  const second = await quote();
  const won = await claimApiCheckout(
    database.db,
    record.publicId,
    first.quoteId,
    new Date(),
  );
  assert.equal(won.claimed, true);
  assert.equal(won.record.status, 'paying');
  assert.equal(won.record.quoteId, first.quoteId);
  const lost = await claimApiCheckout(
    database.db,
    record.publicId,
    second.quoteId,
    new Date(),
  );
  assert.equal(lost.claimed, false);
  assert.equal(lost.record.quoteId, first.quoteId);
  // The intent key is stable for the claim and differs for another checkout or quote.
  assert.equal(
    apiCheckoutIntentKey(won.record),
    apiCheckoutIntentKey(lost.record),
  );
  assert.match(apiCheckoutIntentKey(won.record), /^[0-9a-f-]{36}$/);
});

test('an expired checkout can’t be claimed', async (t) => {
  const { database, make, quote } = await setup(t);
  const record = await make(new Date(Date.now() - 2 * HOUR));
  const claim = await claimApiCheckout(
    database.db,
    record.publicId,
    (await quote()).quoteId,
    new Date(),
  );
  assert.equal(claim.claimed, false);
  assert.equal(claim.record.status, 'expired');
});

test('release only while no intent uses the claimed quote', async (t) => {
  const { database, make, quote, pay } = await setup(t);
  const record = await make();
  const q = await quote();
  const { record: claimed } = await claimApiCheckout(
    database.db,
    record.publicId,
    q.quoteId,
    new Date(),
  );
  assert.equal(
    await releaseApiCheckoutClaim(database.db, record.publicId, q.quoteId),
    true,
  );
  const released = await findApiCheckout(database.db, record.publicId);
  assert.equal(released.status, 'pending');
  assert.equal(released.quoteId, null);

  const q2 = await quote();
  const { record: again } = await claimApiCheckout(
    database.db,
    record.publicId,
    q2.quoteId,
    new Date(),
  );
  assert.notEqual(apiCheckoutIntentKey(again), apiCheckoutIntentKey(claimed));
  await pay(again);
  assert.equal(
    await releaseApiCheckoutClaim(database.db, record.publicId, q2.quoteId),
    false,
  );
  assert.equal(
    (await findApiCheckout(database.db, record.publicId)).status,
    'paying',
  );
});

test('paid and failed are read from the tip', async (t) => {
  const { database, make, quote, pay } = await setup(t);
  const record = await make();
  const { record: claimed } = await claimApiCheckout(
    database.db,
    record.publicId,
    (await quote()).quoteId,
    new Date(),
  );
  const intent = await pay(claimed);
  let read = await findApiCheckout(database.db, record.publicId);
  assert.equal(read.status, 'paying');
  assert.equal(read.tipPublicId, null);
  // A paying checkout never expires: the quote's own expiry has taken over.
  await expireApiCheckouts(database.db, new Date(Date.now() + 2 * HOUR));
  assert.equal(
    (await findApiCheckout(database.db, record.publicId)).status,
    'paying',
  );
  await setTip(database.pool, intent.tipId, 'SUCCEEDED');
  read = await findApiCheckout(database.db, record.publicId);
  assert.equal(read.status, 'paid');
  assert.match(read.tipPublicId, /^tip_[0-9A-Za-z]{24}$/);

  const other = await make();
  const { record: otherClaim } = await claimApiCheckout(
    database.db,
    other.publicId,
    (await quote()).quoteId,
    new Date(),
  );
  const otherIntent = await pay(otherClaim);
  await setTip(database.pool, otherIntent.tipId, 'FAILED');
  const failed = await findApiCheckout(database.db, other.publicId);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.tipPublicId, null);
});

test('open checkouts count pending, unexpired ones only; made-this-hour counts all', async (t) => {
  const { database, apiKey, make, quote } = await setup(t);
  const now = new Date();
  await make(now);
  await make(new Date(now.getTime() - 2 * HOUR));
  const claimedOne = await make(now);
  await claimApiCheckout(
    database.db,
    claimedOne.publicId,
    (await quote()).quoteId,
    now,
  );
  const open = await database.db.transaction((tx) =>
    openApiCheckoutsOf(tx, apiKey.uuid, now),
  );
  assert.equal(open, 1);
  const made = await database.db.transaction((tx) =>
    apiCheckoutsMadeSince(tx, apiKey.userId, new Date(now.getTime() - HOUR)),
  );
  assert.equal(made.count, 2);
  assert.equal(made.oldest.getTime(), now.getTime());
});

test('the new limits are read from developer_limits', async (t) => {
  const { database } = await setup(t);
  const free = await developerLimits(database.db, 'free');
  assert.equal(free.checkouts_per_hour, 60);
  assert.equal(free.failed_payments_per_hour, 10);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'checkouts_per_hour', 7, 'Test'), ('free', 'failed_payments_per_hour', 2, 'Test')`,
  );
  const changed = await developerLimits(database.db, 'free');
  assert.equal(changed.checkouts_per_hour, 7);
  assert.equal(changed.failed_payments_per_hour, 2);
});

test('card testing: failed payments in an hour pause the key for 24 hours, with one issue', async (t) => {
  const { database, apiKey, make, quote, pay } = await setup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 2, 'Test')`,
  );
  const now = new Date();
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), false);
  for (let i = 0; i < 2; i++) {
    const record = await make(now);
    const { record: claimed } = await claimApiCheckout(
      database.db,
      record.publicId,
      (await quote()).quoteId,
      now,
    );
    const intent = await pay(claimed);
    await setTip(database.pool, intent.tipId, 'FAILED');
    if (i === 0)
      assert.equal(
        await cardTestingPause(database.db, apiKey.uuid, now),
        false,
      );
  }
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), true);
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), true);
  const [key] = await rows(
    database.pool,
    'SELECT paused_until FROM api_keys WHERE id = $1',
    [apiKey.uuid],
  );
  assert.equal(key.paused_until.getTime(), now.getTime() + 24 * HOUR);
  const issues = await rows(
    database.pool,
    `SELECT severity, subject FROM issues WHERE kind = 'developer_key_paused'`,
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, 'account');
  assert.equal(issues[0].subject.apiKeyId, apiKey.publicId);
  assert.doesNotMatch(JSON.stringify(issues[0].subject), /tm_live/);
  assert.equal(
    (
      await findApiKeyByHash(
        database.db,
        (
          await rows(
            database.pool,
            'SELECT secret_hash FROM api_keys WHERE id = $1',
            [apiKey.uuid],
          )
        )[0].secret_hash,
      )
    ).pausedUntil.getTime(),
    now.getTime() + 24 * HOUR,
  );
  // The pause ends by itself; failures more than an hour old no longer count.
  const later = new Date(now.getTime() + 25 * HOUR);
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, later), false);
});

test('the receipt’s return link: once the tip is final, with checkout_id', async (t) => {
  const { database, make, quote, pay } = await setup(t);
  const record = await make();
  const { record: claimed } = await claimApiCheckout(
    database.db,
    record.publicId,
    (await quote()).quoteId,
    new Date(),
  );
  const intent = await pay(claimed);
  assert.equal(await apiCheckoutReturnLink(database.db, intent.tipId), null);
  await setTip(database.pool, intent.tipId, 'SUCCEEDED');
  assert.equal(
    await apiCheckoutReturnLink(database.db, intent.tipId),
    `${RETURN}?checkout_id=${record.publicId}`,
  );
  assert.equal(await apiCheckoutReturnLink(database.db, randomUUID()), null);
  // No return URL, no link.
  const bare = await make(new Date(), { returnUrl: null });
  const { record: bareClaim } = await claimApiCheckout(
    database.db,
    bare.publicId,
    (await quote()).quoteId,
    new Date(),
  );
  const bareIntent = await pay(bareClaim);
  await setTip(database.pool, bareIntent.tipId, 'FAILED');
  assert.equal(
    await apiCheckoutReturnLink(database.db, bareIntent.tipId),
    null,
  );
});

test('a claim with no intent after 20 minutes is released by the sweep', async (t) => {
  const { database, make, quote, pay } = await setup(t);
  const now = new Date();
  const stale = await make(now);
  await claimApiCheckout(
    database.db,
    stale.publicId,
    (await quote()).quoteId,
    now,
  );
  const used = await make(now);
  const { record: usedClaim } = await claimApiCheckout(
    database.db,
    used.publicId,
    (await quote()).quoteId,
    now,
  );
  await pay(usedClaim);
  assert.equal(await releaseStaleApiCheckoutClaims(database.db, now), 0);
  // Not while the quote could still be used (15 minutes), only after 20.
  assert.equal(
    await releaseStaleApiCheckoutClaims(
      database.db,
      new Date(now.getTime() + 16 * 60_000),
    ),
    0,
  );
  const later = new Date(now.getTime() + 21 * 60_000);
  assert.equal(await releaseStaleApiCheckoutClaims(database.db, later), 1);
  assert.equal(
    (await findApiCheckout(database.db, stale.publicId, { now: later })).status,
    'pending',
  );
  assert.equal(
    (await findApiCheckout(database.db, used.publicId, { now: later })).status,
    'paying',
  );
});

test('a roll keeps the chain’s counts: failures, open checkouts; the hour is the account’s', async (t) => {
  const { database, ada, apiKey, make, quote, pay } = await setup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 2, 'Test')`,
  );
  const now = new Date();
  const fail = async (keyUuid) => {
    const record = await make(now, { keyUuid });
    const { record: claimed } = await claimApiCheckout(
      database.db,
      record.publicId,
      (await quote()).quoteId,
      now,
    );
    await setTip(database.pool, (await pay(claimed)).tipId, 'FAILED');
  };
  // At failures − 1, a roll that stops the old key gives a key that still carries the count.
  await fail(apiKey.uuid);
  const pending = await make(now);
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), false);
  const rolled = await rollApiKey(database.db, {
    userId: ada.user_id,
    publicId: apiKey.publicId,
    old: 'stop_now',
    now,
  });
  const next = await findApiKeyByHash(database.db, hashApiKey(rolled.key));
  const open = await database.db.transaction((tx) =>
    openApiCheckoutsOf(tx, next.uuid, now),
  );
  assert.equal(open, 1, 'the old key’s open checkout counts for the new one');
  assert.ok(pending);
  await fail(next.uuid);
  assert.equal(await cardTestingPause(database.db, next.uuid, now), true);
  // Every working key in the chain is paused, and checkouts this hour count the whole account.
  const other = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Other',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
  });
  const otherKey = await findApiKeyByHash(database.db, hashApiKey(other.key));
  await make(now, { keyUuid: otherKey.uuid });
  const made = await database.db.transaction((tx) =>
    apiCheckoutsMadeSince(tx, ada.user_id, new Date(now.getTime() - HOUR)),
  );
  assert.equal(made.count, 4);
  assert.equal(
    await cardTestingPause(database.db, otherKey.uuid, now),
    true,
    'a pause stops every live key of the account (re-review m1)',
  );
});

test('card testing counts the account: revoking and making a new key gives no fresh count', async (t) => {
  const { database, ada, apiKey, make, quote, pay } = await setup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 2, 'Test')`,
  );
  const now = new Date();
  const fail = async (keyUuid) => {
    const record = await make(now, { keyUuid });
    const { record: claimed } = await claimApiCheckout(
      database.db,
      record.publicId,
      (await quote()).quoteId,
      now,
    );
    await setTip(database.pool, (await pay(claimed)).tipId, 'FAILED');
  };
  await fail(apiKey.uuid);
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), false);
  await database.pool.query(
    'UPDATE api_keys SET revoked_at = now() WHERE id = $1',
    [apiKey.uuid],
  );
  const made = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Fresh',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
  });
  const fresh = await findApiKeyByHash(database.db, hashApiKey(made.key));
  await fail(fresh.uuid);
  assert.equal(await cardTestingPause(database.db, fresh.uuid, now), true);
  const pub = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Button',
    mode: 'live',
    kind: 'publishable',
    scopes: ['checkouts:write'],
    allowedOrigins: ['https://shop.example.com'],
  });
  const pubKey = await findApiKeyByHash(database.db, hashApiKey(pub.key));
  assert.ok(
    pubKey.pausedUntil > now,
    'made during the pause, it starts paused (re-review 2)',
  );
  const paused = await rows(
    database.pool,
    `SELECT kind FROM api_keys WHERE user_id = $1 AND mode = 'live'
       AND revoked_at IS NULL AND paused_until > now()`,
    [ada.user_id],
  );
  assert.deepEqual(paused.map((k) => k.kind).sort(), ['publishable', 'secret']);
});

test('the roll chain walk keeps only keys that could still hold an open checkout', async (t) => {
  const { database, ada, apiKey } = await setup(t);
  const now = new Date();
  const first = await rollApiKey(database.db, {
    userId: ada.user_id,
    publicId: apiKey.publicId,
    old: 'stop_now',
    now: new Date(now.getTime() - 2 * HOUR),
  });
  const second = await rollApiKey(database.db, {
    userId: ada.user_id,
    publicId: first.created.id,
    old: 'stop_now',
    now,
  });
  const ids = async (publicId) =>
    (
      await rows(
        database.pool,
        'SELECT id FROM api_keys WHERE public_id = $1',
        [publicId],
      )
    )[0].id;
  const latest = await ids(second.created.id);
  assert.deepEqual(await rollChainOf(database.db, latest, now), [
    await ids(first.created.id),
    latest,
  ]);
});

test('a 24-hour roll pauses the old key with the new one', async (t) => {
  const { database, ada, apiKey, make, quote, pay } = await setup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 1, 'Test')`,
  );
  const now = new Date();
  const rolled = await rollApiKey(database.db, {
    userId: ada.user_id,
    publicId: apiKey.publicId,
    old: 'keep_24h',
    now,
  });
  const next = await findApiKeyByHash(database.db, hashApiKey(rolled.key));
  const record = await make(now, { keyUuid: next.uuid });
  const { record: claimed } = await claimApiCheckout(
    database.db,
    record.publicId,
    (await quote()).quoteId,
    now,
  );
  await setTip(database.pool, (await pay(claimed)).tipId, 'FAILED');
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), true);
  const paused = await rows(
    database.pool,
    'SELECT paused_until FROM api_keys WHERE user_id = $1 ORDER BY created_at',
    [ada.user_id],
  );
  assert.ok(paused.every((k) => k.paused_until?.getTime() > now.getTime()));
  const issues = await rows(
    database.pool,
    `SELECT id FROM issues WHERE kind = 'developer_key_paused'`,
  );
  assert.equal(issues.length, 1, 'one issue for the chain’s pause');
});

test('a key made or rolled during the account’s card-testing pause starts paused until it ends', async (t) => {
  const { database, ada, apiKey, make, quote, pay } = await setup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 1, 'Test')`,
  );
  const now = new Date();
  const record = await make(now);
  const { record: claimed } = await claimApiCheckout(
    database.db,
    record.publicId,
    (await quote()).quoteId,
    now,
  );
  await setTip(database.pool, (await pay(claimed)).tipId, 'FAILED');
  assert.equal(await cardTestingPause(database.db, apiKey.uuid, now), true);
  const [{ paused_until: pausedUntil }] = await rows(
    database.pool,
    'SELECT paused_until FROM api_keys WHERE id = $1',
    [apiKey.uuid],
  );
  // Revoking the paused key and making a new one doesn't lift the pause.
  await database.pool.query(
    'UPDATE api_keys SET revoked_at = now() WHERE id = $1',
    [apiKey.uuid],
  );
  const made = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Fresh',
    mode: 'live',
    kind: 'publishable',
    scopes: ['checkouts:write'],
    allowedOrigins: ['https://shop.example.com'],
  });
  const fresh = await findApiKeyByHash(database.db, hashApiKey(made.key));
  assert.equal(fresh.pausedUntil?.getTime(), pausedUntil.getTime());
  assert.equal(await cardTestingPause(database.db, fresh.uuid, now), true);
  // A roll of the new key carries it too, and test keys are never paused.
  const rolled = await rollApiKey(database.db, {
    userId: ada.user_id,
    publicId: fresh.publicId,
    old: 'stop_now',
    now,
  });
  assert.equal(rolled.created.pausedUntil, pausedUntil.toISOString());
  const testKey = await createApiKey(database.db, {
    userId: ada.user_id,
    name: 'Test',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
  });
  assert.equal(
    (await findApiKeyByHash(database.db, hashApiKey(testKey.key))).pausedUntil,
    null,
  );
  // Once the pause ends, the new key makes checkouts again.
  const later = new Date(pausedUntil.getTime() + 1000);
  const rolledKey = await findApiKeyByHash(database.db, hashApiKey(rolled.key));
  assert.equal(
    await cardTestingPause(database.db, rolledKey.uuid, later),
    false,
  );
});
