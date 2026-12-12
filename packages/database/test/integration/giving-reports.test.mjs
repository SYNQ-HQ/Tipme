import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  bookGiftPayment,
  givingReport,
  givingReportContacts,
  mailSealing,
  organisationSettlement,
  givingSeatOf,
  listOrganisationWithdrawals,
  recordPayoutOutcome,
  requestOrganisationWithdrawal,
  sealSecret,
  settlementAsOf,
} from '../../dist/index.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 15 (spec §6.5, §7, §8): Pro reports. `givingReport` is the one source the PDF
// and Excel files read (ruling G-R18), so their contents are checked here. Successful gifts only;
// a branch admin's report is their branch's; an unshared email is in no report.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const UNSHARED = 'quiet.giver@example.com';
const SHARED = 'open.giver@example.com';
const at = (day, hour = 10) =>
  new Date(
    `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`,
  );

const codeOf = async (promise) => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error.code;
  }
};

async function seedChurch(pool, plan = 'pro') {
  const org = await seedOrganisation(pool, {
    plan,
    branchesOn: true,
    branches: [
      { slug: 'ikeja', name: 'Ikeja' },
      { slug: 'lekki', name: 'Lekki' },
    ],
  });
  const base = { organisationId: org.organisationId };
  const gifts = {
    tithe: await seedGift(pool, {
      ...base,
      categoryId: org.categories.tithe,
      branchId: org.branches.ikeja,
      amountMinor: 500_000n,
      createdAt: at(3),
      giverName: 'Named Giver',
      receiptEmailSealed: sealSecret(sealing.key, UNSHARED),
      receiptEmailHint: 'q***@example.com',
      shareContact: false,
    }),
    offering: await seedGift(pool, {
      ...base,
      categoryId: org.categories.offering,
      branchId: org.branches.lekki,
      amountMinor: 1_500_000n,
      createdAt: at(4, 22),
      method: 'bank_transfer',
      source: 'qr',
      receiptEmailSealed: sealSecret(sealing.key, SHARED),
      receiptEmailHint: 'o***@example.com',
      shareContact: true,
    }),
    welfare: await seedGift(pool, {
      ...base,
      categoryId: org.categories.welfare,
      branchId: org.branches.lekki,
      amountMinor: 1_000_000n,
      createdAt: at(5),
    }),
    failed: await seedGift(pool, {
      ...base,
      categoryId: org.categories.tithe,
      status: 'failed',
      amountMinor: 9_900_000n,
      createdAt: at(6),
    }),
    // Outside the period: in no report for November.
    october: await seedGift(pool, {
      ...base,
      categoryId: org.categories.tithe,
      amountMinor: 7_700_000n,
      createdAt: new Date('2026-10-31T22:30:00Z'),
    }),
  };
  return { org, gifts };
}

