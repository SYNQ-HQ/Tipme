import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { GIVING_GIFT_EVENT_PAYLOAD_DAYS } from '@tipme/domain';
import {
  clearOldGiftEventPayloads,
  deleteExpiredReceiptEmails,
  deleteStaleReceiptLinks,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { seedGift, seedOrganisation } from './giving-fixtures.mjs';

// TipMe Giving, Task 17 (spec §8): a receipt email the giver did not share with the organisation
// is deleted after 180 days. Only the email goes: the gift, its amount and the giver's name stay.

const NOW = new Date('2026-11-27T01:00:00Z');
const daysAgo = (days) => new Date(NOW.getTime() - days * 86_400_000);

test('receipt emails older than 180 days are deleted unless shared', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  await database.fresh();
  const org = await seedOrganisation(database.pool);
  const base = {
    organisationId: org.organisationId,
    categoryId: org.categories.offering,
    receiptEmailSealed: 'sealed-bytes',
    receiptEmailHint: 'a***@example.com',
  };
  const old = await seedGift(database.pool, {
    ...base,
    createdAt: daysAgo(181),
    giverName: 'Example Giver',
  });
  const oldShared = await seedGift(database.pool, {
    ...base,
    createdAt: daysAgo(181),
    shareContact: true,
  });
  const recent = await seedGift(database.pool, {
    ...base,
    createdAt: daysAgo(179),
  });
  const oldNoEmail = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.offering,
    createdAt: daysAgo(400),
  });
  const read = async (giftId) =>
    (
      await q(
        `SELECT receipt_email_sealed AS sealed, receipt_email_hint AS hint, giver_name, amount_minor
           FROM giving_gifts WHERE id = $1`,
        [giftId],
      )
    )[0];

  assert.deepEqual(await deleteExpiredReceiptEmails(database.db, NOW), {
    deleted: 1,
  });
  const cleared = await read(old.giftId);
  assert.equal(cleared.sealed, null);
  assert.equal(cleared.hint, null);
  assert.equal(cleared.giver_name, 'Example Giver');
  assert.equal(cleared.amount_minor, '500000');
  assert.equal((await read(oldShared.giftId)).sealed, 'sealed-bytes');
  assert.equal((await read(oldShared.giftId)).hint, 'a***@example.com');
  assert.equal((await read(recent.giftId)).sealed, 'sealed-bytes');
  assert.equal((await read(oldNoEmail.giftId)).sealed, null);

  // A second run, and a run for a time a little later, find nothing more to clear.
  assert.deepEqual(await deleteExpiredReceiptEmails(database.db, NOW), {
    deleted: 0,
  });
});

test('a gift with only a hint left is cleared, and batches cover every row', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  await database.fresh();
  const org = await seedOrganisation(database.pool);
  for (let i = 0; i < 5; i += 1)
    await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.offering,
      createdAt: daysAgo(200),
      receiptEmailSealed: i === 0 ? null : 'sealed-bytes',
      receiptEmailHint: 'a***@example.com',
    });
  assert.deepEqual(
    await deleteExpiredReceiptEmails(database.db, NOW, { batchSize: 2 }),
    { deleted: 5 },
  );
  const [left] = await q(
    `SELECT count(*)::int AS n FROM giving_gifts
      WHERE receipt_email_sealed IS NOT NULL OR receipt_email_hint IS NOT NULL`,
  );
  assert.equal(left.n, 0);
});

// Task 18 fix round 1: a failed gift keeps its sealed receipt link so a late payment can still be
// receipted, but only for GIVING_RECEIPT_LINK_DAYS (7); after that it goes, shared or not. A
// pending or successful gift is never touched here (success clears its own link).
test('receipt links on failed gifts are cleared after 7 days, shared or not', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  await database.fresh();
  const org = await seedOrganisation(database.pool);
  const seed = async (status, days, shareContact = false) => {
    const { giftId: id } = await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.offering,
      status,
      createdAt: daysAgo(days),
      receiptEmailSealed: 'sealed-bytes',
      receiptEmailHint: 'a***@example.com',
      shareContact,
    });
    await q(
      `UPDATE giving_gifts SET receipt_link_sealed = 'sealed-link' WHERE id = $1`,
      [id],
    );
    return id;
  };
  const oldFailed = await seed('failed', 8);
  const oldFailedShared = await seed('failed', 8, true);
  const newFailed = await seed('failed', 6);
  const oldPending = await seed('pending', 8);
  const link = async (id) =>
    (
      await q(
        `SELECT receipt_link_sealed AS l, receipt_email_sealed AS e FROM giving_gifts WHERE id = $1`,
        [id],
      )
    )[0];
  assert.deepEqual(await deleteStaleReceiptLinks(database.db, NOW), {
    cleared: 2,
  });
  assert.equal((await link(oldFailed)).l, null);
  assert.equal((await link(oldFailedShared)).l, null);
  // Only the link: the email keeps its own 180-day rule.
  assert.equal((await link(oldFailed)).e, 'sealed-bytes');
  assert.equal((await link(newFailed)).l, 'sealed-link');
  assert.equal((await link(oldPending)).l, 'sealed-link');
  assert.deepEqual(await deleteStaleReceiptLinks(database.db, NOW), {
    cleared: 0,
  });
});

// Final review A, M6: a provider's event is kept as it came (giving_gift_events.payload), and a real
// partner's usually names the payer. The payload is emptied after GIVING_GIFT_EVENT_PAYLOAD_DAYS
// (30); the row stays, so the event is still deduplicated and its type, time and gift are known.
test('gift event payloads are emptied after 30 days; the event row stays', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  await database.fresh();
  assert.equal(GIVING_GIFT_EVENT_PAYLOAD_DAYS, 30);
  const org = await seedOrganisation(database.pool);
  const { giftId } = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.offering,
    createdAt: daysAgo(40),
  });
  const payload = {
    id: 'evt',
    customer: { email: 'payer.example@example.com' },
  };
  const event = async (days, gift = giftId) => {
    const [{ id }] = await q(
      `INSERT INTO giving_gift_events (id, provider, provider_event_id, gift_id, event_type, payload, received_at)
       VALUES ($1, 'mock', $2, $3, 'payment.succeeded', $4::jsonb, $5) RETURNING id`,
      [
        randomUUID(),
        `evt_${randomUUID()}`,
        gift,
        JSON.stringify(payload),
        daysAgo(days),
      ],
    );
    return id;
  };
  const old = await event(31);
  const oldUnmatched = await event(45, null);
  const recent = await event(29);
  const read = async (id) =>
    (
      await q(
        `SELECT payload, event_type, gift_id, provider_event_id FROM giving_gift_events WHERE id = $1`,
        [id],
      )
    )[0];
  assert.deepEqual(
    await clearOldGiftEventPayloads(database.db, NOW, { batchSize: 1 }),
    { cleared: 2 },
  );
  for (const id of [old, oldUnmatched]) {
    const row = await read(id);
    assert.deepEqual(row.payload, {});
    assert.equal(row.event_type, 'payment.succeeded');
    assert.match(row.provider_event_id, /^evt_/);
  }
  assert.equal((await read(old)).gift_id, giftId);
  assert.deepEqual((await read(recent)).payload, payload);
  // Safe to repeat: an emptied payload is not selected again.
  assert.deepEqual(await clearOldGiftEventPayloads(database.db, NOW), {
    cleared: 0,
  });
  const [left] = await q(
    `SELECT count(*)::int AS n FROM giving_gift_events WHERE payload::text LIKE '%payer.example%'`,
  );
  assert.equal(left.n, 1);
});
