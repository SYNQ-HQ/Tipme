import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  businessDailyLimitOf,
  businessWithdrawalQuote,
  DEMO_PROFILES,
  opsBusinessDetail,
  requestBusinessWithdrawal,
  setBusinessDailyLimit,
} from '../../dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Owner, 28 Dec 2026: a business can withdraw ₦2,000,000 a day, and staff can raise it for one business.
const OWNER = DEMO_PROFILES[0].userId;
const STAFF = DEMO_PROFILES[1].userId;
const NAIRA = 100n;
const TWO_MILLION = 2_000_000n * NAIRA;
const REASON = 'Agreed with the owner on ticket 4410';
// The database's own clock says when a withdrawal was asked for, so "today" is really today here.
const NOW = new Date();
const TOMORROW = new Date(NOW.getTime() + 86_400_000);

const provider = {
  name: 'mock',
  capabilities: { connectedAccounts: false },
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  payoutBalance: async () => ({ availableMinor: 100_000_000n * NAIRA }),
  quotePayoutFee: async () => ({ feeMinor: 5000n, exact: false }),
};
const providers = { active: provider, withdrawOnly: [] };

test('a business’s daily withdrawal limit', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values) =>
    pool.query(text, values).then((result) => result.rows);
  const codeOf = (promise) =>
    promise.then(
      () => null,
      (error) => error.code ?? String(error),
    );

  /** A business with ₦5,000,000 of its own, as one balanced posting. */
  const rich = async () => {
    await database.fresh();
    const { businessId } = await seedBusiness(database);
    const account = async (code, kind, business) => {
      const id = randomUUID();
      await q(
        `INSERT INTO ledger_accounts (id, code, kind, currency, business_id)
         VALUES ($1, $2, $3, 'NGN', $4) ON CONFLICT DO NOTHING`,
        [id, code, kind, business],
      );
      const [row] = await q(
        `SELECT id FROM ledger_accounts WHERE code = $1 AND business_id IS NOT DISTINCT FROM $2::uuid
           AND profile_id IS NULL AND organisation_id IS NULL AND oauth_app_id IS NULL`,
        [code, business],
      );
      return row.id;
    };
    const from = await account('provider_clearing', 'asset', null);
    const to = await account('business_payable', 'liability', businessId);
    const transaction = randomUUID();
    // One transaction, as the ledger demands: it closes once committed, and must balance.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO ledger_transactions (id, operation_key, operation_type, currency)
         VALUES ($1, $2, 'payment', 'NGN')`,
        [transaction, `test:${transaction}`],
      );
      for (const [side, accountId, business] of [
        ['debit', from, null],
        ['credit', to, businessId],
      ])
        await client.query(
          `INSERT INTO ledger_entries (id, transaction_id, account_id, business_id, side, amount_minor, currency)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'NGN')`,
          [transaction, accountId, business, side, 5_000_000n * NAIRA],
        );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    return businessId;
  };
  const withdraw = (businessId, naira, now = NOW) =>
    requestBusinessWithdrawal(db, {
      businessId,
      userId: OWNER,
      amountMinor: naira * NAIRA,
      idempotencyKey: randomUUID(),
      providers,
      now,
    });
  const quote = (businessId, now = NOW) =>
    businessWithdrawalQuote(db, { businessId, providers, now });
  const setLimit = (businessId, dailyLimitMinor) =>
    db.transaction((tx) =>
      setBusinessDailyLimit(tx, {
        businessId,
        dailyLimitMinor,
        staffUserId: STAFF,
        approvedBy: OWNER,
        reason: REASON,
        now: NOW,
      }),
    );

  await t.test(
    '₦2,000,000 leaves in a day and no more, in one go or in parts, until the next day in Lagos',
    async () => {
      const businessId = await rich();
      assert.equal(
        await codeOf(withdraw(businessId, 2_000_001n)),
        'BUSINESS_DAILY_LIMIT',
      );
      const first = await quote(businessId);
      assert.equal(first.withdrawableMinor, TWO_MILLION);
      assert.deepEqual(first.dailyLimit, {
        limitMinor: TWO_MILLION,
        leftMinor: TWO_MILLION,
      });
      // The rest of the balance is the business's own, and nothing is wrong with it.
      assert.equal(first.ledgerMinor, 5_000_000n * NAIRA);
      assert.equal(first.partial, false);
      await withdraw(businessId, 1_500_000n);
      assert.equal(
        await codeOf(withdraw(businessId, 500_001n)),
        'BUSINESS_DAILY_LIMIT',
      );
      await withdraw(businessId, 500_000n);
      const spent = await quote(businessId);
      assert.equal(spent.withdrawableMinor, 0n);
      assert.equal(spent.dailyLimit.leftMinor, 0n);
      assert.equal(
        await codeOf(withdraw(businessId, 5000n)),
        'BUSINESS_DAILY_LIMIT',
      );
      assert.equal(
        (await quote(businessId, TOMORROW)).withdrawableMinor,
        TWO_MILLION,
      );
      await withdraw(businessId, 2_000_000n, TOMORROW);
    },
  );

  await t.test(
    'two owners asking at the same moment never pass it together',
    async () => {
      const businessId = await rich();
      const answers = await Promise.all([
        codeOf(withdraw(businessId, 1_500_000n)),
        codeOf(withdraw(businessId, 1_500_000n)),
      ]);
      assert.deepEqual(answers.sort(), ['BUSINESS_DAILY_LIMIT', null].sort());
    },
  );

  await t.test('a withdrawal that failed gives its room back', async () => {
    const businessId = await rich();
    const { payoutId } = await withdraw(businessId, 2_000_000n);
    await q(`UPDATE payouts SET status = 'FAILED' WHERE id = $1`, [payoutId]);
    assert.equal((await quote(businessId)).dailyLimit.leftMinor, TWO_MILLION);
  });

  await t.test(
    'a retry of a withdrawal already accepted still gets its answer',
    async () => {
      const businessId = await rich();
      const ask = {
        businessId,
        userId: OWNER,
        amountMinor: TWO_MILLION,
        idempotencyKey: randomUUID(),
        providers,
        now: NOW,
      };
      const first = await requestBusinessWithdrawal(db, ask);
      const again = await requestBusinessWithdrawal(db, ask);
      assert.equal(again.payoutId, first.payoutId);
      assert.equal(again.replayed, true);
    },
  );

  await t.test(
    'staff raise it for one business, and take it back to the usual one',
    async () => {
      const businessId = await rich();
      const other = await seedBusiness(database);
      await setLimit(businessId, 4_000_000n * NAIRA);
      assert.deepEqual(await businessDailyLimitOf(db, businessId), {
        limitMinor: 4_000_000n * NAIRA,
        own: true,
      });
      assert.deepEqual(await businessDailyLimitOf(db, other.businessId), {
        limitMinor: TWO_MILLION,
        own: false,
      });
      await withdraw(businessId, 4_000_000n);
      const { withdrawalLimit } = await opsBusinessDetail(db, businessId);
      assert.deepEqual(withdrawalLimit, {
        dailyMinor: '400000000',
        usualMinor: '200000000',
        mostMinor: '5000000000',
        own: true,
      });
      await setLimit(businessId, null);
      assert.equal((await businessDailyLimitOf(db, businessId)).own, false);
      const audit = await q(
        `SELECT permission, reason FROM audit_events WHERE action = 'business.daily_limit_changed' ORDER BY seq`,
      );
      assert.equal(audit.length, 2);
      assert.equal(audit[0].permission, 'businesses.manage');
      assert.match(audit[0].reason, /200000000/);
      assert.match(audit[0].reason, /400000000/);
    },
  );

  await t.test(
    'never under the usual limit, over the most, or the one already in force',
    async () => {
      const businessId = await rich();
      for (const minor of [
        null,
        0n,
        -1n,
        TWO_MILLION - 1n,
        TWO_MILLION,
        50_000_000n * NAIRA + 1n,
      ])
        assert.equal(
          await codeOf(setLimit(businessId, minor)),
          'INVALID_INPUT',
          String(minor),
        );
      assert.equal(
        await codeOf(setLimit(randomUUID(), null)),
        'BUSINESS_NOT_FOUND',
      );
      await setLimit(businessId, 50_000_000n * NAIRA);
      await assert.rejects(
        q(
          'UPDATE businesses SET daily_withdrawal_limit_minor = 0 WHERE id = $1',
          [businessId],
        ),
        /businesses_daily_withdrawal_limit/,
      );
    },
  );
});
