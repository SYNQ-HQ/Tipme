import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addGivingBranch,
  giftReceiptView,
  registerOrganisation,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 12 (spec §6.1 "Receipts", §8): what a giver's receipt reads. A gift is pending
// until the server's read-back says otherwise; the answer carries nothing about the giver.

const [ADA] = DEMO_PROFILES;

test('gift receipt view', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  const setUp = async ({ verified = true } = {}) => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    const org = await registerOrganisation(db, ADA.userId, {
      name: 'Grace Assembly',
      slug: 'grace',
      type: 'church',
      contactName: 'Example Contact',
      contactEmail: 'contact@example.com',
    });
    await q(
      `UPDATE giving_organisations SET plan = 'pro', branches_on = true, logo_path = '/v1/giving-images/${org.id}/logo/1.webp' WHERE id = $1`,
      [org.id],
    );
    if (verified)
      await q(
        `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
        [org.id],
      );
    const [category] = await q(
      `SELECT id FROM giving_categories WHERE organisation_id = $1 AND slug = 'offering'`,
      [org.id],
    );
    return { org, categoryId: category.id };
  };
  const gift = async (org, categoryId, values = {}) => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_gifts (id, organisation_id, branch_id, category_id, reference, amount_minor, currency, status, verified_at, source, giver_name, note, purpose_note, receipt_email_sealed, receipt_email_hint, share_contact, provider, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, 500000, 'NGN', $6, $7, 'link', 'Example Giver', 'A private note', 'A purpose', 'sealed-bytes', 'a***@example.com', true, 'mock', $8)`,
      [
        id,
        org.id,
        values.branchId ?? null,
        categoryId,
        values.reference ?? `GIFT-${id.slice(0, 8)}`,
        values.status ?? 'pending',
        values.status === 'successful' ? new Date() : null,
        randomUUID(),
      ],
    );
    return id;
  };

  await t.test('an unknown gift is null', async () => {
    await setUp();
    assert.equal(await giftReceiptView(db, randomUUID()), null);
  });

  await t.test(
    'the receipt is pending until read-back says succeeded',
    async () => {
      const { org, categoryId } = await setUp();
      const id = await gift(org, categoryId);
      const pending = await giftReceiptView(db, id);
      assert.equal(pending.status, 'pending');
      assert.equal(pending.amountMinor, '500000');
      assert.equal(pending.category, 'Offering');
      assert.equal(pending.branch, null);
      assert.equal(pending.paidVia, 'Paid via TipMe for Grace Assembly');
      assert.deepEqual(pending.organisation, {
        name: 'Grace Assembly',
        slug: 'grace',
        logoPath: `/v1/giving-images/${org.id}/logo/1.webp`,
      });
      // Flipping the row (what Task 18's verification does) is the only way it becomes successful.
      await q(
        `UPDATE giving_gifts SET status = 'successful', verified_at = now() WHERE id = $1`,
        [id],
      );
      assert.equal((await giftReceiptView(db, id)).status, 'successful');
    },
  );

  await t.test(
    'no email, name, note or purpose: the keys are fixed',
    async () => {
      const { org, categoryId } = await setUp();
      const id = await gift(org, categoryId, { status: 'successful' });
      const view = await giftReceiptView(db, id);
      assert.deepEqual(Object.keys(view).sort(), [
        'amountMinor',
        'branch',
        'category',
        'createdAt',
        'organisation',
        'paidVia',
        'reference',
        'status',
      ]);
      const text = JSON.stringify(view);
      for (const secret of [
        'Example Giver',
        'A private note',
        'A purpose',
        'sealed-bytes',
        'a***@example.com',
      ])
        assert.ok(!text.includes(secret), secret);
      assert.match(view.createdAt, /^\d{4}-\d\d-\d\dT/);
    },
  );

  await t.test('a branch gift names its branch', async () => {
    const { org, categoryId } = await setUp();
    const branch = await addGivingBranch(db, ADA.userId, org.id, {
      name: 'Ikeja',
      slug: 'ikeja',
      city: 'Lagos',
    });
    const id = await gift(org, categoryId, { branchId: branch.id });
    assert.equal((await giftReceiptView(db, id)).branch, 'Ikeja');
  });

  await t.test(
    'failed and refunded gifts say so; an archived category still reads',
    async () => {
      const { org, categoryId } = await setUp();
      const failed = await gift(org, categoryId, { status: 'failed' });
      const refunded = await gift(org, categoryId, { status: 'refunded' });
      await q(
        `UPDATE giving_categories SET archived_at = now() WHERE id = $1`,
        [categoryId],
      );
      assert.equal((await giftReceiptView(db, failed)).status, 'failed');
      const view = await giftReceiptView(db, refunded);
      assert.equal(view.status, 'refunded');
      assert.equal(view.category, 'Offering');
    },
  );

  await t.test(
    'an organisation TipMe has not verified shows no logo (G-R14)',
    async () => {
      const { org, categoryId } = await setUp({ verified: false });
      const id = await gift(org, categoryId);
      const view = await giftReceiptView(db, id);
      assert.equal(view.organisation.logoPath, null);
      assert.equal(view.organisation.name, 'Grace Assembly');
    },
  );
});
