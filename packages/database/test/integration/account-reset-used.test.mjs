import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  paymentSetupSummary,
  paymentSetupUsed,
  recordUnmatchedEvent,
} from '../../dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 3): whether a page's payment account has received money
// (spec §4.1). Each signal alone makes the account used; anything that never moved money doesn't.

/** Rows written as they are, with triggers and their checks bypassed (as other tests place states). */
async function raw(pool, write) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await write((sql, params) => client.query(sql, params));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  return database;
}

/** A payment account row; Ada's Bachs sandbox account `acct_ada` unless stated. */
async function account(
  pool,
  {
    profileId = ADA,
    businessId = null,
    provider = 'bachs',
    reference = 'acct_ada',
    status = 'ONBOARDING',
  } = {},
) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO payment_accounts (id, profile_id, business_id, provider, environment,
            provider_account_reference, status)
     VALUES ($1, $2, $3, $4, 'sandbox', $5, $6)`,
    [
      id,
      businessId ? null : profileId,
      businessId,
      provider,
      reference,
      status,
    ],
  );
  return id;
}

/** A tip on Ada's page whose attempt was charged on `reference`, in `status`. */
async function attempt(database, reference, status) {
  const quote = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await raw(database.pool, (q) =>
    q(
      `UPDATE payment_attempts SET provider = 'bachs', provider_reference = $2, status = $3
        WHERE id = $1`,
      [intent.attemptId, reference, status],
    ),
  );
}

async function payout(
  pool,
  { reference = 'acct_ada', businessId = null } = {},
) {
  const id = randomUUID();
  await raw(pool, (q) =>
    q(
      `INSERT INTO payouts (id, profile_id, business_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint, account_reference)
       VALUES ($1, $2, $3, 'NGN', 100000, 'FAILED', 'bachs', $4, 'fp', $5)`,
      [id, businessId ? null : ADA, businessId, `key-${id}`, reference],
    ),
  );
  return id;
}

async function collectTransfer(pool, { status, sentAt = null, paidAt = null }) {
  const tipId = randomUUID();
  await raw(pool, (q) =>
    q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider,
              environment, amount_minor, currency, status, idempotency_key, sent_at, paid_at)
       VALUES (gen_random_uuid(), 'share', $1::uuid, $2, 'acct_ada', 'bachs', 'sandbox', 1000,
               'NGN', $3, 'tipme-collect-' || $1::text, $4, $5)`,
      [tipId, ADA, status, sentAt, paidAt],
    ),
  );
}

/** A provider event no tip, payout or account matched, stored as the webhook stores it. */
async function unmatchedEvent(db, payload, provider = 'bachs') {
  const stored = await recordUnmatchedEvent(db, {
    provider,
    providerEventId: `evt_${randomUUID()}`,
    eventType: payload.eventType,
    payload: { eventId: 'evt', ...payload },
    reason: payload.kind === 'account' ? 'unknown_account' : 'unknown_attempt',
  });
  assert.equal(stored, 'stored');
}

const used = async (database) => paymentSetupUsed(database.db, ADA);

