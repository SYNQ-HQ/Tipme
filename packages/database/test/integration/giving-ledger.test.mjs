import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  bookGiftPayment,
  heldTotal,
  organisationHeld,
} from '../../dist/index.js';
import { seedGift, seedOrganisation } from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Giving phase 2, slice 1 (plan Task 5; C1, C2, C3): organisations are a third owner in the
// ledger. A You collect gift is booked once, as money held for the organisation
// (`held_for_recipients`) and owed to it (`organisation_payable`), and the database itself refuses
// an organisation account, entry or gift posting that is wrong.

const refused = (promise, name) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.constraint ?? error.message), name);
    return true;
  });

test('giving ledger', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A ₦6,000 Free gift priced at 3% (₦180 fee) on the given route. */
  const setUp = async ({ route = 'collect' } = {}) => {
    await database.fresh();
    const org = await seedOrganisation(database.pool, { route });
    const { giftId } = await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      amountMinor: 600_000n,
    });
    await q(
      `UPDATE giving_gifts SET route = $2, fee_bps = 300, fee_minor = 18000, organisation_minor = 582000
        WHERE id = $1`,
      [giftId, route],
    );
    const gift = {
      id: giftId,
      organisationId: org.organisationId,
      route,
      amountMinor: 600_000n,
      currency: 'NGN',
      feeMinor: 18_000n,
      organisationMinor: 582_000n,
    };
    return { org, gift };
  };

  const book = (gift, actual = 9_000n) =>
    db.transaction((tx) => bookGiftPayment(tx, gift, actual));

  await t.test(
    'a collect gift books once under gift_payment.<id>',
    async () => {
      const { org, gift } = await setUp();
      assert.deepEqual(await book(gift), { booked: true });
      assert.deepEqual(await book(gift), { booked: true });
      const transactions = await q(
        `SELECT id, operation_type, operation_key, gift_id, tip_id, trace_id FROM ledger_transactions`,
      );
      assert.equal(transactions.length, 1);
      const [row] = transactions;
      assert.equal(row.operation_type, 'gift_payment');
      assert.equal(row.operation_key, `gift_payment.${gift.id}`);
      assert.equal(row.gift_id, gift.id);
      assert.equal(row.tip_id, null);
      assert.equal(row.trace_id, null);
      const entries = await q(
        `SELECT a.code, e.side, e.amount_minor::text AS amount, e.organisation_id,
              a.organisation_id AS account_organisation, e.profile_id, e.business_id
         FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
        WHERE e.transaction_id = $1
        ORDER BY a.code, e.side`,
        [row.id],
      );
      const ORG = org.organisationId;
      assert.deepEqual(entries, [
        entry('held_for_recipients', 'debit', '582000', ORG),
        entry('organisation_payable', 'credit', '582000', ORG),
        entry('platform_clearing', 'debit', '9000'),
        entry('platform_fee_revenue', 'credit', '18000'),
        entry('provider_fee_expense', 'debit', '9000'),
      ]);
      assert.equal(await organisationHeld(db, ORG), 582_000n);
      assert.equal(await organisationHeld(db, randomUUID()), 0n);
    },
  );

  await t.test(
    "heldTotal counts an organisation's held money (C1)",
    async () => {
      const { gift } = await setUp();
      assert.equal(await heldTotal(db, 'NGN'), 0n);
      await book(gift);
      assert.equal(await heldTotal(db, 'NGN'), 582_000n);
    },
  );

  await t.test(
    "a direct gift books its organisation's payable once",
    async () => {
      const { org, gift } = await setUp({ route: 'direct' });
      assert.deepEqual(await book(gift, 9_000n), { booked: true });
      assert.deepEqual(await book(gift, 9_000n), { booked: true });
      const transactions = await q(
        `SELECT id, operation_type, operation_key, gift_id FROM ledger_transactions`,
      );
      assert.equal(transactions.length, 1);
      assert.equal(transactions[0].operation_type, 'gift_payment');
      assert.equal(transactions[0].operation_key, `gift_payment.${gift.id}`);
      assert.equal(transactions[0].gift_id, gift.id);
      const ORG = org.organisationId;
      assert.deepEqual(
        await q(
          `SELECT a.code, e.side, e.amount_minor::text AS amount, e.organisation_id,
                a.organisation_id AS account_organisation, e.profile_id, e.business_id
             FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
            WHERE e.transaction_id = $1
            ORDER BY a.code, e.side`,
          [transactions[0].id],
        ),
        [
          entry('organisation_payable', 'credit', '582000', ORG),
          entry('platform_fee_revenue', 'credit', '18000'),
          entry('provider_clearing', 'debit', '591000'),
          entry('provider_fee_expense', 'debit', '9000'),
        ],
      );
      // The partner holds the money: nothing is held by TipMe for the organisation.
      assert.equal(await organisationHeld(db, ORG), 0n);
    },
  );

  await t.test(
    'a direct gift with no price snapshot is not booked',
    async () => {
      const { gift } = await setUp({ route: 'direct' });
      await assert.rejects(
        book({ ...gift, feeMinor: null, organisationMinor: null }),
        /no price snapshot/,
      );
      assert.equal(await database.count('ledger_transactions'), 0);
    },
  );

  await t.test(
    'a collect gift books once however often it is confirmed',
    async () => {
      const { gift } = await setUp();
      for (let i = 0; i < 3; i += 1)
        assert.deepEqual(await book(gift), { booked: true });
      const rows = await q(
        `SELECT operation_type FROM ledger_transactions WHERE gift_id = $1`,
        [gift.id],
      );
      assert.deepEqual(rows, [{ operation_type: 'gift_payment' }]);
      assert.equal(await database.count('ledger_transactions'), 1);
    },
  );

  await t.test(
    'a collect gift without its price snapshot is refused',
    async () => {
      const { gift } = await setUp();
      await assert.rejects(
        book({ ...gift, feeMinor: null, organisationMinor: null }),
      );
      assert.equal(await database.count('ledger_transactions'), 0);
    },
  );

  const account = (code, values = {}) =>
    q(
      `INSERT INTO ledger_accounts (id, code, kind, currency, profile_id, organisation_id)
       VALUES ($1, $2, $3, 'NGN', $4, $5) RETURNING id`,
      [
        randomUUID(),
        code,
        values.kind ?? 'liability',
        values.profileId ?? null,
        values.organisationId ?? null,
      ],
    ).then((rows) => rows[0].id);

  await t.test(
    'the database refuses a wrong organisation account, entry or gift posting',
    async () => {
      const { org, gift } = await setUp();
      const other = await seedOrganisation(database.pool, {
        route: 'collect',
      });
      const ORG = org.organisationId;
      // An organisation_payable always has its organisation, and nothing else of TipMe's does.
      await refused(
        account('organisation_payable'),
        /ledger_accounts_organisation/,
      );
      await refused(
        account('platform_fee_revenue', {
          kind: 'revenue',
          organisationId: ORG,
        }),
        /ledger_accounts_organisation/,
      );
      await refused(
        account('recipient_payable', { organisationId: ORG }),
        /ledger_accounts_organisation/,
      );
      // One owner per account.
      await refused(
        account('held_for_recipients', {
          kind: 'asset',
          profileId: ADA,
          organisationId: ORG,
        }),
        /ledger_accounts_one_owner/,
      );
      // One account per organisation, code and currency.
      const payable = await account('organisation_payable', {
        organisationId: ORG,
      });
      await refused(
        account('organisation_payable', { organisationId: ORG }),
        /ledger_accounts_identity/,
      );
      await account('organisation_payable', {
        organisationId: other.organisationId,
      });
      const held = await account('held_for_recipients', {
        kind: 'asset',
        organisationId: ORG,
      });

      // An entry's organisation is its account's.
      const post = async ({
        type = 'gift_payment',
        giftId = gift.id,
        entryOrg,
      }) => {
        const client = await database.pool.connect();
        try {
          await client.query('BEGIN');
          const id = randomUUID();
          await client.query(
            `INSERT INTO ledger_transactions (id, operation_type, operation_key, currency, gift_id)
             VALUES ($1, $2, $3, 'NGN', $4)`,
            [id, type, randomUUID(), giftId],
          );
          for (const [accountId, side, organisationId] of [
            [held, 'debit', entryOrg ?? ORG],
            [payable, 'credit', ORG],
          ])
            await client.query(
              `INSERT INTO ledger_entries (id, transaction_id, account_id, organisation_id, side, amount_minor, currency)
               VALUES ($1, $2, $3, $4, $5, 100, 'NGN')`,
              [randomUUID(), id, accountId, organisationId, side],
            );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      };
      await refused(
        post({ entryOrg: other.organisationId }),
        /ledger_entries_organisation_account/,
      );
      // A gift payment names its gift.
      await refused(post({ giftId: null }), /ledger_transactions_gift/);
      // The same rows, right, are accepted.
      await post({});
      assert.equal(await organisationHeld(db, ORG), 100n);
    },
  );
});

function entry(code, side, amount, organisation = null) {
  return {
    code,
    side,
    amount,
    organisation_id: organisation,
    account_organisation: organisation,
    profile_id: null,
    business_id: null,
  };
}
