import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  DEMO_PROFILES,
  bookGiftPayment,
  freezeWithdrawals,
  markPayoutFailedAbsent,
  payoutCaseFacts,
  resumeHeldPayout,
  organisationBalanceIn,
  organisationWithdrawalQuote,
  organisationWithdrawalRoom,
  reconcilePayouts,
  recordPayoutOutcome,
  requestOrganisationWithdrawal,
  setWithdrawalsPaused,
  startPayout,
} from '../../dist/index.js';
import { createBachsProvider } from '../../../payments/dist/index.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase, waiveFee } from './helpers.mjs';

// Giving phase 2, slice 3b Task 11 (spec §6, §7, §8): an organisation's withdrawal quote and
// request. The organisation is the payout's owner; its parts are its partner accounts in
// withdrawal order (receive-only first); it pays one ₦50 fee per withdrawal; its own limits apply.
// The pretend provider unless stated. Nothing here reaches the payment partner.

const NAIRA = 100n;
const OWED = 600_000n * NAIRA;
const FEE = 5_000n;

// The partner's host must never be reached: any request to it fails the test (global constraint).
let realFetch;
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (/(^|\.)bachs\.io$/.test(url.hostname))
      return Promise.reject(
        new Error(`the partner must not be called: ${url.href}`),
      );
    return realFetch(input, init);
  };
});
after(() => {
  globalThis.fetch = realFetch;
});

/**
 * The pretend provider's payout side: one balance for the organisation, ₦50 a payout, and starts
 * counted. Nothing here reaches a partner.
 */
function pretend({ balance = OWED } = {}) {
  const calls = { creates: 0 };
  return {
    calls,
    name: 'mock',
    capabilities: { connectedAccounts: false },
    payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
    payoutBalance: async () => ({ availableMinor: balance }),
    quotePayoutFee: async () => ({ feeMinor: FEE, exact: false }),
    initiatePayout: async () => {
      calls.creates += 1;
      return {
        providerReference: `mock_out_${randomUUID()}`,
        status: 'pending',
      };
    },
    findPayoutByReference: async () => null,
    fetchPayoutStatus: async () => ({ status: 'not_found' }),
  };
}

const codeOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
};

/**
 * A verified organisation owed `owed`, its held money already transferred (a direct gift's
 * booking: owed and nothing held), with a checked bank on the pretend provider. `collectGift`
 * adds a successful You collect gift, which makes its first withdrawal capped (call S10).
 */
async function setUp(
  t,
  {
    owed = OWED,
    collectGift = true,
    bank = {},
    organisation = {},
    database: shared,
  } = {},
) {
  const database = shared ?? (await useDatabase(t));
  if (!shared) await database.fresh();
  const org = await seedOrganisation(database.pool, {
    route: 'collect',
    ...organisation,
  });
  const { organisationId } = org;
  if (bank !== null)
    await seedOrganisationBank(database.pool, organisationId, bank);
  const { giftId } = await seedGift(database.pool, {
    organisationId,
    categoryId: org.categories.tithe,
    amountMinor: owed,
  });
  await database.pool.query(
    `UPDATE giving_gifts SET route = 'direct', fee_bps = 0, fee_minor = 0, organisation_minor = $2
      WHERE id = $1`,
    [giftId, String(owed)],
  );
  await database.db.transaction((tx) =>
    bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId,
        route: 'direct',
        amountMinor: owed,
        currency: 'NGN',
        feeMinor: 0n,
        organisationMinor: owed,
      },
      0n,
    ),
  );
  if (collectGift) {
    const collect = await seedGift(database.pool, {
      organisationId,
      categoryId: org.categories.offering,
      amountMinor: 10_000n * NAIRA,
    });
    await database.pool.query(
      `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = 30000,
              organisation_minor = 970000 WHERE id = $1`,
      [collect.giftId],
    );
  }
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  return { database, db: database.db, q, org, organisationId };
}

const withdraw = (db, input) =>
  requestOrganisationWithdrawal(db, {
    providers: { active: pretend(), withdrawOnly: [] },
    idempotencyKey: randomUUID(),
    ...input,
  });

test('the owner withdraws to the checked bank', async (t) => {
  const { db, q, org, organisationId } = await setUp(t);
  const quote = await organisationWithdrawalQuote(db, {
    organisationId,
    providers: { active: pretend(), withdrawOnly: [] },
  });
  assert.equal(quote.state, 'ready');
  assert.equal(quote.ledgerMinor, OWED);
  // Its first withdrawal is capped at ₦500,000 (it has had a You collect gift).
  assert.equal(quote.withdrawableMinor, 500_000n * NAIRA);
  assert.equal(quote.feeMinor, FEE);
  assert.equal(quote.feePaidBy, 'user');
  assert.equal(quote.ordinalToday, 1);
  assert.deepEqual(quote.destination, {
    bankName: 'Guaranty Trust Bank',
    last4: '6789',
  });

  const result = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  assert.equal(result.replayed, false);
  assert.equal(result.groupId, null);
  assert.equal(result.parts.length, 1);
  const rows = await q(
    `SELECT id, organisation_id, profile_id, business_id, fee_payer, user_fee_minor::text AS fee,
            amount_minor::text AS amount, status, destination_id, account_reference
       FROM payouts`,
  );
  assert.equal(rows.length, 1);
  const [payout] = rows;
  assert.equal(payout.organisation_id, organisationId);
  assert.equal(payout.profile_id, null);
  assert.equal(payout.business_id, null);
  assert.equal(payout.status, 'REQUESTED');
  assert.equal(payout.fee_payer, 'user');
  assert.equal(payout.fee, String(FEE));
  assert.equal(payout.amount, String(100_000n * NAIRA - FEE));
  const [destination] = await q(
    `SELECT id FROM payout_destinations WHERE organisation_id = $1 AND replaced_at IS NULL`,
    [organisationId],
  );
  assert.equal(payout.destination_id, destination.id);
  const jobs = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'payouts.start'`,
  );
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].payload, { payoutId: payout.id, organisationId });
  // Task 13 finds who asked from the organisation's own audit trail.
  assert.deepEqual(
    await q(
      `SELECT actor_user_id, subject_id FROM giving_audit_events
        WHERE organisation_id = $1 AND action = 'giving.withdrawal_requested'`,
      [organisationId],
    ),
    [{ actor_user_id: org.ownerId, subject_id: payout.id }],
  );
  const balance = await organisationBalanceIn(db, organisationId);
  assert.equal(balance.availableMinor, OWED - 100_000n * NAIRA);
});

test('the withdrawal PIN switch asks nothing of an organisation (ADR-0017)', async (t) => {
  const { db, q, org, organisationId } = await setUp(t);
  await q(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('withdrawal_pin', true, 'staff', now(), 'Test')`,
  );
  const made = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  assert.equal(made.replayed, false);
});

