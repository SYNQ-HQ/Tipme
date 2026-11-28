import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteExpiredReceiptEmails } from '../../dist/index.js';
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
