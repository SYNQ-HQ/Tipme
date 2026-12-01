import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  givingReport,
  givingReportContacts,
  mailSealing,
  sealSecret,
} from '../../dist/index.js';
import { seedAdmin, seedGift, seedOrganisation } from './giving-fixtures.mjs';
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
});