test('an HQ admin withdraws only when the owner allowed it', async (t) => {
  const { db, database, organisationId } = await setUp(t, {
    organisation: {
      plan: 'pro',
      branchesOn: true,
      branches: [{ slug: 'ikeja', name: 'Ikeja' }],
    },
  });
  const [{ id: branchId }] = (
    await database.pool.query(
      `SELECT id FROM giving_branches WHERE organisation_id = $1`,
      [organisationId],
    )
  ).rows;
  const hq = await seedAdmin(database.pool, organisationId, 'hq_admin');
  const ask = (userId) =>
    codeOf(
      withdraw(db, { organisationId, userId, amountMinor: 10_000n * NAIRA }),
    );
  assert.equal(await ask(hq), 'GIVING_WITHDRAW_NOT_ALLOWED');
  for (const role of ['finance', 'viewer'])
    assert.equal(
      await ask(await seedAdmin(database.pool, organisationId, role)),
      'GIVING_WITHDRAW_NOT_ALLOWED',
    );
  assert.equal(
    await ask(
      await seedAdmin(database.pool, organisationId, 'branch_admin', branchId),
    ),
    'GIVING_WITHDRAW_NOT_ALLOWED',
  );
  // Somebody with no seat at all.
  assert.equal(
    await ask(await seedUser(database.pool)),
    'GIVING_WITHDRAW_NOT_ALLOWED',
  );
  await database.pool.query(
    `UPDATE giving_admins SET may_withdraw = true WHERE user_id = $1`,
    [hq],
  );
  assert.equal(await ask(hq), null);
  // An allowed HQ admin suspended by a Pro lapse can't.
  await database.pool.query(
    `UPDATE giving_admins SET lapse_suspended_at = now() WHERE user_id = $1`,
    [hq],
  );
  assert.equal(await ask(hq), 'GIVING_WITHDRAW_NOT_ALLOWED');
  assert.equal(await database.count('payouts'), 1);
});

test('the first withdrawal is capped at ₦500,000 and the day at ₦2,000,000', async (t) => {
  const { db, org, organisationId } = await setUp(t);
  const first = 500_000n * NAIRA;
  const room = await organisationWithdrawalRoom(db, organisationId, new Date());
  assert.deepEqual(room, {
    firstCapMinor: first,
    dailyLimitMinor: 2_000_000n * NAIRA,
    dailyLeftMinor: 2_000_000n * NAIRA,
  });
  assert.equal(
    await codeOf(
      withdraw(db, {
        organisationId,
        userId: org.ownerId,
        amountMinor: first + 1n * NAIRA,
      }),
    ),
    'WITHDRAWAL_FIRST_CAP',
  );
  await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: first,
  });
  // The first one asked for (amount sent plus its ₦50) counts against the day; no first cap now.
  assert.deepEqual(
    await organisationWithdrawalRoom(db, organisationId, new Date()),
    {
      firstCapMinor: null,
      dailyLimitMinor: 2_000_000n * NAIRA,
      dailyLeftMinor: 2_000_000n * NAIRA - first,
    },
  );
});

test('the day limit counts the day’s withdrawals and refuses beyond it', async (t) => {
  const { db, database, org, organisationId } = await setUp(t, {
    owed: 3_000_000n * NAIRA,
    collectGift: false,
  });
  const providers = {
    active: pretend({ balance: 3_000_000n * NAIRA }),
    withdrawOnly: [],
  };
  await requestOrganisationWithdrawal(db, {
    providers,
    organisationId,
    userId: org.ownerId,
    idempotencyKey: randomUUID(),
    amountMinor: 1_500_000n * NAIRA,
  });
  assert.equal(
    await codeOf(
      requestOrganisationWithdrawal(db, {
        providers,
        organisationId,
        userId: org.ownerId,
        idempotencyKey: randomUUID(),
        amountMinor: 500_001n * NAIRA,
      }),
    ),
    'WITHDRAWAL_DAILY_LIMIT',
  );
  const quote = await organisationWithdrawalQuote(db, {
    organisationId,
    providers,
  });
  assert.equal(quote.withdrawableMinor, 500_000n * NAIRA);
  // A failed withdrawal gives its room back.
  await database.pool.query(`UPDATE payouts SET status = 'FAILED'`);
  assert.equal(
    (await organisationWithdrawalRoom(db, organisationId, new Date()))
      .dailyLeftMinor,
    2_000_000n * NAIRA,
  );
});

test('a direct-only organisation has no first cap', async (t) => {
  const { db, q, org, organisationId } = await setUp(t, {
    collectGift: false,
    organisation: { route: 'direct' },
  });
  assert.equal(
    (await organisationWithdrawalRoom(db, organisationId, new Date()))
      .firstCapMinor,
    null,
  );
  const result = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: OWED,
  });
  assert.equal(result.parts.length, 1);
  assert.deepEqual(
    await q(`SELECT amount_minor::text AS amount FROM payouts`),
    [{ amount: String(OWED - FEE) }],
  );
});

test('a replay returns the same payout, and the key cannot cross to another amount', async (t) => {
  const { db, database, org, organisationId } = await setUp(t);
  const input = {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
    idempotencyKey: randomUUID(),
  };
  const first = await withdraw(db, input);
  const again = await withdraw(db, input);
  assert.equal(again.replayed, true);
  assert.equal(again.payoutId, first.payoutId);
  assert.equal(
    await codeOf(withdraw(db, { ...input, amountMinor: 200_000n * NAIRA })),
    'IDEMPOTENCY_CONFLICT',
  );
  assert.equal(await database.count('payouts'), 1);
});