test('paymentSetupUsed', async (t) => {
  await t.test('an account nothing touched is not used', async (t) => {
    const database = await fresh(t);
    const id = await account(database.pool);
    const map = await used(database);
    assert.deepEqual([...map], [[id, false]]);
    assert.equal(paymentSetupSummary(map), 'clear');
  });

  await t.test('no accounts: an empty map, cleared', async (t) => {
    const database = await fresh(t);
    const map = await used(database);
    assert.equal(map.size, 0);
    assert.equal(paymentSetupSummary(map), 'clear');
  });

  const signals = [
    {
      name: 'a tip charged on it (VERIFIED_SUCCEEDED)',
      seed: (database) =>
        attempt(database, 'acct_ada:chk_1', 'VERIFIED_SUCCEEDED'),
    },
    {
      name: 'a tip charged on it (PENDING)',
      seed: (database) => attempt(database, 'acct_ada:chk_1', 'PENDING'),
    },
    {
      name: 'a withdrawal from it, even a failed one',
      seed: ({ pool }) => payout(pool),
    },
    {
      name: 'a You collect transfer sent to it',
      seed: ({ pool }) =>
        collectTransfer(pool, { status: 'sent', sentAt: new Date() }),
    },
    {
      name: 'a You collect transfer paid to it',
      seed: ({ pool }) =>
        collectTransfer(pool, { status: 'paid', paidAt: new Date() }),
    },
    {
      name: 'a fee top-up to it',
      seed: async ({ pool }) => {
        const payoutId = await payout(pool, { reference: 'acct_other' });
        await raw(pool, (q) =>
          q(
            `INSERT INTO provider_fee_credits (account_reference, provider, currency, amount_minor,
                    transfer_reference, payout_id)
             VALUES ('acct_ada', 'bachs', 'NGN', 5000, $1, $2)`,
            [`trf_${randomUUID()}`, payoutId],
          ),
        );
      },
    },
    {
      name: 'a Pro month paid from it',
      seed: ({ pool }) =>
        raw(pool, (q) =>
          q(
            `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency,
                    status, idempotency_key, fingerprint, account_reference)
             VALUES (gen_random_uuid(), $1, 'balance', gen_random_uuid(), 500000, 'NGN', 'PAID',
                     'key', 'fp', 'acct_ada')`,
            [ADA],
          ),
        ),
    },
    {
      name: 'a business-share transfer from it',
      seed: ({ pool }) =>
        raw(pool, (q) =>
          q(
            `INSERT INTO share_transfers (id, tip_id, kind, business_id, profile_id, currency,
                    amount_minor, status, provider, reversal_transaction_id)
             VALUES (gen_random_uuid(), gen_random_uuid(), 'recover', gen_random_uuid(), $1, 'NGN',
                     1000, 'done', 'bachs', gen_random_uuid())`,
            [ADA],
          ),
        ),
    },
    {
      name: 'a payment event on it that matched no tip',
      seed: ({ db }) =>
        unmatchedEvent(db, {
          kind: 'payment',
          eventType: 'collection.succeeded',
          accountReference: 'acct_ada',
          providerReference: 'acct_ada:chk_9',
          operationReference: null,
          status: 'pending',
          amountMinor: 200000n,
          currency: 'NGN',
        }),
    },
    {
      name: 'an unmatched event naming it only through its charge',
      seed: ({ db }) =>
        unmatchedEvent(db, {
          kind: 'reversal',
          eventType: 'refund.created',
          accountReference: null,
          providerReference: 'acct_ada:chk_9',
          operationReference: null,
        }),
    },
  ];
  for (const signal of signals)
    await t.test(`${signal.name}: used`, async (t) => {
      const database = await fresh(t);
      const id = await account(database.pool);
      await signal.seed(database);
      const map = await used(database);
      assert.deepEqual([...map], [[id, true]]);
      assert.equal(paymentSetupSummary(map), 'keep');
    });

  await t.test("failed and expired attempts don't count", async (t) => {
    const database = await fresh(t);
    const id = await account(database.pool);
    await attempt(database, 'acct_ada:chk_2', 'VERIFIED_FAILED');
    await attempt(database, 'acct_ada:chk_3', 'EXPIRED');
    assert.deepEqual([...(await used(database))], [[id, false]]);
  });

  await t.test(
    "an unmatched event for another account or provider doesn't count",
    async (t) => {
      const database = await fresh(t);
      const id = await account(database.pool);
      const payment = {
        kind: 'payment',
        eventType: 'collection.succeeded',
        operationReference: null,
        status: 'pending',
      };
      // Same prefix without the colon: a different account.
      await unmatchedEvent(database.db, {
        ...payment,
        accountReference: 'acct_adam',
        providerReference: 'acct_adam:chk_9',
      });
      // This account's reference, at another provider.
      await unmatchedEvent(
        database.db,
        {
          ...payment,
          accountReference: 'acct_ada',
          providerReference: 'acct_ada:chk_9',
        },
        'mock_alt',
      );
      assert.deepEqual([...(await used(database))], [[id, false]]);
    },
  );

  await t.test(
    'an unmatched account event moves no money and does not count',
    async (t) => {
      const database = await fresh(t);
      const id = await account(database.pool);
      await unmatchedEvent(database.db, {
        kind: 'account',
        eventType: 'account.updated',
        accountReference: 'acct_ada',
      });
      assert.deepEqual([...(await used(database))], [[id, false]]);
    },
  );

  await t.test(
    "a collect transfer that never left doesn't count",
    async (t) => {
      const database = await fresh(t);
      const id = await account(database.pool);
      await collectTransfer(database.pool, { status: 'ready' });
      assert.deepEqual([...(await used(database))], [[id, false]]);
    },
  );

  await t.test("another account's charge doesn't count", async (t) => {
    const database = await fresh(t);
    const id = await account(database.pool);
    // Same prefix without the colon: a different account.
    await attempt(database, 'acct_adam:chk_1', 'VERIFIED_SUCCEEDED');
    assert.deepEqual([...(await used(database))], [[id, false]]);
  });

  await t.test('wildcards in a reference are literal', async (t) => {
    const database = await fresh(t);
    const id = await account(database.pool, { reference: 'acct_a%' });
    // A LIKE 'acct_a%:%' would match this charge on another account.
    await attempt(database, 'acct_ada:chk_1', 'VERIFIED_SUCCEEDED');
    assert.deepEqual([...(await used(database))], [[id, false]]);
  });

  await t.test(
    'a FAILED account with no reference has received nothing',
    async (t) => {
      const database = await fresh(t);
      const id = await account(database.pool, {
        reference: null,
        status: 'FAILED',
      });
      // Money elsewhere on the page that no reference could name.
      await payout(database.pool, { reference: null });
      assert.deepEqual([...(await used(database))], [[id, false]]);
    },
  );

  await t.test('with two providers, each is judged alone', async (t) => {
    const database = await fresh(t);
    const bachs = await account(database.pool);
    const alt = await account(database.pool, {
      provider: 'mock_alt',
      reference: 'alt_ada',
    });
    await payout(database.pool);
    const map = await used(database);
    assert.equal(map.size, 2);
    assert.equal(map.get(bachs), true);
    assert.equal(map.get(alt), false);
    assert.equal(paymentSetupSummary(map), 'keep');
  });

  await t.test("a business's account is not the person's", async (t) => {
    const database = await fresh(t);
    // Ada owns the business (seedBusiness's default owner).
    const { businessId } = await seedBusiness(database);
    const business = await account(database.pool, {
      businessId,
      reference: 'acct_biz',
    });
    await payout(database.pool, { reference: 'acct_biz', businessId });
    const map = await used(database);
    assert.equal(map.has(business), false);
    assert.equal(map.size, 0);
  });
});
