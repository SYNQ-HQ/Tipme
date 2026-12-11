import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { bookGiftPayment, releaseWaitingTransfers } from '../../dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Giving phase 2, slice 3a (plan Task 8): a You collect gift's transfer to its organisation is
// scheduled once, and released after the organisation's wait or at a switch to direct. Pretend
// provider only: nothing here reaches the payment partner.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('gift transfers', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A You collect organisation with a matched mock bank, defaults. */
  const setUp = async ({
    bank = true,
    route = 'collect',
    fresh = true,
  } = {}) => {
    if (fresh) await database.fresh();
    const org = await seedOrganisation(database.pool, { route });
    if (bank) await seedOrganisationBank(database.pool, org.organisationId);
    return org;
  };

  /** A verified collect gift at 3% (fee_minor and organisation_minor snapshotted), not yet booked. */
  const gift = async (org, naira, { createdAt = new Date() } = {}) => {
    const amountMinor = BigInt(naira) * 100n;
    const feeMinor = (amountMinor * 3n) / 100n;
    const { giftId } = await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      amountMinor,
      createdAt,
    });
    await q(
      `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = $2,
              organisation_minor = $3, charge_reference = 'ch_' || id::text WHERE id = $1`,
      [giftId, String(feeMinor), String(amountMinor - feeMinor)],
    );
    return {
      id: giftId,
      organisationId: org.organisationId,
      route: 'collect',
      amountMinor,
      currency: 'NGN',
      feeMinor,
      organisationMinor: amountMinor - feeMinor,
    };
  };

  const book = (g) => db.transaction((tx) => bookGiftPayment(tx, g, 0n));
  const shares = (organisationId) =>
    q(
      `SELECT c.*, g.verified_at,
              extract(epoch FROM (c.release_after - g.verified_at))::int AS wait_seconds
         FROM collect_transfers c JOIN giving_gifts g ON g.id = c.gift_id
        WHERE c.organisation_id = $1 ORDER BY g.created_at, c.id`,
      [organisationId],
    );

  await t.test('scheduling a gift transfer twice makes one row', async () => {
    const org = await setUp();
    const g = await gift(org, 6_000);
    await book(g);
    await book(g);
    const rows = await shares(org.organisationId);
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.kind, 'share');
    assert.equal(row.gift_id, g.id);
    assert.equal(row.idempotency_key, `tipme-gift-transfer-${g.id}`);
    assert.equal(row.amount_minor, String(g.organisationMinor));
    assert.equal(row.status, 'waiting');
    assert.equal(row.provider, 'mock');
    assert.equal(row.environment, 'sandbox');
    assert.equal(row.charge_reference, `ch_${g.id}`);
    assert.equal(row.tip_id, null);
    assert.equal(row.profile_id, null);
  });

  await t.test('the first ₦200,000 of gifts has no wait', async () => {
    const org = await setUp();
    const first = await gift(org, 150_000);
    await book(first);
    const second = await gift(org, 60_000);
    await book(second);
    const [a, b] = await shares(org.organisationId);
    assert.equal(a.gift_id, first.id);
    assert.equal(a.wait_seconds, 0);
    assert.equal(a.release_after.getTime(), a.verified_at.getTime());
    assert.equal(a.next_try_at.getTime(), a.verified_at.getTime());
    // The gift that crosses the line waits in full.
    assert.equal(b.gift_id, second.id);
    assert.equal(b.wait_seconds, 24 * 3600);
  });

  await t.test('the wait halves per clean gift day', async () => {
    const org = await setUp();
    // The organisation is 5 days old and had a gift on a completed day: one clean day.
    await q(
      `UPDATE giving_organisations SET created_at = now() - interval '5 days' WHERE id = $1`,
      [org.organisationId],
    );
    await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      createdAt: new Date(Date.now() - 30 * HOUR),
    });
    const big = await gift(org, 250_000);
    await book(big);
    const [row] = await shares(org.organisationId);
    assert.equal(row.wait_seconds, 12 * 3600);
  });

  await t.test('a gift waits for a checked bank', async () => {
    const org = await setUp({ bank: false });
    const g = await gift(org, 6_000);
    await book(g);
    const later = new Date(Date.now() + 2 * DAY);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    assert.equal((await shares(org.organisationId))[0].status, 'waiting');
    // A bank the partner calls usable but whose name is under review is not a checked bank.
    await seedOrganisationBank(database.pool, org.organisationId, {
      nameCheck: 'review',
    });
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    await q(`UPDATE payout_destinations SET name_check = 'matched'`);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 1);
    const [row] = await shares(org.organisationId);
    assert.equal(row.status, 'ready');
    assert.equal(row.account_reference, org.organisationId);
  });

  await t.test(
    'a switch to direct releases waiting gifts at once',
    async () => {
      const org = await setUp();
      const staying = await setUp({ fresh: false });
      await book(await gift(org, 250_000));
      await book(await gift(staying, 250_000));
      const now = new Date(Date.now() + HOUR);
      // Still on collect and inside its wait: waiting.
      assert.equal(await releaseWaitingTransfers(db, { now }), 0);
      await q(
        `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
        [org.organisationId],
      );
      assert.equal(await releaseWaitingTransfers(db, { now }), 1);
      const [row] = await shares(org.organisationId);
      assert.equal(row.status, 'ready');
      assert.equal(row.account_reference, org.organisationId);
      // The organisation that stayed on collect still waits.
      assert.equal((await shares(staying.organisationId))[0].status, 'waiting');
    },
  );

  await t.test('a gift inside its wait stays waiting on collect', async () => {
    const org = await setUp();
    await book(await gift(org, 250_000));
    const now = new Date(Date.now() + HOUR);
    assert.equal(
      await releaseWaitingTransfers(db, {
        now,
        organisationId: org.organisationId,
      }),
      0,
    );
    assert.equal((await shares(org.organisationId))[0].status, 'waiting');
  });

  await t.test("a suspended organisation's gifts wait", async () => {
    const org = await setUp();
    await book(await gift(org, 6_000));
    await q(
      `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
              suspended_reason = 'test' WHERE id = $1`,
      [org.organisationId],
    );
    const later = new Date(Date.now() + 2 * DAY);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    await q(
      `UPDATE giving_organisations SET status = 'verified', suspended_at = NULL,
              suspended_reason = NULL WHERE id = $1`,
      [org.organisationId],
    );
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 1);
  });

  await t.test('tip shares release as before', async () => {
    await database.fresh();
    // A verified recipient with a usable bank, and one share waiting past its delay. Foreign keys
    // are skipped as other tests place states.
    const client = await database.pool.connect();
    const tipId = randomUUID();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        `UPDATE profiles SET collect_verified_at = now() WHERE id = $1`,
        [ADA],
      );
      await client.query(
        `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
           bank_name, account_last4, status)
         VALUES ($1, $2, 'mock', $3, '058', 'Guaranty Trust Bank', '6789', 'usable')`,
        [randomUUID(), ADA, `dest_${randomUUID().slice(0, 8)}`],
      );
      await client.query(
        `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, provider, environment,
           amount_minor, currency, status, idempotency_key, release_after)
         VALUES ($1, 'share', $2::uuid, $3, 'mock', 'sandbox', 95000, 'NGN', 'waiting',
                 'tipme-collect-' || $2::text, now() + interval '1 hour')`,
        [randomUUID(), tipId, ADA],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    assert.equal(
      await releaseWaitingTransfers(db, {
        profileId: ADA,
        now: new Date(Date.now() - HOUR),
      }),
      0,
    );
    assert.equal(
      await releaseWaitingTransfers(db, {
        profileId: ADA,
        now: new Date(Date.now() + 2 * HOUR),
      }),
      1,
    );
    const [row] = await q(
      `SELECT status, account_reference FROM collect_transfers WHERE tip_id = $1`,
      [tipId],
    );
    assert.deepEqual(row, { status: 'ready', account_reference: ADA });
  });
});