test('two withdrawals at once never overdraw or pass the daily limit', async (t) => {
  const { db, database, org, organisationId } = await setUp(t);
  const hq = await seedAdmin(database.pool, organisationId, 'hq_admin');
  await database.pool.query(
    `UPDATE giving_admins SET may_withdraw = true WHERE user_id = $1`,
    [hq],
  );
  const ask = (userId) =>
    codeOf(
      withdraw(db, { organisationId, userId, amountMinor: 400_000n * NAIRA }),
    );
  const outcomes = await Promise.all([ask(org.ownerId), ask(hq)]);
  assert.deepEqual(outcomes.sort(), ['INSUFFICIENT_BALANCE', null].sort());
  const rows = await database.pool.query(
    `SELECT amount_minor + user_fee_minor AS total, user_fee_minor FROM payouts`,
  );
  assert.equal(rows.rows.length, 1);
  assert.equal(BigInt(rows.rows[0].user_fee_minor), FEE);
  const balance = await organisationBalanceIn(db, organisationId);
  assert.equal(balance.availableMinor, OWED - 400_000n * NAIRA);
  assert.ok(balance.availableMinor >= 0n);
});

test('a withdrawal across both accounts is two payouts and one fee, and a failed part comes back', async (t) => {
  const { db, q, org, organisationId, database } = await setUp(t, {
    collectGift: false,
    bank: null,
    organisation: { merchantAccount: false },
  });
  const receiveOnly = await seedOrganisationAccount(
    database.pool,
    organisationId,
    { provider: 'bachs', receiveOnly: true, reference: 'acct_receive1' },
  );
  const merchant = await seedOrganisationAccount(
    database.pool,
    organisationId,
    { provider: 'bachs', reference: 'acct_merchant1' },
  );
  for (const paymentAccountId of [receiveOnly, merchant])
    await seedOrganisationBank(database.pool, organisationId, {
      provider: 'bachs',
      paymentAccountId,
    });
  // The Bachs adapter on a stubbed fetch: account reads and balances answered here, anything else
  // fails the test, and nothing reaches the partner.
  const balances = {
    acct_receive1: '300000.00',
    acct_merchant1: '300000.00',
  };
  const unstubbed = [];
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const bachs = createBachsProvider({
    apiKey: 'sk_sandbox_made_up_for_this_test',
    environment: 'sandbox',
    fetchImpl: async (url, init) => {
      const path = url.pathname;
      const account = new Headers(init.headers).get('x-account-id');
      if (init.method === 'GET' && path.startsWith('/v1/accounts/'))
        return json({
          id: decodeURIComponent(path.split('/').pop()),
          capabilities: {
            payouts: { status: 'active' },
            transfers: { status: 'active' },
          },
          requirements: { currently_due: [] },
        });
      if (
        init.method === 'GET' &&
        path === '/v1/balances' &&
        account in balances
      )
        return json({
          account_id: account,
          balances: [
            {
              currency: 'NGN',
              available_balance: balances[account],
              pending_balance: '0.00',
            },
          ],
        });
      unstubbed.push(`${init.method} ${url.href}`);
      throw new Error(`the partner must not be called: ${url.href}`);
    },
  });
  const providers = { active: bachs, withdrawOnly: [] };

  const quote = await organisationWithdrawalQuote(db, {
    organisationId,
    providers,
  });
  assert.equal(quote.state, 'ready');
  assert.deepEqual(quote.capsMinor, [300_000n * NAIRA, 300_000n * NAIRA]);
  assert.equal(quote.withdrawableMinor, OWED);

  const result = await requestOrganisationWithdrawal(db, {
    providers,
    organisationId,
    userId: org.ownerId,
    idempotencyKey: randomUUID(),
    amountMinor: 450_000n * NAIRA,
  });
  assert.deepEqual(unstubbed, []);
  assert.ok(result.groupId);
  assert.equal(result.parts.length, 2);
  const parts = await q(
    `SELECT p.id, p.group_part, p.account_reference, p.fee_payer, p.user_fee_minor::text AS fee,
            p.amount_minor::text AS amount, p.organisation_id, d.payment_account_id
       FROM payouts p JOIN payout_destinations d ON d.id = p.destination_id
      ORDER BY p.group_part`,
  );
  assert.deepEqual(
    parts.map((part) => [
      part.group_part,
      part.account_reference,
      part.payment_account_id,
      part.fee_payer,
      part.fee,
      part.amount,
      part.organisation_id,
    ]),
    [
      // Part 1 on the receive-only account, the larger part: it carries the organisation's ₦50.
      [
        1,
        'acct_receive1',
        receiveOnly,
        'user',
        String(FEE),
        String(300_000n * NAIRA - FEE),
        organisationId,
      ],
      // TipMe pays the second payout's ₦50 (§6).
      [
        2,
        'acct_merchant1',
        merchant,
        'tipme',
        '0',
        String(150_000n * NAIRA),
        organisationId,
      ],
    ],
  );
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED - 450_000n * NAIRA,
  );

  const outcome = await recordPayoutOutcome(db, {
    payoutId: parts[1].id,
    provider: 'bachs-sandbox',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: null,
    outcome: 'failed',
    signatureVerified: true,
    payload: {},
  });
  assert.equal(outcome.outcome, 'applied');
  // The failed part's money is back; only part 1 has left the balance.
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED - 300_000n * NAIRA,
  );
  const failed = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'payout.failed'`,
  );
  assert.deepEqual(failed, [
    { payload: { payoutId: parts[1].id, organisationId } },
  ]);
});

test('a paid part books the organisation’s payable and its ₦50', async (t) => {
  const { db, q, org, organisationId } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  await recordPayoutOutcome(db, {
    payoutId,
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: `mock_out_${randomUUID()}`,
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  const [{ owed }] = await q(
    `SELECT coalesce(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS owed
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
      WHERE a.code = 'organisation_payable' AND a.organisation_id = $1`,
    [organisationId],
  );
  assert.equal(BigInt(owed), OWED - 100_000n * NAIRA);
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED - 100_000n * NAIRA,
  );
});

test('withdrawals wait while the bank is in review or in its 24 hours', async (t) => {
  for (const bank of [{ nameCheck: 'review' }, { previous: true }]) {
    const { db, org, organisationId } = await setUp(t, { bank });
    const quote = await organisationWithdrawalQuote(db, {
      organisationId,
      providers: { active: pretend(), withdrawOnly: [] },
    });
    assert.deepEqual(quote, { state: 'destination_pending' });
    assert.equal(
      await codeOf(
        withdraw(db, {
          organisationId,
          userId: org.ownerId,
          amountMinor: 100_000n * NAIRA,
        }),
      ),
      'PAYOUT_DESTINATION_NEEDED',
    );
  }
  // Past its 24 hours, a replacing bank is paid to.
  const { db, org, organisationId } = await setUp(t, {
    bank: { previous: true, createdAt: new Date(Date.now() - 25 * 3_600_000) },
  });
  assert.equal(
    await codeOf(
      withdraw(db, {
        organisationId,
        userId: org.ownerId,
        amountMinor: 100_000n * NAIRA,
      }),
    ),
    null,
  );
});

test('an organisation with no bank has no destination', async (t) => {
  const { db, org, organisationId } = await setUp(t, { bank: null });
  assert.deepEqual(
    await organisationWithdrawalQuote(db, {
      organisationId,
      providers: { active: pretend(), withdrawOnly: [] },
    }),
    { state: 'no_destination' },
  );
  assert.equal(
    await codeOf(
      withdraw(db, {
        organisationId,
        userId: org.ownerId,
        amountMinor: 100_000n * NAIRA,
      }),
    ),
    'PAYOUT_DESTINATION_NEEDED',
  );
});

test('a suspended organisation’s withdrawals wait', async (t) => {
  const { db, database, org, organisationId } = await setUp(t);
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
            suspended_reason = 'Test fixture: a suspension', last_suspended_at = now()
      WHERE id = $1`,
    [organisationId],
  );
  assert.deepEqual(
    await organisationWithdrawalQuote(db, {
      organisationId,
      providers: { active: pretend(), withdrawOnly: [] },
    }),
    { state: 'paused', reason: 'review' },
  );
  assert.equal(
    await codeOf(
      withdraw(db, {
        organisationId,
        userId: org.ownerId,
        amountMinor: 100_000n * NAIRA,
      }),
    ),
    'WITHDRAWALS_PAUSED',
  );
  assert.equal(await database.count('payouts'), 0);
});

