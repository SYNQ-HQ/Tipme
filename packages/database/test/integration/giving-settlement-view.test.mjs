import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import {
  bookGiftPayment,
  giftSettlementOf,
  givingSeatOf,
  openIssue,
  organisationSettlement,
  paidOutInPeriod,
  recordPayoutOutcome,
  releaseWaitingTransfers,
  requestOrganisationWithdrawal,
  runCollectTransfers,
} from '../../dist/index.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

const { createMockProvider } = await import('../../../payments/dist/index.js');
const { Redis } = createRequire(
  new URL('../../../payments/package.json', import.meta.url),
)('ioredis');

// Giving phase 2, slice 3b Task 14 (spec §11, call S8): what the organisation reads about its money.
// Totals add up all time; Paid out on a gift is its transfer landing (You collect) or the first
// merchant withdrawal that covers it, first in, first out (direct). The pretend provider only:
// nothing here reaches the payment partner.

const NAIRA = 100n;
const FEE = 5_000n;
const HOUR = 3_600_000;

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

/** The pretend provider's payout side: plenty of balance, ₦50 a payout. */
const pretend = () => ({
  name: 'mock',
  capabilities: { connectedAccounts: false },
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  payoutBalance: async () => ({ availableMinor: 10_000_000n * NAIRA }),
  quotePayoutFee: async () => ({ feeMinor: FEE, exact: false }),
  initiatePayout: async () => ({
    providerReference: `mock_out_${randomUUID()}`,
    status: 'pending',
  }),
  findPayoutByReference: async () => null,
  fetchPayoutStatus: async () => ({ status: 'not_found' }),
});

const codeOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error.code ?? String(error);
  }
};

async function withPartner(fn) {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  const mock = createMockProvider({
    redis,
    prefix: `s14-${randomUUID().slice(0, 8)}`,
  });
  try {
    return await fn(mock);
  } finally {
    await redis.quit();
  }
}

/** A gift on `route` at 3% (Free), snapshotted, at `createdAt` (verified a minute later). */
async function gift(database, org, naira, { route, createdAt, branchId }) {
  const amountMinor = BigInt(naira) * NAIRA;
  const feeMinor = (amountMinor * 3n) / 100n;
  const { giftId } = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
    amountMinor,
    createdAt,
    ...(branchId ? { branchId } : {}),
  });
  await database.pool.query(
    `UPDATE giving_gifts SET route = $2, fee_bps = 300, fee_minor = $3,
            organisation_minor = $4, charge_reference = 'ch_' || id::text WHERE id = $1`,
    [giftId, route, String(feeMinor), String(amountMinor - feeMinor)],
  );
  return {
    id: giftId,
    organisationId: org.organisationId,
    route,
    amountMinor,
    currency: 'NGN',
    feeMinor,
    organisationMinor: amountMinor - feeMinor,
  };
}

const book = (db, g) => db.transaction((tx) => bookGiftPayment(tx, g, 0n));

const withdraw = (db, org, naira) =>
  requestOrganisationWithdrawal(db, {
    providers: { active: pretend(), withdrawOnly: [] },
    idempotencyKey: randomUUID(),
    organisationId: org.organisationId,
    userId: org.ownerId,
    amountMinor: BigInt(naira) * NAIRA,
  });

const pay = (db, payoutId, now) =>
  recordPayoutOutcome(db, {
    payoutId,
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: `mock_out_${randomUUID()}`,
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
    ...(now ? { now } : {}),
  });

/**
 * A You collect organisation: ₦100,000, ₦50,000 and ₦20,000 gifts at 3%; the first two
 * transferred, the third held. Then a ₦60,000 withdrawal paid and a ₦10,000 one requested.
 */
async function collectStory(database, mock) {
  const { db } = database;
  const org = await seedOrganisation(database.pool, { route: 'collect' });
  await seedOrganisationBank(database.pool, org.organisationId);
  const base = Date.now() - 3 * HOUR;
  const gifts = [];
  for (const [i, naira] of [100_000, 50_000].entries()) {
    const g = await gift(database, org, naira, {
      route: 'collect',
      createdAt: new Date(base + i * 60_000),
    });
    await book(db, g);
    gifts.push(g);
  }
  const now = new Date(Date.now() + HOUR);
  assert.equal(await releaseWaitingTransfers(db, { now }), 2);
  assert.equal(
    (await runCollectTransfers(db, { provider: mock, now })).paid,
    2,
  );
  const held = await gift(database, org, 20_000, {
    route: 'collect',
    createdAt: new Date(base + 10 * 60_000),
  });
  await book(db, held);
  gifts.push(held);

  const paid = await withdraw(db, org, 60_000);
  const paidAt = new Date(Date.now() + 2 * HOUR);
  assert.equal((await pay(db, paid.payoutId, paidAt)).outcome, 'applied');
  await withdraw(db, org, 10_000);
  return { org, gifts, paidAt };
}

