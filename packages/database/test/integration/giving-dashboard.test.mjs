import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  exportGiftsCsv,
  giftDetail,
  givingOverview,
  listGifts,
  listGivingAudit,
  mailSealing,
  sealSecret,
} from '../../dist/index.js';
import { seedAdmin, seedGift, seedOrganisation } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 11 (spec §6.5, §8): the organisation's money views. Successful gifts only in
// totals; a branch admin sees their branch alone; an unshared email is in no answer or export.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NOV = { from: '2026-11-01', to: '2026-11-30' };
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

test('giving dashboard', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;

  await t.test(
    'overview totals count successful gifts only; the failed one is listed, not totalled',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      const tithe = org.categories.tithe;
      for (const [day, amount] of [
        [3, 500_000n],
        [4, 1_000_000n],
        [4, 1_500_000n],
      ])
        await seedGift(pool, {
          organisationId: org.organisationId,
          categoryId: tithe,
          amountMinor: amount,
          createdAt: at(day),
        });
      const failed = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.offering,
        status: 'failed',
        amountMinor: 9_900_000n,
        createdAt: at(5),
      });
      const overview = await givingOverview(
        db,
        org.ownerId,
        org.organisationId,
        NOV,
      );
      // Kobo as integer strings (contracts never carry floats or bigints): 3000000n is ₦30,000.
      assert.equal(BigInt(overview.totalMinor), 3_000_000n);
      assert.equal(overview.count, 3);
      assert.equal(BigInt(overview.averageMinor), 1_000_000n);
      assert.equal(overview.trend.length, 30);
      assert.deepEqual(
        overview.trend.filter((day) => day.totalMinor !== '0'),
        [
          { day: '2026-11-03', totalMinor: '500000' },
          { day: '2026-11-04', totalMinor: '2500000' },
        ],
      );
      assert.deepEqual(overview.byCategory, [
        {
          categoryId: tithe,
          name: 'Tithe',
          totalMinor: '3000000',
          count: 3,
        },
      ]);
      assert.deepEqual(overview.bySource, {
        qr: { count: 0, totalMinor: '0' },
        link: { count: 3, totalMinor: '3000000' },
      });
      // Free: no branch breakdown, no how-people-paid.
      assert.equal(overview.byBranch, null);
      assert.equal(overview.byMethod, null);
      assert.equal(overview.recent.length, 3);
      assert.ok(overview.recent.every((row) => row.status === 'successful'));

      const list = await listGifts(db, org.ownerId, org.organisationId, {});
      assert.equal(list.rows.length, 4);
      const row = list.rows.find((gift) => gift.id === failed.giftId);
      assert.equal(row.status, 'failed');
      assert.equal(row.amountMinor, '9900000');
      // Newest first.
      assert.equal(list.rows[0].id, failed.giftId);
    },
  );

  await t.test(
    'a gift made at 23:30 UTC counts on the next Lagos day',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        createdAt: new Date('2026-11-30T23:30:00Z'),
      });
      const november = await givingOverview(
        db,
        org.ownerId,
        org.organisationId,
        NOV,
      );
      assert.equal(november.count, 0);
      const december = await givingOverview(
        db,
        org.ownerId,
        org.organisationId,
        {
          from: '2026-12-01',
          to: '2026-12-01',
        },
      );
      assert.equal(december.count, 1);
      assert.deepEqual(december.trend, [
        { day: '2026-12-01', totalMinor: '500000' },
      ]);
    },
  );

  await t.test(
    'a branch admin at Ikeja sees only Ikeja; HQ sees byBranch and byMethod on Pro',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool, {
        plan: 'pro',
        branchesOn: true,
        branches: [
          { slug: 'ikeja', name: 'Ikeja' },
          { slug: 'lekki', name: 'Lekki' },
        ],
      });
      const { ikeja, lekki } = org.branches;
      const branchAdmin = await seedAdmin(
        pool,
        org.organisationId,
        'branch_admin',
        ikeja,
      );
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      const ikejaGift = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        branchId: ikeja,
        amountMinor: 200_000n,
        method: 'bank_transfer',
        source: 'qr',
        createdAt: at(10),
      });
      const lekkiGift = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        branchId: lekki,
        amountMinor: 700_000n,
        createdAt: at(11),
      });

      const mine = await givingOverview(
        db,
        branchAdmin,
        org.organisationId,
        NOV,
      );
      assert.equal(mine.totalMinor, '200000');
      assert.equal(mine.count, 1);
      assert.equal(mine.byBranch, null);
      assert.deepEqual(
        mine.recent.map((row) => row.id),
        [ikejaGift.giftId],
      );
      // Asking for another branch is an unknown organisation's answer.
      assert.equal(
        await codeOf(
          givingOverview(db, branchAdmin, org.organisationId, {
            ...NOV,
            branchId: lekki,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const list = await listGifts(db, branchAdmin, org.organisationId, {});
      assert.deepEqual(
        list.rows.map((row) => row.id),
        [ikejaGift.giftId],
      );
      assert.equal(list.rows[0].branch, 'Ikeja');
      assert.equal(
        (
          await giftDetail(
            db,
            sealing,
            branchAdmin,
            org.organisationId,
            ikejaGift.giftId,
          )
        ).id,
        ikejaGift.giftId,
      );
      assert.equal(
        await codeOf(
          giftDetail(
            db,
            sealing,
            branchAdmin,
            org.organisationId,
            lekkiGift.giftId,
          ),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const csv = await exportGiftsCsv(
        db,
        sealing,
        branchAdmin,
        org.organisationId,
        {},
      );
      assert.ok(csv.includes(ikejaGift.reference));
      assert.ok(!csv.includes(lekkiGift.reference));

      const all = await givingOverview(db, hq, org.organisationId, NOV);
      assert.equal(all.totalMinor, '900000');
      assert.deepEqual(all.byBranch, [
        { branchId: lekki, name: 'Lekki', totalMinor: '700000', count: 1 },
        { branchId: ikeja, name: 'Ikeja', totalMinor: '200000', count: 1 },
      ]);
      assert.deepEqual(all.byMethod, {
        card: { count: 1, totalMinor: '700000' },
        bank_transfer: { count: 1, totalMinor: '200000' },
      });
      assert.deepEqual(all.bySource, {
        qr: { count: 1, totalMinor: '200000' },
        link: { count: 1, totalMinor: '700000' },
      });
      // HQ may narrow to one branch.
      const narrowed = await givingOverview(db, hq, org.organisationId, {
        ...NOV,
        branchId: lekki,
      });
      assert.equal(narrowed.totalMinor, '700000');
    },
  );

  await t.test(
    'an unshared email is in no organisation answer or export',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      const email = 'giver.example@example.com';
      const hidden = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        receiptEmailSealed: sealSecret(sealing.key, email),
        receiptEmailHint: 'g***@example.com',
        shareContact: false,
        createdAt: at(6),
      });
      const answers = [
        await givingOverview(db, org.ownerId, org.organisationId, NOV),
        await listGifts(db, org.ownerId, org.organisationId, {}),
        await giftDetail(
          db,
          sealing,
          org.ownerId,
          org.organisationId,
          hidden.giftId,
        ),
      ];
      const detail = answers[2];
      assert.equal(detail.contact, null);
      for (const answer of answers) {
        const text = JSON.stringify(answer);
        assert.ok(!text.includes(email), 'the email');
        assert.ok(!text.includes('g***@example.com'), 'the hint');
      }
      const csv = await exportGiftsCsv(
        db,
        sealing,
        org.ownerId,
        org.organisationId,
        {},
      );
      assert.ok(!csv.includes(email));
      const [header, line] = csv.trim().split('\r\n');
      assert.equal(
        header,
        'time,reference,category,branch,amount,status,name,contact',
      );
      assert.equal(line.split(',')[7], '');

      // Shared: it appears in detail and CSV.
      const shared = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        receiptEmailSealed: sealSecret(sealing.key, email),
        shareContact: true,
        createdAt: at(7),
      });
      assert.equal(
        (
          await giftDetail(
            db,
            sealing,
            org.ownerId,
            org.organisationId,
            shared.giftId,
          )
        ).contact,
        email,
      );
      const sharedCsv = await exportGiftsCsv(
        db,
        sealing,
        org.ownerId,
        org.organisationId,
        {},
      );
      const sharedLine = sharedCsv
        .trim()
        .split('\r\n')
        .find((row) => row.includes(shared.reference));
      assert.equal(sharedLine.split(',')[7], email);
    },
  );

  await t.test(
    'giver is Guest with no name; the CSV name cell is empty then',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      const guest = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.offering,
        createdAt: at(8, 9),
      });
      const named = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.offering,
        giverName: 'Example Giver',
        note: 'For the choir',
        createdAt: at(8, 10),
      });
      const list = await listGifts(db, org.ownerId, org.organisationId, {});
      assert.equal(
        list.rows.find((row) => row.id === guest.giftId).giver,
        'Guest',
      );
      assert.equal(
        list.rows.find((row) => row.id === named.giftId).giver,
        'Example Giver',
      );
      const csv = await exportGiftsCsv(
        db,
        sealing,
        org.ownerId,
        org.organisationId,
        {},
      );
      const lines = csv.trim().split('\r\n');
      const guestCells = lines
        .find((row) => row.includes(guest.reference))
        .split(',');
      assert.equal(guestCells[6], '');
      assert.equal(guestCells[0], '2026-11-08 10:00');
      assert.equal(guestCells[2], 'Offering');
      assert.equal(guestCells[4], '5000.00');
      assert.equal(guestCells[5], 'Successful');
      assert.equal(
        lines.find((row) => row.includes(named.reference)).split(',')[6],
        'Example Giver',
      );
      const detail = await giftDetail(
        db,
        sealing,
        org.ownerId,
        org.organisationId,
        named.giftId,
      );
      assert.equal(detail.giver, 'Example Giver');
      assert.equal(detail.note, 'For the choir');
      assert.equal(detail.method, 'card');
      assert.equal(detail.source, 'link');
      assert.equal(detail.timeline.received, at(8, 10).toISOString());
      assert.equal(
        detail.timeline.verified,
        new Date(at(8, 10).getTime() + 60_000).toISOString(),
      );
    },
  );

  await t.test('the fee per gift is in the gift detail', async () => {
    await database.fresh();
    const org = await seedOrganisation(pool);
    // ₦100,000 on Free: TipMe's 3% is ₦3,000; the organisation's ₦97,000. Not yet paid out.
    const { giftId } = await seedGift(pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      amountMinor: 10_000_000n,
      createdAt: at(9),
    });
    await pool.query(
      `UPDATE giving_gifts SET fee_bps = 300, fee_minor = 300000, organisation_minor = 9700000
        WHERE id = $1`,
      [giftId],
    );
    const detail = await giftDetail(
      db,
      sealing,
      org.ownerId,
      org.organisationId,
      giftId,
    );
    assert.deepEqual(detail.settlement, {
      feeMinor: '300000',
      organisationMinor: '9700000',
      paidOutAt: null,
      paidOutTo: null,
    });
  });

  await t.test(
    'the CSV writes export.csv to the audit log; the audit lists it',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      const now = new Date('2026-11-27T12:00:00Z');
      await exportGiftsCsv(
        db,
        sealing,
        org.ownerId,
        org.organisationId,
        {},
        now,
      );
      const audit = await listGivingAudit(db, org.ownerId, org.organisationId);
      assert.equal(audit.rows.length, 1);
      assert.equal(audit.rows[0].action, 'export.csv');
      assert.equal(audit.rows[0].at, now.toISOString());
      assert.equal(audit.rows[0].you, true);
      assert.equal(audit.next, null);
    },
  );

  await t.test(
    'Free over 92 days is GIVING_PRO_REQUIRED; Viewer may not export',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      // 93 Lagos days, both ends included.
      assert.equal(
        await codeOf(
          givingOverview(db, org.ownerId, org.organisationId, {
            from: '2026-08-01',
            to: '2026-11-01',
          }),
        ),
        'GIVING_PRO_REQUIRED',
      );
      assert.equal(
        await codeOf(
          givingOverview(db, org.ownerId, org.organisationId, {
            from: '2026-08-02',
            to: '2026-11-01',
          }),
        ),
        'resolved',
      );
      assert.equal(
        await codeOf(
          givingOverview(db, org.ownerId, org.organisationId, {
            from: '2026-11-02',
            to: '2026-11-01',
          }),
        ),
        'INVALID_INPUT',
      );
      const viewer = await seedAdmin(pool, org.organisationId, 'viewer');
      assert.equal(
        await codeOf(
          exportGiftsCsv(db, sealing, viewer, org.organisationId, {}),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // A viewer still reads the gifts.
      assert.equal(
        await codeOf(listGifts(db, viewer, org.organisationId, {})),
        'resolved',
      );
    },
  );

  await t.test(
    'final review A (M3): a shared contact in gift detail needs export, as the CSV does',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool, {
        plan: 'pro',
        branchesOn: true,
        branches: [{ slug: 'ikeja', name: 'Ikeja' }],
      });
      const email = 'giver.example@example.com';
      const shared = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.tithe,
        branchId: org.branches.ikeja,
        receiptEmailSealed: sealSecret(sealing.key, email),
        receiptEmailHint: 'g***@example.com',
        shareContact: true,
        createdAt: at(8),
      });
      const detailFor = (userId) =>
        giftDetail(db, sealing, userId, org.organisationId, shared.giftId);
      // A Viewer reads the gift, but not the email: one gift at a time would be an export.
      const viewer = await seedAdmin(pool, org.organisationId, 'viewer');
      const seen = await detailFor(viewer);
      assert.equal(seen.id, shared.giftId);
      assert.equal(seen.contact, null);
      assert.equal(seen.contactVisible, false);
      assert.ok(!JSON.stringify(seen).includes(email));
      assert.ok(!JSON.stringify(seen).includes('g***@example.com'));
      // Every role that may export sees it: owner, HQ, Finance, and the branch's own admin.
      const finance = await seedAdmin(pool, org.organisationId, 'finance');
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      const branchAdmin = await seedAdmin(
        pool,
        org.organisationId,
        'branch_admin',
        org.branches.ikeja,
      );
      for (const userId of [org.ownerId, hq, finance, branchAdmin]) {
        const detail = await detailFor(userId);
        assert.equal(detail.contact, email, userId);
        assert.equal(detail.contactVisible, true, userId);
      }
    },
  );

  await t.test('filters and keyset paging', async () => {
    await database.fresh();
    const org = await seedOrganisation(pool);
    const ids = [];
    for (let i = 1; i <= 5; i += 1)
      ids.push(
        (
          await seedGift(pool, {
            organisationId: org.organisationId,
            categoryId: i % 2 ? org.categories.tithe : org.categories.welfare,
            status: i === 5 ? 'pending' : 'successful',
            createdAt: at(i),
          })
        ).giftId,
      );
    const first = await listGifts(db, org.ownerId, org.organisationId, {
      limit: 2,
    });
    assert.deepEqual(
      first.rows.map((row) => row.id),
      [ids[4], ids[3]],
    );
    const second = await listGifts(db, org.ownerId, org.organisationId, {
      limit: 2,
      cursor: first.next,
    });
    assert.deepEqual(
      second.rows.map((row) => row.id),
      [ids[2], ids[1]],
    );
    const last = await listGifts(db, org.ownerId, org.organisationId, {
      limit: 2,
      cursor: second.next,
    });
    assert.deepEqual(
      last.rows.map((row) => row.id),
      [ids[0]],
    );
    assert.equal(last.next, null);

    const welfare = await listGifts(db, org.ownerId, org.organisationId, {
      categoryId: org.categories.welfare,
    });
    assert.deepEqual(
      welfare.rows.map((row) => row.id),
      [ids[3], ids[1]],
    );
    const pending = await listGifts(db, org.ownerId, org.organisationId, {
      status: 'pending',
    });
    assert.deepEqual(
      pending.rows.map((row) => row.id),
      [ids[4]],
    );
    const dated = await listGifts(db, org.ownerId, org.organisationId, {
      from: '2026-11-02',
      to: '2026-11-03',
    });
    assert.deepEqual(
      dated.rows.map((row) => row.id),
      [ids[2], ids[1]],
    );
    const reference = (
      await pool.query(`SELECT reference FROM giving_gifts WHERE id = $1`, [
        ids[0],
      ])
    ).rows[0].reference;
    const found = await listGifts(db, org.ownerId, org.organisationId, {
      q: reference.toLowerCase(),
    });
    assert.deepEqual(
      found.rows.map((row) => row.id),
      [ids[0]],
    );
    // Another organisation's gift id as a cursor or a detail: unknown.
    const other = await seedOrganisation(pool);
    assert.equal(
      await codeOf(
        giftDetail(db, sealing, other.ownerId, other.organisationId, ids[0]),
      ),
      'NOT_A_GIVING_ADMIN',
    );
    assert.equal(
      await codeOf(
        giftDetail(db, sealing, org.ownerId, org.organisationId, randomUUID()),
      ),
      'NOT_A_GIVING_ADMIN',
    );
  });
});