test('an organisation’s payout starts, and waits once the organisation is suspended', async (t) => {
  const { db, database, q, org, organisationId } = await setUp(t);
  const ask = () =>
    withdraw(db, {
      organisationId,
      userId: org.ownerId,
      amountMinor: 100_000n * NAIRA,
    });
  const first = await ask();
  const second = await ask();
  const provider = pretend();
  assert.equal(
    await startPayout(db, { payoutId: first.payoutId, provider }),
    'started',
  );
  assert.equal(provider.calls.creates, 1);
  // Suspended after asking (call S12): the queued one is held for staff, and nothing is sent.
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
            suspended_reason = 'Test fixture: a suspension', last_suspended_at = now()
      WHERE id = $1`,
    [organisationId],
  );
  assert.equal(
    await startPayout(db, { payoutId: second.payoutId, provider }),
    'held',
  );
  assert.equal(provider.calls.creates, 1);
  assert.equal(
    (
      await q(
        `SELECT id FROM issues WHERE status = 'open' AND kind = 'payout_held'
            AND subject->>'payoutId' = $1`,
        [second.payoutId],
      )
    ).length,
    1,
  );
});

test('a kind-wide Giving withdrawal waiver makes TipMe pay the fee', async (t) => {
  const { db, database, q, org, organisationId } = await setUp(t);
  const waiverId = await waiveFee(database, {
    kind: 'giving',
    fee: 'withdrawal',
  });
  const quote = await organisationWithdrawalQuote(db, {
    organisationId,
    providers: { active: pretend(), withdrawOnly: [] },
  });
  assert.equal(quote.feePaidBy, 'tipme');
  await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
    feePaidBy: 'tipme',
  });
  assert.deepEqual(
    await q(
      `SELECT fee_payer, user_fee_minor::text AS fee, waived_fee_minor::text AS waived,
              fee_waiver_id, amount_minor::text AS amount FROM payouts`,
    ),
    [
      {
        fee_payer: 'tipme',
        fee: '0',
        waived: String(FEE),
        fee_waiver_id: waiverId,
        amount: String(100_000n * NAIRA),
      },
    ],
  );
});

// Fix round 1 (Task 11 review).

const STAFF = '00000000-0000-7000-8000-00000000abcd';
const REASON = 'Checked it in the provider dashboard.';

/** Suspends the organisation, as staff do (call S12). */
const suspend = (database, organisationId) =>
  database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
            suspended_reason = 'Test fixture: a suspension', last_suspended_at = now()
      WHERE id = $1`,
    [organisationId],
  );

/** A withdrawal queued, then held at its start because the organisation was suspended. */
async function heldBySuspension(t) {
  const s = await setUp(t);
  const { payoutId } = await withdraw(s.db, {
    organisationId: s.organisationId,
    userId: s.org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  await suspend(s.database, s.organisationId);
  assert.equal(
    await startPayout(s.db, { payoutId, provider: pretend() }),
    'held',
  );
  const [{ id: issueId }] = await s.q(
    `SELECT id FROM issues WHERE kind = 'payout_held' AND subject->>'payoutId' = $1`,
    [payoutId],
  );
  return { ...s, payoutId, issueId };
}

test('staff resume an organisation’s held withdrawal once its suspension is lifted', async (t) => {
  const { db, database, q, organisationId, payoutId, issueId } =
    await heldBySuspension(t);
  assert.deepEqual((await payoutCaseFacts(db, issueId)).owner, {
    organisationId,
  });
  const provider = pretend();
  const ask = () =>
    resumeHeldPayout(db, {
      issueId,
      reason: REASON,
      staffUserId: STAFF,
      provider: () => provider,
    });
  // Still suspended: it waits as a hold does.
  const held = await ask();
  assert.equal(held.outcome, 'not_offered');
  assert.equal(held.view.holdActive, true);
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', suspended_at = NULL,
            suspended_reason = NULL WHERE id = $1`,
    [organisationId],
  );
  assert.equal((await ask()).outcome, 'resumed');
  const jobs = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'payouts.start' AND aggregate_id = $1
      ORDER BY created_at`,
    [payoutId],
  );
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[1].payload, { payoutId, organisationId });
  assert.equal(await startPayout(db, { payoutId, provider }), 'started');
  assert.equal(provider.calls.creates, 1);
});

test('staff fail an organisation’s held withdrawal, and its money is back', async (t) => {
  const { db, q, organisationId, payoutId, issueId } =
    await heldBySuspension(t);
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED - 100_000n * NAIRA,
  );
  // Past the wait for a payout never tried.
  await q(
    `UPDATE payouts SET created_at = now() - interval '31 minutes' WHERE id = $1`,
    [payoutId],
  );
  const done = await markPayoutFailedAbsent(db, {
    issueId,
    reason: REASON,
    staffUserId: STAFF,
    dashboardVerified: true,
    provider: () => pretend(),
  });
  assert.equal(done.outcome, 'marked_failed');
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED,
  );
  assert.deepEqual(
    await q(
      `SELECT payload FROM outbox_events WHERE event_type = 'payout.failed'`,
    ),
    [{ payload: { payoutId, organisationId } }],
  );
});

