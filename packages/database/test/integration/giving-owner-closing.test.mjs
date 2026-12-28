import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  bookGiftPayment,
  deleteAccount,
  givingReadinessFor,
  mailSealing,
  publicGivingPage,
  startGift,
} from '../../dist/index.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// The owner of a Giving organisation closing their account: it waits while the organisation has
// money in it, or on its way to it or its bank (owner's decision, 28 Dec 2026). Once they have closed,
// its page takes no more gifts: nobody else can become its owner, so nobody could look after them.

const SEALING = mailSealing(Buffer.alloc(32, 7));
const READY = {
  wired: { direct: true, collect: true },
  collectOn: true,
  providers: { direct: 'mock', collect: 'mock' },
};
const HAS_MONEY = 'GIVING_ORG_HAS_MONEY';

/** What closing `userId`'s account answers: null when it closed. */
async function closing({ db, pool }, userId) {
  let refused = null;
  try {
    await deleteAccount(db, { userId, sealing: SEALING });
  } catch (error) {
    refused = error.code ?? String(error);
  }
  const { rows } = await pool.query(
    'SELECT deleted_at IS NOT NULL AS closed FROM users WHERE id = $1',
    [userId],
  );
  assert.equal(rows[0].closed, refused === null);
  return refused;
}

async function setUp(t, organisation) {
  const database = await useDatabase(t);
  await database.fresh();
  return { database, org: await seedOrganisation(database.pool, organisation) };
}

/** A gift of ₦1,000 on `route`, confirmed and booked. */
async function booked({ db, pool }, org, route) {
  const { giftId } = await seedGift(pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
    amountMinor: 100_000n,
  });
  await pool.query(
    `UPDATE giving_gifts SET route = $2, fee_bps = 0, fee_minor = 0, organisation_minor = 100000
      WHERE id = $1`,
    [giftId, route],
  );
  await db.transaction((tx) =>
    bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId: org.organisationId,
        route,
        amountMinor: 100_000n,
        currency: 'NGN',
        feeMinor: 0n,
        organisationMinor: 100_000n,
      },
      0n,
    ),
  );
}

const payout = ({ pool }, org, status) =>
  pool.query(
    `INSERT INTO payouts (id, organisation_id, currency, amount_minor, user_fee_minor, status,
            provider, idempotency_key, request_fingerprint)
     VALUES ($1, $2, 'NGN', 100000, 0, $3, 'mock', $4, 'fp')`,
    [randomUUID(), org.organisationId, status, randomUUID()],
  );

for (const route of ['direct', 'collect'])
  test(`the owner can’t close while a ${route} gift’s money is the organisation’s`, async (t) => {
    const { database, org } = await setUp(t, { route });
    await booked(database, org, route);
    assert.equal(await closing(database, org.ownerId), HAS_MONEY);
  });

test('nor while a gift is still being paid; once it ends unpaid, they can', async (t) => {
  const { database, org } = await setUp(t);
  const { giftId } = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
    status: 'pending',
  });
  assert.equal(await closing(database, org.ownerId), HAS_MONEY);
  await database.pool.query(
    `UPDATE giving_gifts SET status = 'failed', failure = 'not_paid' WHERE id = $1`,
    [giftId],
  );
  assert.equal(await closing(database, org.ownerId), null);
});

test('nor while its withdrawal is on the way, though nothing is left to withdraw', async (t) => {
  const { database, org } = await setUp(t);
  await booked(database, org, 'direct');
  await payout(database, org, 'PROCESSING');
  assert.equal(await closing(database, org.ownerId), HAS_MONEY);
});

test('a suspended organisation’s money counts too', async (t) => {
  const { database, org } = await setUp(t);
  await booked(database, org, 'direct');
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
            suspended_reason = 'checking' WHERE id = $1`,
    [org.organisationId],
  );
  assert.equal(await closing(database, org.ownerId), HAS_MONEY);
});

test('an owner whose organisation has no money can close', async (t) => {
  const { database, org } = await setUp(t);
  assert.equal(await closing(database, org.ownerId), null);
});

test('an admin who isn’t the owner can close, whatever the organisation holds', async (t) => {
  const { database, org } = await setUp(t);
  await booked(database, org, 'direct');
  const admin = await seedAdmin(database.pool, org.organisationId, 'hq_admin');
  assert.equal(await closing(database, admin), null);
});

test('someone else’s organisation doesn’t stop anybody closing', async (t) => {
  const { database, org } = await setUp(t);
  await booked(database, org, 'direct');
  assert.equal(await closing(database, await seedUser(database.pool)), null);
});

test('once the owner has closed, the page takes no gifts, whoever else is an admin', async (t) => {
  const { database, org } = await setUp(t);
  const { db, pool } = database;
  await seedAdmin(pool, org.organisationId, 'hq_admin');
  const { rows } = await pool.query(
    'SELECT slug FROM giving_organisations WHERE id = $1',
    [org.organisationId],
  );
  const { slug } = rows[0];
  const taking = async () =>
    (await publicGivingPage(db, slug, [], READY)).organisation.takingGifts;
  assert.equal(await taking(), true);

  assert.equal(await closing(database, org.ownerId), null);
  assert.equal(await taking(), false);
  assert.deepEqual(
    await givingReadinessFor(db, {
      organisationId: org.organisationId,
      verified: true,
      route: 'direct',
      readiness: READY,
    }),
    { takingGifts: false, reason: 'owner_closed' },
  );

  // A page opened before is refused too, and nothing is stored or asked of the partner.
  const never = () => assert.fail('the partner must not be asked');
  const collection = { name: 'mock', start: never, verify: never };
  await assert.rejects(
    startGift(db, { direct: collection, collect: collection }, SEALING, {
      collectOn: true,
      organisation: slug,
      category: 'offering',
      amountMinor: '500000',
      totalMinor: '500000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
      urls: { webOrigin: 'http://localhost:3000' },
      receiptTokenOf: (id) => `token-${id}`,
    }),
    { code: 'GIVING_NOT_TAKING_GIFTS' },
  );
  const gifts = await pool.query('SELECT count(*)::int AS n FROM giving_gifts');
  assert.equal(gifts.rows[0].n, 0);
});
