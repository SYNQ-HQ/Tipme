import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  BANK_CHANGE_WINDOW_MS,
  createPaymentIntent,
  createQuote,
  deleteAccount,
  mailSealing,
  refuseWhileResetBlocked,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Account reset (plan 2026-11-27, Task 4): what stops a reset (spec §5.3). Deletion's money guard
// first, then each row of the table with its own code; anything final, or another page's, doesn't.

const ADA_EMAIL = 'ada@example.com';
const SEALING = mailSealing(Buffer.alloc(32, 7));
const NOW = new Date();
const minutesAgo = (minutes) => new Date(NOW.getTime() - minutes * 60_000);

/** Rows written as they are, with triggers and their checks bypassed (as other tests place states). */
async function raw(pool, write) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL session_replication_role = replica');
    await write((text, params) => client.query(text, params));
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

/**
 * The guard's answer for Ada, run as the start and the confirm run it: inside the transaction that
 * already holds her profile row (§5.6). Null when nothing stops the reset.
 */
async function refusal(database, { email = ADA_EMAIL, now = NOW } = {}) {
  try {
    await database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM profiles WHERE id = ${ADA} FOR UPDATE`,
      );
      await refuseWhileResetBlocked(tx, { profileId: ADA, email, now });
    });
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
}

/** What closing Ada's account answers: null when it closed (only the refusals are looked at here). */
async function closing(database) {
  const {
    rows: [ada],
  } = await database.pool.query('SELECT user_id FROM profiles WHERE id = $1', [
    ADA,
  ]);
  try {
    await deleteAccount(database.db, {
      userId: ada.user_id,
      sealing: SEALING,
      now: NOW,
    });
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
}

/** A tip on `handle`'s page whose first attempt is in `status`; returns the intent. */
async function attempt(database, status, handle = 'ada') {
  const quote = await createQuote(database.db, {
    handle,
    tipMinor: 200000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  if (status !== 'CREATED')
    await raw(database.pool, (q) =>
      q('UPDATE payment_attempts SET status = $2 WHERE id = $1', [
        intent.attemptId,
        status,
      ]),
    );
  return intent;
}

const payout = (pool, status, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, $2, 'bachs', gen_random_uuid()::text, 'fp')`,
      [profileId, status],
    ),
  );

const shareTransfer = (pool, status, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO share_transfers (id, tip_id, kind, business_id, profile_id, currency,
              amount_minor, status, provider, reversal_transaction_id)
       VALUES (gen_random_uuid(), gen_random_uuid(), 'recover', gen_random_uuid(), $1, 'NGN', 1000,
               $2, 'bachs', gen_random_uuid())`,
      [profileId, status],
    ),
  );

const proPurchase = (pool, status, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency, status,
              idempotency_key, fingerprint)
       VALUES (gen_random_uuid(), $1, 'card', gen_random_uuid(), 500000, 'NGN', $2,
               gen_random_uuid()::text, 'fp')`,
      [profileId, status],
    ),
  );

const collectTransfer = (pool, status, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider,
              environment, amount_minor, currency, status, idempotency_key, review_reason, paid_at)
       VALUES (gen_random_uuid(), 'share', $3::uuid, $1, 'acct_x', 'bachs', 'sandbox', 1000, 'NGN',
               $2::text, 'tipme-collect-' || $3::text,
               CASE WHEN $2::text = 'review' THEN 'provider' END,
               CASE WHEN $2::text = 'paid' THEN now() END)`,
      [profileId, status, randomUUID()],
    ),
  );

/** A refund of a paid tip on `handle`'s page, in `status`; it holds nothing of the balance. */
async function tipRefund(database, status, handle = 'ada') {
  const { tipId } = await attempt(database, 'VERIFIED_SUCCEEDED', handle);
  await raw(database.pool, (q) =>
    q(
      `INSERT INTO tip_refunds (id, tip_id, status, amount_minor, currency, provider,
              provider_reference, requested_by, reason)
       VALUES (gen_random_uuid(), $1, $2, 1000, 'NGN', 'bachs', 'acct_x:chk', gen_random_uuid(),
               'test')`,
      [tipId, status],
    ),
  );
}

const withdrawalHold = (
  pool,
  { releasedAt = null, profileId = ADA, reason = 'reversal' } = {},
) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO withdrawal_holds (id, profile_id, reason, issue_id, released_at)
       VALUES (gen_random_uuid(), $1, $3, gen_random_uuid(), $2)`,
      [profileId, releasedAt, reason],
    ),
  );