test('two withdrawals at once never pass the daily limit, with money enough for both', async (t) => {
  const owed = 3_000_000n * NAIRA;
  const { db, database, org, organisationId } = await setUp(t, {
    owed,
    collectGift: false,
  });
  const hq = await seedAdmin(database.pool, organisationId, 'hq_admin');
  await database.pool.query(
    `UPDATE giving_admins SET may_withdraw = true WHERE user_id = $1`,
    [hq],
  );
  const ask = (userId) =>
    codeOf(
      requestOrganisationWithdrawal(db, {
        providers: { active: pretend({ balance: owed }), withdrawOnly: [] },
        idempotencyKey: randomUUID(),
        organisationId,
        userId,
        amountMinor: 1_200_000n * NAIRA,
      }),
    );
  const outcomes = await Promise.all([ask(org.ownerId), ask(hq)]);
  assert.deepEqual(outcomes.sort(), ['WITHDRAWAL_DAILY_LIMIT', null].sort());
  assert.equal(await database.count('payouts'), 1);
  assert.equal(
    (await organisationWithdrawalRoom(db, organisationId, new Date()))
      .dailyLeftMinor,
    800_000n * NAIRA,
  );
});

test('the ₦50 is on the larger part even when the receive-only part is smaller', async (t) => {
  const { db, q, org, organisationId, database } = await setUp(t, {
    collectGift: false,
    bank: null,
    organisation: { merchantAccount: false },
  });
  const receiveOnly = await seedOrganisationAccount(
    database.pool,
    organisationId,
    { provider: 'bachs', receiveOnly: true, reference: 'acct_receive2' },
  );
  const merchant = await seedOrganisationAccount(
    database.pool,
    organisationId,
    { provider: 'bachs', reference: 'acct_merchant2' },
  );
  for (const paymentAccountId of [receiveOnly, merchant])
    await seedOrganisationBank(database.pool, organisationId, {
      provider: 'bachs',
      paymentAccountId,
    });
  const balances = { acct_receive2: '100000.00', acct_merchant2: '300000.00' };
  const unstubbed = [];
  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const bachs = createBachsProvider({
    apiKey: 'sk_sandbox_made_up_for_this_test',
    environment: 'sandbox',
    fetchImpl: async (url, init) => {
      const path = url.pathname;
      const account = new Headers(init.headers).get('x-account-id');
      if (init.method === 'GET' && path.startsWith('/v1/accounts/'))
        return json({
          id: decodeURIComponent(path.split('/').pop()),
          capabilities: {
            payouts: { status: 'active' },
            transfers: { status: 'active' },
          },
          requirements: { currently_due: [] },
        });
      if (
        init.method === 'GET' &&
        path === '/v1/balances' &&
        account in balances
      )
        return json({
          account_id: account,
          balances: [
            {
              currency: 'NGN',
              available_balance: balances[account],
              pending_balance: '0.00',
            },
          ],
        });
      unstubbed.push(`${init.method} ${url.href}`);
      throw new Error(`the partner must not be called: ${url.href}`);
    },
  });
  await requestOrganisationWithdrawal(db, {
    providers: { active: bachs, withdrawOnly: [] },
    organisationId,
    userId: org.ownerId,
    idempotencyKey: randomUUID(),
    amountMinor: 350_000n * NAIRA,
  });
  assert.deepEqual(unstubbed, []);
  const parts = await q(
    `SELECT group_part, account_reference, fee_payer, user_fee_minor::text AS fee,
            amount_minor::text AS amount FROM payouts ORDER BY group_part`,
  );
  assert.deepEqual(
    parts.map((p) => [
      p.group_part,
      p.account_reference,
      p.fee_payer,
      p.fee,
      p.amount,
    ]),
    [
      // Part 1 is still the receive-only account; it is the smaller part, so TipMe pays its fee.
      [1, 'acct_receive2', 'tipme', '0', String(100_000n * NAIRA)],
      [
        2,
        'acct_merchant2',
        'user',
        String(FEE),
        String(250_000n * NAIRA - FEE),
      ],
    ],
  );
});