test('the totals add up', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await withPartner(async (mock) => {
    const { db } = database;
    const { org, paidAt } = await collectStory(database, mock);
    // A difference about this organisation is listed by kind; another's is not.
    const now = new Date();
    await openIssue(db, {
      dedupeKey: `collect_transfer_stuck.test.${org.organisationId}`,
      kind: 'collect_transfer_stuck',
      subject: { organisationId: org.organisationId },
      now,
    });
    const other = await seedOrganisation(database.pool, {
      name: 'Hope Chapel',
    });
    await openIssue(db, {
      dedupeKey: `collect_transfer_stuck.test.${other.organisationId}`,
      kind: 'collect_transfer_stuck',
      subject: { organisationId: other.organisationId },
      now,
    });

    const seat = await givingSeatOf(db, org.ownerId, org.organisationId);
    const view = await organisationSettlement(db, {
      organisationId: org.organisationId,
      seat,
    });
    assert.equal(view.scope, 'organisation');
    const { totals } = view;
    assert.equal(totals.givenMinor, 170_000n * NAIRA);
    assert.equal(totals.giftFeesMinor, 5_100n * NAIRA);
    // One ₦50 on each withdrawal not failed: the paid one and the one on its way.
    assert.equal(totals.withdrawalFeesMinor, 2n * FEE);
    // ₦60,000 chosen, ₦50 of it the fee: ₦59,950 sent.
    assert.equal(totals.paidOutMinor, 60_000n * NAIRA - FEE);
    assert.equal(totals.pending.heldMinor, 19_400n * NAIRA);
    // The ₦10,000 request sends ₦9,950; its ₦50 is in the fees above.
    assert.equal(totals.pending.inWithdrawalMinor, 10_000n * NAIRA - FEE);
    // 164,900 owed − 60,000 paid − 19,400 held − 10,000 asked for.
    assert.equal(totals.pending.inAccountMinor, 75_500n * NAIRA);
    assert.equal(
      totals.givenMinor - totals.giftFeesMinor - totals.withdrawalFeesMinor,
      totals.paidOutMinor +
        totals.pending.heldMinor +
        totals.pending.inAccountMinor +
        totals.pending.inWithdrawalMinor,
    );
    assert.deepEqual(
      view.differences.map((d) => d.kind),
      ['collect_transfer_stuck'],
    );
    assert.ok(view.differences[0].openedAt instanceof Date);

    // Finance reads the same; the paid-out sum in a period counts the payout's paid time.
    const finance = await seedAdmin(
      database.pool,
      org.organisationId,
      'finance',
    );
    const financeView = await organisationSettlement(db, {
      organisationId: org.organisationId,
      seat: await givingSeatOf(db, finance, org.organisationId),
    });
    assert.deepEqual(financeView.totals, totals);
    assert.equal(
      await paidOutInPeriod(db, {
        organisationId: org.organisationId,
        from: new Date(paidAt.getTime() - HOUR),
        to: new Date(paidAt.getTime() + HOUR),
      }),
      60_000n * NAIRA - FEE,
    );
    assert.equal(
      await paidOutInPeriod(db, {
        organisationId: org.organisationId,
        from: new Date(paidAt.getTime() + HOUR),
        to: new Date(paidAt.getTime() + 2 * HOUR),
      }),
      0n,
    );
  });
});

test('a collect gift is paid out when its transfer lands', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await withPartner(async (mock) => {
    const { db, pool } = database;
    const { gifts } = await collectStory(database, mock);
    const [first, , held] = gifts;
    const [share] = (
      await pool.query(
        `SELECT paid_at FROM collect_transfers WHERE idempotency_key = $1`,
        [`tipme-gift-transfer-${first.id}`],
      )
    ).rows;
    assert.ok(share.paid_at);
    assert.deepEqual(await giftSettlementOf(db, first.id), {
      feeMinor: 300_000n,
      organisationMinor: 9_700_000n,
      paidOutAt: share.paid_at,
      paidOutTo: 'account',
    });
    assert.deepEqual(await giftSettlementOf(db, held.id), {
      feeMinor: 60_000n,
      organisationMinor: 1_940_000n,
      paidOutAt: null,
      paidOutTo: null,
    });
  });
});