test('giving reports', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;

  await t.test(
    'summary: successful gifts in Lagos days, every breakdown, the transactions',
    async () => {
      await database.fresh();
      const { org, gifts } = await seedChurch(pool);
      const report = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'summary',
        NOV,
      );
      assert.equal(report.kind, 'summary');
      assert.equal(report.organisationName, 'Grace Assembly');
      assert.equal(report.branchName, null);
      assert.equal(report.from, '2026-11-01');
      assert.equal(report.to, '2026-11-30');
      assert.equal(report.totalMinor, '3000000');
      assert.equal(report.count, 3);
      assert.equal(report.averageMinor, '1000000');
      assert.deepEqual(report.byCategory, [
        { name: 'Offering', count: 1, totalMinor: '1500000' },
        { name: 'Welfare', count: 1, totalMinor: '1000000' },
        { name: 'Tithe', count: 1, totalMinor: '500000' },
      ]);
      assert.deepEqual(report.byBranch, [
        { name: 'Lekki', count: 2, totalMinor: '2500000' },
        { name: 'Ikeja', count: 1, totalMinor: '500000' },
      ]);
      assert.deepEqual(report.bySource, {
        qr: { count: 1, totalMinor: '1500000' },
        link: { count: 2, totalMinor: '1500000' },
      });
      assert.deepEqual(report.byMethod, {
        card: { count: 2, totalMinor: '1500000' },
        bank_transfer: { count: 1, totalMinor: '1500000' },
      });
      // Newest first, confirmed gifts only; Lagos time (22:00 UTC on the 4th is 23:00 in Lagos).
      assert.deepEqual(
        report.gifts.map((gift) => gift.reference),
        [
          gifts.welfare.reference,
          gifts.offering.reference,
          gifts.tithe.reference,
        ],
      );
      assert.equal(report.gifts[1].time, '2026-11-04 23:00');
      assert.equal(report.gifts[1].branch, 'Lekki');
      assert.equal(report.gifts[1].method, 'bank_transfer');
      assert.equal(report.gifts[1].source, 'qr');
      // The name only when the giver gave it.
      assert.equal(report.gifts[2].name, 'Named Giver');
      assert.equal(report.gifts[1].name, null);
      assert.equal(report.giftsLimited, false);
    },
  );

  await t.test('reports carry no unshared email', async () => {
    await database.fresh();
    const { org, gifts } = await seedChurch(pool);
    for (const kind of ['summary', 'category', 'branch']) {
      const report = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        kind,
        NOV,
      );
      const text = JSON.stringify(report);
      assert.equal(text.includes(UNSHARED), false, kind);
      assert.equal(
        text.includes(SHARED),
        false,
        `${kind}: never in the report`,
      );
      assert.equal(/@example\.com/.test(text), false, kind);
    }
    // The Excel transactions sheet's contacts: the shared email only, opened for gifts in the report.
    const summary = await givingReport(
      db,
      org.ownerId,
      org.organisationId,
      'summary',
      NOV,
    );
    const contacts = await givingReportContacts(
      db,
      sealing,
      org.ownerId,
      summary,
    );
    assert.deepEqual(
      [...contacts.entries()],
      [[gifts.offering.giftId, SHARED]],
    );
    // Contacts need `export` (fix round 1, I-2): a Viewer has reports but no export, so null (no
    // contact column at all); Finance and HQ have export.
    const viewer = await seedAdmin(pool, org.organisationId, 'viewer');
    const viewed = await givingReport(
      db,
      viewer,
      org.organisationId,
      'summary',
      NOV,
    );
    assert.equal(await givingReportContacts(db, sealing, viewer, viewed), null);
    for (const role of ['finance', 'hq_admin']) {
      const userId = await seedAdmin(pool, org.organisationId, role);
      const seen = await givingReportContacts(db, sealing, userId, viewed);
      assert.deepEqual([...seen.values()], [SHARED], role);
    }
    // A branch admin exports their own branch: Lekki's admin sees Lekki's shared email.
    const lekki = await seedAdmin(
      pool,
      org.organisationId,
      'branch_admin',
      org.branches.lekki,
    );
    const own = await givingReport(
      db,
      lekki,
      org.organisationId,
      'summary',
      NOV,
    );
    assert.equal(own.branchId, org.branches.lekki);
    assert.deepEqual(
      [...(await givingReportContacts(db, sealing, lekki, own)).values()],
      [SHARED],
    );
    // A report object for the whole organisation can't be used to read it as a branch admin.
    assert.equal(await givingReportContacts(db, sealing, lekki, summary), null);
  });

  await t.test(
    'category and branch reports: their own breakdown, no transactions',
    async () => {
      await database.fresh();
      const { org } = await seedChurch(pool);
      const category = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'category',
        NOV,
      );
      assert.equal(category.byCategory.length, 3);
      assert.deepEqual(category.gifts, []);
      const branch = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'branch',
        NOV,
      );
      assert.equal(branch.byBranch.length, 2);
      assert.deepEqual(branch.gifts, []);
    },
  );

  await t.test(
    'a branch admin gets their branch only, in every kind; another branch is refused',
    async () => {
      await database.fresh();
      const { org, gifts } = await seedChurch(pool);
      const ikeja = await seedAdmin(
        pool,
        org.organisationId,
        'branch_admin',
        org.branches.ikeja,
      );
      const summary = await givingReport(
        db,
        ikeja,
        org.organisationId,
        'summary',
        NOV,
      );
      assert.equal(summary.branchName, 'Ikeja');
      assert.equal(summary.totalMinor, '500000');
      assert.deepEqual(
        summary.gifts.map((gift) => gift.reference),
        [gifts.tithe.reference],
      );
      assert.deepEqual(summary.byBranch, [
        { name: 'Ikeja', count: 1, totalMinor: '500000' },
      ]);
      const branch = await givingReport(
        db,
        ikeja,
        org.organisationId,
        'branch',
        NOV,
      );
      assert.deepEqual(branch.byBranch, [
        { name: 'Ikeja', count: 1, totalMinor: '500000' },
      ]);
      assert.equal(
        await codeOf(
          givingReport(db, ikeja, org.organisationId, 'summary', {
            ...NOV,
            branchId: org.branches.lekki,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // HQ can ask for one branch.
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      const lekki = await givingReport(db, hq, org.organisationId, 'summary', {
        ...NOV,
        branchId: org.branches.lekki,
      });
      assert.equal(lekki.branchName, 'Lekki');
      assert.equal(lekki.totalMinor, '2500000');
    },
  );

  await t.test(
    'Pro only; branch needs branches in force; Viewer and Finance get reports; audit',
    async () => {
      await database.fresh();
      const { org } = await seedChurch(pool, 'free');
      assert.equal(
        await codeOf(
          givingReport(db, org.ownerId, org.organisationId, 'summary', NOV),
        ),
        'GIVING_PRO_REQUIRED',
      );
      await pool.query(
        `UPDATE giving_organisations SET plan = 'pro', branches_on = false WHERE id = $1`,
        [org.organisationId],
      );
      assert.equal(
        await codeOf(
          givingReport(db, org.ownerId, org.organisationId, 'branch', NOV),
        ),
        'GIVING_PRO_REQUIRED',
      );
      const offSummary = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'summary',
        NOV,
      );
      assert.equal(offSummary.byBranch, null);
      for (const role of ['viewer', 'finance']) {
        const userId = await seedAdmin(pool, org.organisationId, role);
        const report = await givingReport(
          db,
          userId,
          org.organisationId,
          'category',
          NOV,
        );
        assert.equal(report.count, 3, role);
      }
      // A stranger reads like an unknown organisation.
      const stranger = await seedAdmin(
        pool,
        (await seedOrganisation(pool)).organisationId,
        'hq_admin',
      );
      assert.equal(
        await codeOf(
          givingReport(db, stranger, org.organisationId, 'summary', NOV),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // A period that runs backwards, or over Pro's three years, is refused.
      assert.equal(
        await codeOf(
          givingReport(db, org.ownerId, org.organisationId, 'summary', {
            from: '2026-11-30',
            to: '2026-11-01',
          }),
        ),
        'INVALID_INPUT',
      );
      const audit = await pool.query(
        `SELECT action, subject_id FROM giving_audit_events
          WHERE organisation_id = $1 AND action = 'export.report' ORDER BY created_at`,
        [org.organisationId],
      );
      assert.deepEqual(
        audit.rows.map((row) => row.subject_id),
        ['summary', 'category', 'category'],
      );
    },
  );

  // Task 16: the Pro settlement report. A direct organisation with ₦100,000 and ₦50,000 gifts and
  // a ₦20,000 You collect gift still held (3%), a ₦60,000 withdrawal paid and a ₦10,000 one asked.
  const NAIRA = 100n;
  const FEE = 5_000n;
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
  const lagosDay = (offsetDays) =>
    new Date(Date.now() + 3_600_000 + offsetDays * 86_400_000)
      .toISOString()
      .slice(0, 10);

  async function settlementStory() {
    await database.fresh();
    const org = await seedOrganisation(pool, { plan: 'pro', route: 'direct' });
    await seedOrganisationBank(pool, org.organisationId);
    const base = Date.now() - 3_600_000;
    for (const [i, [naira, route]] of [
      [100_000, 'direct'],
      [50_000, 'direct'],
      [20_000, 'collect'],
    ].entries()) {
      const amountMinor = BigInt(naira) * NAIRA;
      const feeMinor = (amountMinor * 3n) / 100n;
      const { giftId } = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        amountMinor,
        createdAt: new Date(base + i * 60_000),
      });
      await pool.query(
        `UPDATE giving_gifts SET route = $2, fee_bps = 300, fee_minor = $3,
                organisation_minor = $4, charge_reference = 'ch_' || id::text WHERE id = $1`,
        [giftId, route, String(feeMinor), String(amountMinor - feeMinor)],
      );
      await db.transaction((tx) =>
        bookGiftPayment(
          tx,
          {
            id: giftId,
            organisationId: org.organisationId,
            route,
            amountMinor,
            currency: 'NGN',
            feeMinor,
            organisationMinor: amountMinor - feeMinor,
          },
          0n,
        ),
      );
    }
    const withdraw = (naira) =>
      requestOrganisationWithdrawal(db, {
        providers: { active: pretend(), withdrawOnly: [] },
        idempotencyKey: randomUUID(),
        organisationId: org.organisationId,
        userId: org.ownerId,
        amountMinor: BigInt(naira) * NAIRA,
      });
    const first = await withdraw(60_000);
    await recordPayoutOutcome(db, {
      payoutId: first.payoutId,
      provider: 'mock',
      providerEventId: `evt_${randomUUID()}`,
      providerReference: `mock_out_${randomUUID()}`,
      outcome: 'paid',
      signatureVerified: true,
      payload: {},
    });
    await withdraw(10_000);
    return org;
  }

  await t.test(
    'the list and the report show the fee the organisation paid, not the fee asked',
    async () => {
      const org = await settlementStory();
      const ask = (naira) =>
        requestOrganisationWithdrawal(db, {
          providers: { active: pretend(), withdrawOnly: [] },
          idempotencyKey: randomUUID(),
          organisationId: org.organisationId,
          userId: org.ownerId,
          amountMinor: BigInt(naira) * NAIRA,
        });
      const settle = (payoutId, outcome, extra = {}) =>
        recordPayoutOutcome(db, {
          payoutId,
          provider: 'mock',
          providerEventId: `evt_${randomUUID()}`,
          providerReference: `mock_out_${randomUUID()}`,
          outcome,
          signatureVerified: true,
          payload: {},
          ...extra,
        });
      const failed = await ask(3_000);
      await settle(failed.payoutId, 'failed');
      const dearer = await ask(5_000);
      await settle(dearer.payoutId, 'paid', { actualFeeMinor: 7_500n });
      const list = await listOrganisationWithdrawals(db, {
        userId: org.ownerId,
        organisationId: org.organisationId,
      });
      const report = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'settlement',
        { from: lagosDay(-1), to: lagosDay(0) },
      );
      assert.equal(list.rows.length, 4);
      // Made within moments of each other, yet each is known by its own reference.
      assert.equal(new Set(list.rows.map((r) => r.reference)).size, 4);
      // A failed withdrawal paid nothing.
      assert.equal(list.rows[1].status, 'failed');
      assert.equal(list.rows[1].feeMinor, '0');
      // The paid one lists what the partner actually charged.
      assert.equal(list.rows[0].feeMinor, '7500');
      assert.equal(list.rows[0].status, 'paid');
      // One that is still on its way lists the ₦50 it asked for; the paid ₦60,000 one, its ₦50.
      assert.deepEqual([...list.rows].map((r) => r.feeMinor).sort(), [
        '0',
        '5000',
        '5000',
        '7500',
      ]);
      // The list and the report agree, withdrawal by withdrawal (the list is newest first).
      assert.deepEqual(
        report.settlement.withdrawals.map((w) => w.feeMinor),
        [...list.rows].reverse().map((r) => r.feeMinor),
      );
    },
  );

  await t.test(
    'the settlement report lists the period’s withdrawals and adds up',
    async () => {
      const org = await settlementStory();
      const period = { from: lagosDay(-1), to: lagosDay(0) };
      const report = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'settlement',
        period,
      );
      const s = report.settlement;
      assert.equal(report.kind, 'settlement');
      assert.equal(s.givenMinor, String(170_000n * NAIRA));
      assert.equal(s.giftFeesMinor, String(5_100n * NAIRA));
      // One ₦50 on the paid withdrawal and one on the one on its way.
      assert.equal(s.withdrawalFeesMinor, String(2n * FEE));
      assert.equal(s.paidOutMinor, String(60_000n * NAIRA - FEE));
      assert.deepEqual(s.pending, {
        heldMinor: String(19_400n * NAIRA),
        inAccountMinor: String(75_500n * NAIRA),
        inWithdrawalMinor: String(10_000n * NAIRA - FEE),
      });
      // Given − fees = paid out + everything still pending: nothing is lost between the lines.
      assert.equal(
        BigInt(s.givenMinor) -
          BigInt(s.giftFeesMinor) -
          BigInt(s.withdrawalFeesMinor),
        BigInt(s.paidOutMinor) +
          BigInt(s.pending.heldMinor) +
          BigInt(s.pending.inAccountMinor) +
          BigInt(s.pending.inWithdrawalMinor),
      );
      // One row per withdrawal, oldest first.
      assert.equal(s.withdrawals.length, 2);
      const [paid, onTheWay] = s.withdrawals;
      assert.match(paid.reference, /^TMW-[0-9A-F]{4}-[0-9A-F]{4}$/);
      assert.equal(paid.amountMinor, String(60_000n * NAIRA - FEE));
      assert.equal(paid.feeMinor, String(FEE));
      assert.equal(paid.status, 'paid');
      assert.match(paid.asked, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
      assert.match(paid.paid, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
      assert.equal(onTheWay.amountMinor, String(10_000n * NAIRA - FEE));
      assert.equal(onTheWay.status, 'on_the_way');
      assert.equal(onTheWay.paid, null);
      // The same rules as the Settlement view: today's report closes where the view stands.
      const view = await organisationSettlement(db, {
        organisationId: org.organisationId,
        seat: await givingSeatOf(db, org.ownerId, org.organisationId),
      });
      const now = await settlementAsOf(db, {
        organisationId: org.organisationId,
        asOf: new Date(Date.now() + 60_000),
      });
      assert.deepEqual(now, view.totals);
      // A day before anything happened: all zero, no withdrawals.
      const before = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'settlement',
        { from: lagosDay(-5), to: lagosDay(-4) },
      );
      assert.equal(before.settlement.givenMinor, '0');
      assert.equal(before.settlement.paidOutMinor, '0');
      assert.deepEqual(before.settlement.pending, {
        heldMinor: '0',
        inAccountMinor: '0',
        inWithdrawalMinor: '0',
      });
      assert.deepEqual(before.settlement.withdrawals, []);
      // The other kinds carry no settlement.
      const summary = await givingReport(
        db,
        org.ownerId,
        org.organisationId,
        'summary',
        period,
      );
      assert.equal(summary.settlement, null);
    },
  );

  await t.test('a Free organisation can’t get it', async () => {
    await database.fresh();
    const org = await seedOrganisation(pool, { plan: 'free' });
    assert.equal(
      await codeOf(
        givingReport(db, org.ownerId, org.organisationId, 'settlement', NOV),
      ),
      'GIVING_PRO_REQUIRED',
    );
  });

  await t.test('a branch admin or a Viewer can’t get it', async () => {
    await database.fresh();
    const { org } = await seedChurch(pool);
    const branchAdmin = await seedAdmin(
      pool,
      org.organisationId,
      'branch_admin',
      org.branches.ikeja,
    );
    const viewer = await seedAdmin(pool, org.organisationId, 'viewer');
    for (const userId of [branchAdmin, viewer])
      assert.equal(
        await codeOf(
          givingReport(db, userId, org.organisationId, 'settlement', NOV),
        ),
        'GIVING_SETTLEMENT_NOT_ALLOWED',
      );
    for (const role of ['hq_admin', 'finance']) {
      const userId = await seedAdmin(pool, org.organisationId, role);
      const report = await givingReport(
        db,
        userId,
        org.organisationId,
        'settlement',
        NOV,
      );
      assert.equal(report.settlement.givenMinor, '0', role);
    }
  });

  // Fix round 1: periods with an opening, a withdrawal paid inside a period it wasn't asked in, and
  // payouts on their way at a period's end that failed afterwards. All times are Lagos days from
  // today: gift A day -3; W1 asked day -2, paid day 0; W2 and W3 asked day -1, failed day 0.
  const lagosMidnight = (offset) =>
    new Date(
      Date.parse(`${lagosDay(0)}T00:00:00Z`) - 3_600_000 + offset * 86_400_000,
    );
  const atDay = (offset, hour) =>
    new Date(lagosMidnight(offset).getTime() + hour * 3_600_000);

  // Append-only tables: the test moves a row's time with the triggers off, in its own transaction.
  const backdate = async (text, params) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      const result = await client.query(text, params);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };

  async function openingStory() {
    await database.fresh();
    const org = await seedOrganisation(pool, { plan: 'pro', route: 'direct' });
    await seedOrganisationBank(pool, org.organisationId);
    const gifts = [];
    for (const [naira, when] of [
      [100_000, atDay(-3, 10)],
      [50_000, atDay(0, 9)],
    ]) {
      const amountMinor = BigInt(naira) * NAIRA;
      const feeMinor = (amountMinor * 3n) / 100n;
      const { giftId } = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        amountMinor,
        createdAt: when,
      });
      await pool.query(
        `UPDATE giving_gifts SET route = 'direct', fee_bps = 300, fee_minor = $2,
                organisation_minor = $3, charge_reference = 'ch_' || id::text WHERE id = $1`,
        [giftId, String(feeMinor), String(amountMinor - feeMinor)],
      );
      await db.transaction((tx) =>
        bookGiftPayment(
          tx,
          {
            id: giftId,
            organisationId: org.organisationId,
            route: 'direct',
            amountMinor,
            currency: 'NGN',
            feeMinor,
            organisationMinor: amountMinor - feeMinor,
          },
          0n,
        ),
      );
      await backdate(
        `UPDATE ledger_entries SET created_at = $2
          WHERE transaction_id IN (SELECT id FROM ledger_transactions WHERE gift_id = $1)`,
        [giftId, when],
      );
      gifts.push(giftId);
    }
    const withdraw = (naira) =>
      requestOrganisationWithdrawal(db, {
        providers: { active: pretend(), withdrawOnly: [] },
        idempotencyKey: randomUUID(),
        organisationId: org.organisationId,
        userId: org.ownerId,
        amountMinor: BigInt(naira) * NAIRA,
      });
    const outcome = (payoutId, kind) =>
      recordPayoutOutcome(db, {
        payoutId,
        provider: 'mock',
        providerEventId: `evt_${randomUUID()}`,
        providerReference: `mock_out_${randomUUID()}`,
        outcome: kind,
        signatureVerified: true,
        payload: {},
      });
    const w1 = await withdraw(60_000);
    await outcome(w1.payoutId, 'paid');
    await pool.query(
      `UPDATE payouts SET created_at = $2, paid_at = $3 WHERE id = $1`,
      [w1.payoutId, atDay(-2, 10), atDay(0, 10)],
    );
    await backdate(
      `UPDATE ledger_entries SET created_at = $2
        WHERE transaction_id IN (SELECT id FROM ledger_transactions WHERE payout_id = $1)`,
      [w1.payoutId, atDay(0, 10)],
    );
    for (const [naira, asked, failed] of [
      [10_000, atDay(-1, 10), atDay(0, 8)],
      [5_000, atDay(-1, 12), atDay(0, 12)],
    ]) {
      const w = await withdraw(naira);
      await outcome(w.payoutId, 'failed');
      await pool.query(`UPDATE payouts SET created_at = $2 WHERE id = $1`, [
        w.payoutId,
        asked,
      ]);
      const moved = await backdate(
        `UPDATE status_transitions SET created_at = $2
          WHERE entity_type = 'payout' AND entity_id = $1 AND to_status = 'FAILED'`,
        [w.payoutId, failed],
      );
      assert.equal(moved.rowCount, 1, 'the failure leaves a time');
    }
    return org;
  }
  const naira = (n) => String(BigInt(n) * NAIRA);
  const askFor = (org, from, to) =>
    givingReport(db, org.ownerId, org.organisationId, 'settlement', {
      from: lagosDay(from),
      to: lagosDay(to),
    });

  await t.test(
    'a period with an opening: exact figures, opening and closing Pending, a failure after the end',
    async () => {
      const org = await openingStory();
      // Day -1: opens with gift A given and W1 (asked day -2) on its way; closes with W2 and W3
      // on their way too, though both fail on day 0.
      const a = (await askFor(org, -1, -1)).settlement;
      assert.equal(a.givenMinor, '0');
      assert.equal(a.giftFeesMinor, '0');
      assert.equal(a.withdrawalFeesMinor, naira(100));
      assert.equal(a.paidOutMinor, '0');
      assert.deepEqual(a.openingPending, {
        heldMinor: '0',
        inAccountMinor: naira(37_000),
        inWithdrawalMinor: naira(59_950),
      });
      assert.deepEqual(a.pending, {
        heldMinor: '0',
        inAccountMinor: naira(22_000),
        inWithdrawalMinor: naira(74_850),
      });
      assert.deepEqual(
        a.withdrawals.map((row) => row.status),
        ['failed', 'failed'],
        'W2 and W3 are listed by the day asked; they failed since',
      );
      assert.equal(a.withdrawals.length, 2);
      // Day 0: gift B, W1 paid (asked before the period), W2 and W3's fees come back.
      const b = (await askFor(org, 0, 0)).settlement;
      assert.equal(b.givenMinor, naira(50_000));
      assert.equal(b.giftFeesMinor, naira(1_500));
      assert.equal(b.withdrawalFeesMinor, `-${naira(100)}`);
      assert.equal(b.paidOutMinor, naira(59_950));
      assert.deepEqual(b.openingPending, a.pending);
      assert.deepEqual(b.pending, {
        heldMinor: '0',
        inAccountMinor: naira(85_500),
        inWithdrawalMinor: '0',
      });
      // W1 was paid and W2 and W3 failed in the period, so all three move its figures and are
      // listed, though they were asked on earlier days.
      assert.deepEqual(
        b.withdrawals.map((row) => row.status),
        ['paid', 'failed', 'failed'],
      );
      assert.equal(b.withdrawals[0].feeMinor, naira(50));
      assert.equal(b.withdrawals[1].feeMinor, '0');
      // Each period: Given less fees = Paid out plus the change in Pending.
      for (const s of [a, b]) {
        const total = (p) =>
          BigInt(p.heldMinor) +
          BigInt(p.inAccountMinor) +
          BigInt(p.inWithdrawalMinor);
        assert.equal(
          BigInt(s.givenMinor) -
            BigInt(s.giftFeesMinor) -
            BigInt(s.withdrawalFeesMinor),
          BigInt(s.paidOutMinor) + total(s.pending) - total(s.openingPending),
        );
      }
      // Day -3 alone, a past period: gift A in, nothing else yet.
      const early = (await askFor(org, -3, -3)).settlement;
      assert.equal(early.givenMinor, naira(100_000));
      assert.deepEqual(early.openingPending, {
        heldMinor: '0',
        inAccountMinor: '0',
        inWithdrawalMinor: '0',
      });
      assert.deepEqual(early.pending, {
        heldMinor: '0',
        inAccountMinor: naira(97_000),
        inWithdrawalMinor: '0',
      });
    },
  );

  await t.test(
    'a payout paid and then reversed counts as paid between the two, and not after',
    async () => {
      const org = await openingStory();
      const [w1] = (
        await pool.query(
          `SELECT id FROM payouts WHERE organisation_id = $1 AND status = 'PAID'`,
          [org.organisationId],
        )
      ).rows;
      // Paid day 0 at 10:00 (the story), reversed day 0 at 20:00. No code path reverses a payout
      // yet, so the status and its transition are set directly.
      await backdate(`UPDATE payouts SET status = 'REVERSED' WHERE id = $1`, [
        w1.id,
      ]);
      await backdate(
        `INSERT INTO status_transitions (id, entity_type, entity_id, from_status, to_status, cause, created_at)
         VALUES (gen_random_uuid(), 'payout', $1, 'PAID', 'REVERSED', 'staff', $2)`,
        [w1.id, atDay(0, 20)],
      );
      const at = (when) =>
        settlementAsOf(db, { organisationId: org.organisationId, asOf: when });
      const before = await at(atDay(0, 9));
      assert.equal(before.paidOutMinor, 0n);
      // W1 (59,950) and W3 (4,950, failing at 12:00) are on their way; W2 failed at 08:00.
      assert.equal(before.pending.inWithdrawalMinor, 64_900n * NAIRA);
      const between = await at(atDay(0, 15));
      assert.equal(between.paidOutMinor, 59_950n * NAIRA, 'paid by then');
      assert.equal(
        between.pending.inWithdrawalMinor,
        0n,
        'no longer on its way',
      );
      assert.equal(between.withdrawalFeesMinor, FEE);
      const after = await at(atDay(0, 21));
      assert.equal(after.paidOutMinor, 0n, 'reversed: the money came back');
      assert.equal(after.pending.inWithdrawalMinor, 0n);
      assert.equal(after.withdrawalFeesMinor, 0n);
      // All time keeps the Settlement view's rule: a reversed payout is not paid out.
      const now = await at(null);
      assert.equal(now.paidOutMinor, 0n);
    },
  );
});