test('an asker whose account is frozen as taken over cannot withdraw for the organisation', async (t) => {
  const [ADA] = DEMO_PROFILES;
  const { db, database, organisationId } = await setUp(t, {
    organisation: { ownerId: ADA.userId },
  });
  await freezeWithdrawals(db, {
    profileId: ADA.id,
    staffUserId: STAFF,
    reason: 'Reported taken over (test fixture)',
  });
  assert.equal(
    await codeOf(
      withdraw(db, {
        organisationId,
        userId: ADA.userId,
        amountMinor: 100_000n * NAIRA,
      }),
    ),
    'WITHDRAWALS_PAUSED',
  );
  assert.equal(await database.count('payouts'), 0);
});

// Task 11b: a withdrawal fee waiver for one organisation, with the existing waiver controls.

/** Two organisations (Grace Assembly and Hope Chapel) in one database, each owed the same. */
async function twoOrganisations(t) {
  const grace = await setUp(t, { organisation: { name: 'Grace Assembly' } });
  const hope = await setUp(t, {
    database: grace.database,
    organisation: { name: 'Hope Chapel' },
  });
  return { grace, hope, database: grace.database, db: grace.db, q: grace.q };
}

const quoteOf = (db, organisationId) =>
  organisationWithdrawalQuote(db, {
    organisationId,
    providers: { active: pretend(), withdrawOnly: [] },
  });