test('direct gifts are paid out first in, first out', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const org = await seedOrganisation(pool, { route: 'direct' });
  await seedOrganisationBank(pool, org.organisationId);
  const [{ reference }] = (
    await pool.query(
      `SELECT provider_account_reference AS reference FROM payment_accounts
        WHERE organisation_id = $1 AND NOT receive_only`,
      [org.organisationId],
    )
  ).rows;
  const base = Date.now() - 3 * HOUR;
  const gifts = [];
  // ₦10,000, ₦20,000, ₦30,000 at 3%: the organisation's ₦9,700, ₦19,400 and ₦29,100, booked as
  // slice 2's bookDirectGift does (organisation_payable credited).
  for (const [i, naira] of [10_000, 20_000, 30_000].entries()) {
    const g = await gift(database, org, naira, {
      route: 'direct',
      createdAt: new Date(base + i * 60_000),
    });
    await book(db, g);
    gifts.push(g);
  }
  // A withdrawal drawn on the merchant account of ₦29,100 (₦29,050 sent + ₦50): the first two.
  const { payoutId } = await withdraw(db, org, 29_100);
  await pool.query(`UPDATE payouts SET account_reference = $2 WHERE id = $1`, [
    payoutId,
    reference,
  ]);
  // Until it is paid, nothing is paid out.
  assert.equal((await giftSettlementOf(db, gifts[0].id)).paidOutAt, null);
  const paidAt = new Date(Date.now() + HOUR);
  await pay(db, payoutId, paidAt);
  const [{ paid_at: recorded }] = (
    await pool.query(`SELECT paid_at FROM payouts WHERE id = $1`, [payoutId])
  ).rows;
  const [one, two, three] = await Promise.all(
    gifts.map((g) => giftSettlementOf(db, g.id)),
  );
  assert.deepEqual(one, {
    feeMinor: 30_000n,
    organisationMinor: 970_000n,
    paidOutAt: recorded,
    paidOutTo: 'bank',
  });
  assert.equal(two.paidOutAt.getTime(), recorded.getTime());
  assert.equal(two.paidOutTo, 'bank');
  assert.deepEqual(three, {
    feeMinor: 90_000n,
    organisationMinor: 2_910_000n,
    paidOutAt: null,
    paidOutTo: null,
  });
});

test('a branch admin sees only their branch’s given and fees; a viewer sees no settlement', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const org = await seedOrganisation(pool, {
    route: 'direct',
    plan: 'pro',
    branchesOn: true,
    branches: [
      { slug: 'ikeja', name: 'Ikeja' },
      { slug: 'yaba', name: 'Yaba' },
    ],
  });
  const at = new Date(Date.now() - HOUR);
  for (const [naira, branchId] of [
    [10_000, org.branches.ikeja],
    [20_000, org.branches.ikeja],
    [40_000, org.branches.yaba],
  ])
    await book(
      db,
      await gift(database, org, naira, {
        route: 'direct',
        createdAt: at,
        branchId,
      }),
    );
  const branchAdmin = await seedAdmin(
    pool,
    org.organisationId,
    'branch_admin',
    org.branches.ikeja,
  );
  assert.deepEqual(
    await organisationSettlement(db, {
      organisationId: org.organisationId,
      seat: await givingSeatOf(db, branchAdmin, org.organisationId),
    }),
    {
      scope: 'branch',
      givenMinor: 30_000n * NAIRA,
      giftFeesMinor: 900n * NAIRA,
    },
  );
  const viewer = await seedAdmin(pool, org.organisationId, 'viewer');
  assert.equal(
    await codeOf(
      organisationSettlement(db, {
        organisationId: org.organisationId,
        seat: await givingSeatOf(db, viewer, org.organisationId),
      }),
    ),
    'GIVING_SETTLEMENT_NOT_ALLOWED',
  );
  // The organisation's whole: all three gifts, nothing paid out yet.
  const owner = await organisationSettlement(db, {
    organisationId: org.organisationId,
    seat: await givingSeatOf(db, org.ownerId, org.organisationId),
  });
  assert.equal(owner.totals.givenMinor, 70_000n * NAIRA);
  assert.equal(owner.totals.pending.inAccountMinor, 67_900n * NAIRA);
});