const paymentAccount = (pool, status, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO payment_accounts (id, profile_id, provider, environment, status,
              charges_enabled)
       VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', $2::payment_account_status, $2::text = 'ACTIVE')`,
      [profileId, status],
    ),
  );

/** A spent (or, with `consumedAt` null, unspent) bank-change code sent to `email`. */
const bankCode = (
  pool,
  { consumedAt, email = ADA_EMAIL, purpose = 'payout_destination' },
) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO email_codes (id, email, code_hmac, purpose, expires_at, consumed_at, created_at)
       VALUES (gen_random_uuid(), $1, 'hmac', $2,
               COALESCE($3::timestamptz, now()) + interval '10 minutes', $3, $4)`,
      [email, purpose, consumedAt, minutesAgo(60)],
    ),
  );

const destination = (pool, createdAt, profileId = ADA) =>
  raw(pool, (q) =>
    q(
      `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
              bank_name, account_last4, status, created_at)
       VALUES (gen_random_uuid(), $1, 'bachs', gen_random_uuid()::text, '058', 'Test Bank', '1234',
               'usable', $2)`,
      [profileId, createdAt],
    ),
  );

/** One balanced posting on Ada's `code` account against a clearing account. */
async function post(q, code, side, amountMinor) {
  const account = async (profileId, accountCode) =>
    (
      await q(
        `INSERT INTO ledger_accounts (id, code, kind, currency, profile_id)
         VALUES (gen_random_uuid(), $1, 'liability', 'NGN', $2)
         ON CONFLICT (code, currency, profile_id, business_id, organisation_id, oauth_app_id) DO UPDATE SET code = EXCLUDED.code
         RETURNING id`,
        [accountCode, profileId],
      )
    ).rows[0].id;
  const mine = await account(ADA, code);
  const clearing = await account(null, 'provider_clearing');
  const [{ id: transactionId }] = (
    await q(
      `INSERT INTO ledger_transactions (id, operation_type, operation_key, currency)
       VALUES (gen_random_uuid(), 'payment', $1, 'NGN') RETURNING id`,
      [`test:${randomUUID()}`],
    )
  ).rows;
  const other = side === 'debit' ? 'credit' : 'debit';
  await q(
    `INSERT INTO ledger_entries (id, transaction_id, account_id, profile_id, side, amount_minor, currency)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $6, 'NGN'),
            (gen_random_uuid(), $1, $5, NULL, $7, $6, 'NGN')`,
    [transactionId, mine, ADA, side, clearing, amountMinor, other],
  );
}

// Money still moving through the page, each with the code a reset and a closing answer.
const MOVING = [
  ...['CREATED', 'STARTING', 'INITIATED', 'UNKNOWN'].map((status) => ({
    name: `a payment attempt ${status}`,
    seed: (database) => attempt(database, status),
    code: 'PAYMENT_IN_PROGRESS',
  })),
  ...['REQUESTED', 'PROCESSING'].map((status) => ({
    name: `a payout ${status}`,
    seed: ({ pool }) => payout(pool, status),
    code: 'PAYOUT_IN_PROGRESS',
  })),
  ...['waiting', 'out_sent', 'out_paid', 'in_sent', 'review'].map((status) => ({
    name: `a share transfer ${status}`,
    seed: ({ pool }) => shareTransfer(pool, status),
    code: 'SHARE_IN_PROGRESS',
  })),
  ...['PENDING', 'COLLECTING', 'UNKNOWN', 'REVIEW'].map((status) => ({
    name: `a Pro purchase ${status}`,
    seed: ({ pool }) => proPurchase(pool, status),
    code: 'PRO_PAYMENT_IN_PROGRESS',
  })),
  ...['sent', 'unknown', 'review'].map((status) => ({
    name: `a collect transfer ${status}`,
    seed: ({ pool }) => collectTransfer(pool, status),
    code: 'HAS_BALANCE',
  })),
  ...['REQUESTED', 'PROCESSING', 'UNKNOWN'].map((status) => ({
    name: `a tip refund ${status}`,
    seed: (database) => tipRefund(database, status),
    code: 'HAS_BALANCE',
  })),
];

test('BANK_CHANGE_WINDOW_MS is 30 minutes (R10)', () => {
  assert.equal(BANK_CHANGE_WINDOW_MS, 30 * 60 * 1000);
});

test('refuseWhileResetBlocked: each row of §5.3 refuses with its code', async (t) => {
  const blocking = [
    ...MOVING,
    {
      name: 'an active withdrawal hold',
      seed: ({ pool }) => withdrawalHold(pool),
      code: 'WITHDRAWAL_HOLD',
    },
    ...['CREATING', 'UNKNOWN'].map((status) => ({
      name: `a current payment account ${status}`,
      seed: ({ pool }) => paymentAccount(pool, status),
      code: 'PAYMENT_SETUP_IN_PROGRESS',
    })),
    {
      name: 'a bank-change code spent 29 min ago, no bank saved since',
      seed: ({ pool }) => bankCode(pool, { consumedAt: minutesAgo(29) }),
      code: 'BANK_CHANGE_IN_PROGRESS',
    },
    {
      name: 'a bank-change code spent 29 min ago, a bank saved only before it',
      seed: async ({ pool }) => {
        await destination(pool, minutesAgo(40));
        await bankCode(pool, { consumedAt: minutesAgo(29) });
      },
      code: 'BANK_CHANGE_IN_PROGRESS',
    },
  ];
  for (const each of blocking)
    await t.test(`${each.name}: ${each.code}`, async (t) => {
      const database = await fresh(t);
      assert.equal(await refusal(database), null, 'nothing blocks before');
      await each.seed(database);
      assert.equal(await refusal(database), each.code);
    });

  // A PENDING attempt is also money being confirmed, so deletion's money guard, which runs first,
  // answers it (HAS_BALANCE). The attempt's own row is pinned on a tip whose money isn't counted.
  await t.test(
    'a payment attempt PENDING: HAS_BALANCE first (it is confirming money)',
    async (t) => {
      const database = await fresh(t);
      await attempt(database, 'PENDING');
      assert.equal(await refusal(database), 'HAS_BALANCE');
    },
  );
  await t.test(
    'a payment attempt PENDING, its money not counted: PAYMENT_IN_PROGRESS',
    async (t) => {
      const database = await fresh(t);
      const { tipId } = await attempt(database, 'PENDING');
      await raw(database.pool, (q) =>
        q("UPDATE tips SET status = 'CANCELLED' WHERE id = $1", [tipId]),
      );
      assert.equal(await refusal(database), 'PAYMENT_IN_PROGRESS');
    },
  );
});

test('refuseWhileResetBlocked: what does not block', async (t) => {
  const passing = [
    ...['VERIFIED_SUCCEEDED', 'VERIFIED_FAILED', 'EXPIRED'].map((status) => ({
      name: `a payment attempt ${status}`,
      seed: (database) => attempt(database, status),
    })),
    ...['PAID', 'FAILED', 'REVERSED'].map((status) => ({
      name: `a payout ${status}`,
      seed: ({ pool }) => payout(pool, status),
    })),
    ...['gap', 'done', 'cancelled'].map((status) => ({
      name: `a share transfer ${status}`,
      seed: ({ pool }) => shareTransfer(pool, status),
    })),
    ...['PAID', 'FAILED', 'EXPIRED'].map((status) => ({
      name: `a Pro purchase ${status}`,
      seed: ({ pool }) => proPurchase(pool, status),
    })),
    ...['waiting', 'ready', 'paid', 'cancelled'].map((status) => ({
      name: `a collect transfer ${status}`,
      seed: ({ pool }) => collectTransfer(pool, status),
    })),
    ...['PAID', 'FAILED'].map((status) => ({
      name: `a tip refund ${status}`,
      seed: (database) => tipRefund(database, status),
    })),
    {
      name: 'a released withdrawal hold',
      seed: ({ pool }) => withdrawalHold(pool, { releasedAt: minutesAgo(5) }),
    },
    {
      // The reset replaces that bank and closes its review, so the review's own hold is no reason to stop.
      name: 'an unreleased bank_name withdrawal hold',
      seed: ({ pool }) => withdrawalHold(pool, { reason: 'bank_name' }),
    },
    ...['ONBOARDING', 'ACTIVE', 'RESTRICTED', 'FAILED'].map((status) => ({
      name: `a current payment account ${status}`,
      seed: ({ pool }) => paymentAccount(pool, status),
    })),
    {
      name: 'a bank-change code spent 31 min ago',
      seed: ({ pool }) => bankCode(pool, { consumedAt: minutesAgo(31) }),
    },
    {
      name: 'a bank-change code spent 5 min ago, then a new bank saved',
      seed: async ({ pool }) => {
        await bankCode(pool, { consumedAt: minutesAgo(5) });
        await destination(pool, minutesAgo(4));
      },
    },
    {
      name: 'a bank-change code sent but never spent',
      seed: ({ pool }) => bankCode(pool, { consumedAt: null }),
    },
    {
      name: 'a code of another purpose spent 5 min ago',
      seed: ({ pool }) =>
        bankCode(pool, { consumedAt: minutesAgo(5), purpose: 'sign_in' }),
    },
    {
      name: 'a bank-change code spent 5 min ago by another address',
      seed: ({ pool }) =>
        bankCode(pool, {
          consumedAt: minutesAgo(5),
          email: 'someone@example.com',
        }),
    },
    {
      name: 'a negative balance (a debt)',
      seed: ({ pool }) =>
        raw(pool, (q) => post(q, 'recipient_payable', 'debit', 1000)),
    },
  ];
  for (const each of passing)
    await t.test(`${each.name}: resolves`, async (t) => {
      const database = await fresh(t);
      await each.seed(database);
      assert.equal(await refusal(database), null);
    });

  await t.test(
    'a bank_name hold beside another hold reason: WITHDRAWAL_HOLD',
    async (t) => {
      const database = await fresh(t);
      await withdrawalHold(database.pool, { reason: 'bank_name' });
      await withdrawalHold(database.pool, { reason: 'reversal' });
      assert.equal(await refusal(database), 'WITHDRAWAL_HOLD');
    },
  );

  await t.test('every blocking state on another page: resolves', async (t) => {
    const database = await fresh(t);
    const { pool } = database;
    await attempt(database, 'INITIATED', 'tobi');
    await payout(pool, 'REQUESTED', TOBI);
    await shareTransfer(pool, 'review', TOBI);
    await proPurchase(pool, 'PENDING', TOBI);
    await collectTransfer(pool, 'sent', TOBI);
    await tipRefund(database, 'REQUESTED', 'tobi');
    await withdrawalHold(pool, { profileId: TOBI });
    await paymentAccount(pool, 'CREATING', TOBI);
    // Tobi saved a bank before the code; Ada has none: a code to Tobi's address blocks Tobi only.
    await bankCode(pool, {
      consumedAt: minutesAgo(5),
      email: 'tobi@example.com',
    });
    assert.equal(await refusal(database), null);
    try {
      await database.db.transaction((tx) =>
        refuseWhileResetBlocked(tx, {
          profileId: TOBI,
          email: 'tobi@example.com',
          now: NOW,
        }),
      );
      assert.fail('Tobi is blocked');
    } catch (error) {
      assert.equal(error.code, 'PAYMENT_IN_PROGRESS', 'the seeds are real');
    }
  });
});

test('refuseWhileResetBlocked: the first code that applies', async (t) => {
  await t.test('money with Ada beats anything moving', async (t) => {
    const database = await fresh(t);
    // More than the payout reserves, so money is still available with it in flight.
    await raw(database.pool, (q) =>
      post(q, 'recipient_payable', 'credit', 1_000_000),
    );
    await payout(database.pool, 'REQUESTED');
    await withdrawalHold(database.pool);
    assert.equal(await refusal(database), 'HAS_BALANCE');
  });

  await t.test('in the table order', async (t) => {
    const database = await fresh(t);
    const { pool } = database;
    // Seeded last-row first; each step removes the earliest and the next code shows.
    await bankCode(pool, { consumedAt: minutesAgo(5) });
    await paymentAccount(pool, 'UNKNOWN');
    await withdrawalHold(pool);
    await proPurchase(pool, 'PENDING');
    await shareTransfer(pool, 'waiting');
    await payout(pool, 'PROCESSING');
    await attempt(database, 'INITIATED');
    const order = [
      ['PAYMENT_IN_PROGRESS', 'DELETE FROM payment_attempts'],
      ['PAYOUT_IN_PROGRESS', 'DELETE FROM payouts'],
      ['SHARE_IN_PROGRESS', 'DELETE FROM share_transfers'],
      ['PRO_PAYMENT_IN_PROGRESS', 'DELETE FROM pro_purchases'],
      ['WITHDRAWAL_HOLD', 'DELETE FROM withdrawal_holds'],
      ['PAYMENT_SETUP_IN_PROGRESS', 'DELETE FROM payment_accounts'],
      ['BANK_CHANGE_IN_PROGRESS', 'DELETE FROM email_codes'],
    ];
    for (const [code, clear] of order) {
      assert.equal(await refusal(database), code);
      await raw(pool, (q) => q(clear));
    }
    assert.equal(await refusal(database), null);
  });

  await t.test(
    'a collect transfer in flight comes before a withdrawal hold',
    async (t) => {
      const database = await fresh(t);
      await withdrawalHold(database.pool);
      await collectTransfer(database.pool, 'unknown');
      assert.equal(await refusal(database), 'HAS_BALANCE');
    },
  );
});

test('refuseWhileResetBlocked: the bank-change window is measured from `now`', async (t) => {
  const database = await fresh(t);
  await bankCode(database.pool, { consumedAt: minutesAgo(29) });
  assert.equal(await refusal(database), 'BANK_CHANGE_IN_PROGRESS');
  // The same code, judged two minutes later, is past the window.
  assert.equal(
    await refusal(database, { now: new Date(NOW.getTime() + 2 * 60_000) }),
    null,
  );
});

test('closing an account waits for the same money still moving', async (t) => {
  for (const each of MOVING)
    await t.test(`${each.name}: ${each.code}`, async (t) => {
      const database = await fresh(t);
      await each.seed(database);
      assert.equal(await closing(database), each.code);
      const { rows } = await database.pool.query(
        'SELECT page_state FROM profiles WHERE id = $1',
        [ADA],
      );
      assert.notEqual(rows[0].page_state, 'deleted');
    });
  await t.test('money moving on another page: closes', async (t) => {
    const database = await fresh(t);
    await attempt(database, 'INITIATED', 'tobi');
    await payout(database.pool, 'REQUESTED', TOBI);
    await proPurchase(database.pool, 'PENDING', TOBI);
    assert.equal(await closing(database), null);
  });
  await t.test('everything finished: closes', async (t) => {
    const database = await fresh(t);
    await attempt(database, 'EXPIRED');
    await payout(database.pool, 'FAILED');
    await proPurchase(database.pool, 'EXPIRED');
    assert.equal(await closing(database), null);
  });
});