test('one organisation’s waiver covers only that organisation', async (t) => {
  const { grace, hope, database, db, q } = await twoOrganisations(t);
  const ruleId = await waiveFee(database, {
    scope: 'account',
    kind: 'giving',
    organisationId: grace.organisationId,
    fee: 'withdrawal',
  });

  const graceQuote = await quoteOf(db, grace.organisationId);
  assert.equal(graceQuote.feePaidBy, 'tipme');
  for (const part of graceQuote.feeParts) assert.equal(part.feePaidBy, 'tipme');
  const hopeQuote = await quoteOf(db, hope.organisationId);
  assert.equal(hopeQuote.feePaidBy, 'user');

  const graceResult = await withdraw(db, {
    organisationId: grace.organisationId,
    userId: grace.org.ownerId,
    amountMinor: 100_000n * NAIRA,
    feePaidBy: 'tipme',
  });
  await withdraw(db, {
    organisationId: hope.organisationId,
    userId: hope.org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  const rows = await q(
    `SELECT organisation_id, fee_payer, user_fee_minor::text AS fee, waived_fee_minor::text AS waived,
            fee_waiver_id FROM payouts ORDER BY organisation_id`,
  );
  const byOrganisation = Object.fromEntries(
    rows.map((row) => [row.organisation_id, row]),
  );
  assert.deepEqual(byOrganisation[grace.organisationId], {
    organisation_id: grace.organisationId,
    fee_payer: 'tipme',
    fee: '0',
    waived: String(FEE),
    fee_waiver_id: ruleId,
  });
  assert.deepEqual(byOrganisation[hope.organisationId], {
    organisation_id: hope.organisationId,
    fee_payer: 'user',
    fee: String(FEE),
    waived: '0',
    fee_waiver_id: null,
  });

  // When Grace's is paid, its payable falls by exactly ₦100,000 and TipMe books the ₦50 itself.
  // The pretend provider has no partner account, and the fee is booked only for a payout that has
  // one: give it one, as a partner payout does.
  await q(
    `UPDATE payouts SET account_reference = 'acct_grace1' WHERE id = $1`,
    [graceResult.payoutId],
  );
  await recordPayoutOutcome(db, {
    payoutId: graceResult.payoutId,
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: `mock_out_${randomUUID()}`,
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  assert.equal(
    (await organisationBalanceIn(db, grace.organisationId)).availableMinor,
    OWED - 100_000n * NAIRA,
  );
  const fees = await q(
    `SELECT e.amount_minor::text AS amount
       FROM ledger_entries e
       JOIN ledger_accounts a ON a.id = e.account_id
       JOIN ledger_transactions x ON x.id = e.transaction_id
      WHERE x.payout_id = $1 AND a.code = 'provider_fee_expense' AND e.side = 'debit'`,
    [graceResult.payoutId],
  );
  assert.deepEqual(fees, [{ amount: String(FEE) }]);
});

test('an organisation’s own rule wins over the kind-wide one', async (t) => {
  const { grace, hope, database, db } = await twoOrganisations(t);
  await waiveFee(database, { kind: 'giving', fee: 'withdrawal' });
  await waiveFee(database, {
    scope: 'account',
    kind: 'giving',
    organisationId: grace.organisationId,
    fee: 'withdrawal',
    payer: 'account',
  });
  assert.equal((await quoteOf(db, grace.organisationId)).feePaidBy, 'user');
  assert.equal((await quoteOf(db, hope.organisationId)).feePaidBy, 'tipme');
});

test('a waived withdrawal across both accounts has no fee for the organisation', async (t) => {
  const { db, q, org, organisationId, database } = await setUp(t, {
    collectGift: false,
    bank: null,
    organisation: { merchantAccount: false },
  });
  const accounts = [
    ['acct_receive1', true],
    ['acct_merchant1', false],
  ];
  for (const [reference, receiveOnly] of accounts) {
    const paymentAccountId = await seedOrganisationAccount(
      database.pool,
      organisationId,
      { provider: 'bachs', receiveOnly, reference },
    );
    await seedOrganisationBank(database.pool, organisationId, {
      provider: 'bachs',
      paymentAccountId,
    });
  }
  await waiveFee(database, {
    scope: 'account',
    kind: 'giving',
    organisationId,
    fee: 'withdrawal',
  });
  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const bachs = createBachsProvider({
    apiKey: 'sk_sandbox_made_up_for_this_test',
    environment: 'sandbox',
    fetchImpl: async (url, init) => {
      const account = new Headers(init.headers).get('x-account-id');
      if (init.method === 'GET' && url.pathname.startsWith('/v1/accounts/'))
        return json({
          id: decodeURIComponent(url.pathname.split('/').pop()),
          capabilities: {
            payouts: { status: 'active' },
            transfers: { status: 'active' },
          },
          requirements: { currently_due: [] },
        });
      if (init.method === 'GET' && url.pathname === '/v1/balances')
        return json({
          account_id: account,
          balances: [
            {
              currency: 'NGN',
              available_balance: '300000.00',
              pending_balance: '0.00',
            },
          ],
        });
      throw new Error(`the partner must not be called: ${url.href}`);
    },
  });
  const result = await requestOrganisationWithdrawal(db, {
    providers: { active: bachs, withdrawOnly: [] },
    organisationId,
    userId: org.ownerId,
    idempotencyKey: randomUUID(),
    amountMinor: 450_000n * NAIRA,
    feePaidBy: 'tipme',
  });
  assert.equal(result.parts.length, 2);
  const parts = await q(
    `SELECT group_part, fee_payer, user_fee_minor::text AS fee, waived_fee_minor::text AS waived
       FROM payouts ORDER BY group_part`,
  );
  assert.deepEqual(parts, [
    { group_part: 1, fee_payer: 'tipme', fee: '0', waived: String(FEE) },
    { group_part: 2, fee_payer: 'tipme', fee: '0', waived: '0' },
  ]);
});

// Task 18 (owner, 12 Dec): the asker's takeover hold is checked again when the payout starts, as a
// person's own hold is. The asker is the actor of the request's `giving.withdrawal_requested`.

const [ADA, TOBI] = DEMO_PROFILES;

/** Freezes a person's withdrawals as taken over, as staff do. */
const freeze = (db, profileId) =>
  freezeWithdrawals(db, {
    profileId,
    staffUserId: STAFF,
    reason: 'Reported taken over (test fixture)',
  });

/** Releases every open hold on a person, as closing the takeover report does. */
const release = (database, profileId) =>
  database.pool.query(
    `UPDATE withdrawal_holds SET released_at = now()
      WHERE profile_id = $1 AND released_at IS NULL`,
    [profileId],
  );

const heldIssues = (q, payoutId) =>
  q(
    `SELECT id FROM issues WHERE status = 'open' AND kind = 'payout_held'
        AND subject->>'payoutId' = $1`,
    [payoutId],
  );

/** Ada owns Grace Assembly and asks for ₦100,000; then her account is frozen as taken over. */
async function frozenAfterAsking(t) {
  const s = await setUp(t, { organisation: { ownerId: ADA.userId } });
  const { payoutId } = await withdraw(s.db, {
    organisationId: s.organisationId,
    userId: ADA.userId,
    amountMinor: 100_000n * NAIRA,
  });
  await freeze(s.db, ADA.id);
  return { ...s, payoutId };
}

test('an asker frozen after asking holds the payout at start', async (t) => {
  const { db, q, payoutId } = await frozenAfterAsking(t);
  const provider = pretend();
  assert.equal(await startPayout(db, { payoutId, provider }), 'held');
  assert.equal(provider.calls.creates, 0);
  const [payout] = await q(
    `SELECT status, start_uncertain_at FROM payouts WHERE id = $1`,
    [payoutId],
  );
  assert.deepEqual(payout, { status: 'REQUESTED', start_uncertain_at: null });
  assert.equal((await heldIssues(q, payoutId)).length, 1);
});

/** Grace Assembly owned by Ada, on both partner accounts; Ada asks for ₦450,000 in two parts. */
async function twoPartRequest(t) {
  const s = await setUp(t, {
    collectGift: false,
    bank: null,
    organisation: { merchantAccount: false, ownerId: ADA.userId },
  });
  const { db, organisationId, database } = s;
  const accounts = [
    ['acct_receive3', true],
    ['acct_merchant3', false],
  ];
  for (const [reference, receiveOnly] of accounts) {
    const paymentAccountId = await seedOrganisationAccount(
      database.pool,
      organisationId,
      { provider: 'bachs', receiveOnly, reference },
    );
    await seedOrganisationBank(database.pool, organisationId, {
      provider: 'bachs',
      paymentAccountId,
    });
  }
  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const bachs = createBachsProvider({
    apiKey: 'sk_sandbox_made_up_for_this_test',
    environment: 'sandbox',
    fetchImpl: async (url, init) => {
      const account = new Headers(init.headers).get('x-account-id');
      if (init.method === 'GET' && url.pathname.startsWith('/v1/accounts/'))
        return json({
          id: decodeURIComponent(url.pathname.split('/').pop()),
          capabilities: {
            payouts: { status: 'active' },
            transfers: { status: 'active' },
          },
          requirements: { currently_due: [] },
        });
      if (init.method === 'GET' && url.pathname === '/v1/balances')
        return json({
          account_id: account,
          balances: [
            {
              currency: 'NGN',
              available_balance: '300000.00',
              pending_balance: '0.00',
            },
          ],
        });
      throw new Error(`the partner must not be called: ${url.href}`);
    },
  });
  const result = await requestOrganisationWithdrawal(db, {
    providers: { active: bachs, withdrawOnly: [] },
    organisationId,
    userId: ADA.userId,
    idempotencyKey: randomUUID(),
    amountMinor: 450_000n * NAIRA,
  });
  assert.equal(result.parts.length, 2);
  return s;
}

test('a two-part request holds both parts at start when the asker is frozen', async (t) => {
  const { db, q } = await twoPartRequest(t);
  await freeze(db, ADA.id);
  const provider = pretend();
  const parts = await q(`SELECT id FROM payouts ORDER BY group_part`);
  for (const { id } of parts) {
    assert.equal(await startPayout(db, { payoutId: id, provider }), 'held');
    assert.equal((await heldIssues(q, id)).length, 1);
  }
  assert.equal(provider.calls.creates, 0);
  assert.deepEqual(
    (await q(`SELECT DISTINCT status FROM payouts`)).map((r) => r.status),
    ['REQUESTED'],
  );
});

test('staff resume only after the asker’s hold is released', async (t) => {
  const { db, database, q, organisationId, payoutId } =
    await frozenAfterAsking(t);
  assert.equal(
    await startPayout(db, { payoutId, provider: pretend() }),
    'held',
  );
  const [{ id: issueId }] = await heldIssues(q, payoutId);
  const provider = pretend();
  const ask = () =>
    resumeHeldPayout(db, {
      issueId,
      reason: REASON,
      staffUserId: STAFF,
      provider: () => provider,
    });
  const held = await ask();
  assert.equal(held.outcome, 'not_offered');
  assert.equal(held.view.holdActive, true);
  assert.equal(held.view.takeoverReported, true);
  await release(database, ADA.id);
  // Released, but it was queued while frozen: it still waits for staff, as a person's does.
  assert.equal(await startPayout(db, { payoutId, provider }), 'held');
  assert.equal((await ask()).outcome, 'resumed');
  const jobs = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'payouts.start' AND aggregate_id = $1
      ORDER BY created_at`,
    [payoutId],
  );
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[1].payload, { payoutId, organisationId });
  assert.equal(await startPayout(db, { payoutId, provider }), 'started');
  assert.equal(provider.calls.creates, 1);
});

test('staff can fail a held organisation payout while the asker is frozen', async (t) => {
  const { db, q, organisationId, payoutId } = await frozenAfterAsking(t);
  assert.equal(
    await startPayout(db, { payoutId, provider: pretend() }),
    'held',
  );
  const [{ id: issueId }] = await heldIssues(q, payoutId);
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED - 100_000n * NAIRA,
  );
  await q(
    `UPDATE payouts SET created_at = now() - interval '31 minutes' WHERE id = $1`,
    [payoutId],
  );
  const done = await markPayoutFailedAbsent(db, {
    issueId,
    reason: REASON,
    staffUserId: STAFF,
    dashboardVerified: true,
    provider: () => pretend(),
  });
  assert.equal(done.outcome, 'marked_failed');
  assert.equal(
    (await organisationBalanceIn(db, organisationId)).availableMinor,
    OWED,
  );
});

/** Grace Assembly owned by Ada, with Tobi an HQ admin allowed to withdraw. */
async function withTobi(t) {
  const s = await setUp(t, { organisation: { ownerId: ADA.userId } });
  await s.database.pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, may_withdraw)
     VALUES ($1, $2, $3, 'hq_admin', true)`,
    [randomUUID(), s.organisationId, TOBI.userId],
  );
  return s;
}

test('an owner’s own unfrozen request still starts, and another admin’s hold doesn’t hold it', async (t) => {
  const { db, q, organisationId } = await withTobi(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: ADA.userId,
    amountMinor: 100_000n * NAIRA,
  });
  await freeze(db, TOBI.id);
  const provider = pretend();
  assert.equal(await startPayout(db, { payoutId, provider }), 'started');
  assert.equal(provider.calls.creates, 1);
  assert.equal((await heldIssues(q, payoutId)).length, 0);
});

test('an HQ admin removed after asking is still checked at start', async (t) => {
  const { db, database, q, organisationId } = await withTobi(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: TOBI.userId,
    amountMinor: 100_000n * NAIRA,
  });
  await database.pool.query(
    `UPDATE giving_admins SET removed_at = now() WHERE user_id = $1`,
    [TOBI.userId],
  );
  await freeze(db, TOBI.id);
  const provider = pretend();
  assert.equal(await startPayout(db, { payoutId, provider }), 'held');
  assert.equal(provider.calls.creates, 0);
  assert.equal((await heldIssues(q, payoutId)).length, 1);
});

// Task 18 fix round 1: the sweep leaves a held organisation payout to its held issue, and a freeze
// raises the issue for the organisation payouts the frozen person asked for.

const unresolvedIssues = (q, payoutId) =>
  q(
    `SELECT id FROM issues WHERE kind = 'payout_unresolved' AND subject->>'payoutId' = $1`,
    [payoutId],
  );

/** The never-started sweep, for one payout, as if it ran past the wait. */
const sweep = (db, payoutId) =>
  reconcilePayouts({
    db,
    provider: () => pretend(),
    parkedProviders: [],
    now: new Date(),
    minAgeMs: 0,
    payoutId,
  });

const pastTheWait = (q, payoutId) =>
  q(
    `UPDATE payouts SET created_at = now() - interval '31 minutes' WHERE id = $1`,
    [payoutId],
  );

test('the sweep opens no unresolved issue for an organisation payout held for its asker', async (t) => {
  const { db, q, payoutId } = await frozenAfterAsking(t);
  assert.equal(
    await startPayout(db, { payoutId, provider: pretend() }),
    'held',
  );
  await pastTheWait(q, payoutId);
  await sweep(db, payoutId);
  assert.equal((await unresolvedIssues(q, payoutId)).length, 0);
  assert.equal((await heldIssues(q, payoutId)).length, 1);
});

test('the sweep opens no unresolved issue for a suspended organisation’s held payout', async (t) => {
  const { db, q, payoutId } = await heldBySuspension(t);
  await pastTheWait(q, payoutId);
  await sweep(db, payoutId);
  assert.equal((await unresolvedIssues(q, payoutId)).length, 0);
});

test('the sweep still raises an organisation payout that never started and isn’t held', async (t) => {
  const { db, q, org, organisationId } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  await pastTheWait(q, payoutId);
  await sweep(db, payoutId);
  assert.equal((await unresolvedIssues(q, payoutId)).length, 1);
});

test('freezing the asker raises a held issue for each part while withdrawals are off', async (t) => {
  const { db, q } = await twoPartRequest(t);
  await setWithdrawalsPaused(db, {
    paused: true,
    staffUserId: STAFF,
    reason: REASON,
  });
  await freeze(db, ADA.id);
  const parts = await q(`SELECT id FROM payouts ORDER BY group_part`);
  assert.equal(parts.length, 2);
  for (const { id } of parts) assert.equal((await heldIssues(q, id)).length, 1);
});

test('freezing someone who didn’t ask raises nothing for the organisation’s payout', async (t) => {
  const { db, q, organisationId } = await withTobi(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: ADA.userId,
    amountMinor: 100_000n * NAIRA,
  });
  await setWithdrawalsPaused(db, {
    paused: true,
    staffUserId: STAFF,
    reason: REASON,
  });
  await freeze(db, TOBI.id);
  assert.equal((await heldIssues(q, payoutId)).length, 0);
});
