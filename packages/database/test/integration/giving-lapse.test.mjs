import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  acceptGivingInvitation,
  expireDuePeriods,
  givingAdminOf,
  inviteGivingAdmin,
  listGivingAdmins,
  removeGivingAdmin,
  givingLapseKeep,
  mailSealing,
  publicGivingPage,
  setLapseKeep,
  startOrganisationPaidPeriod,
} from '../../dist/index.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 14 (spec §7.1): when Giving Pro's grace ends, the organisation keeps 6
// organisation categories (the owner's choice, else the most gifts in the last 90 days) and 1 HQ
// admin (the owner's choice, else the longest-serving); branch-only categories are archived and
// every other admin, Finance, Viewer and branch admin loses access. Nothing is deleted, and
// renewing brings back exactly what the lapse marked.

const READY = {
  wired: { direct: true, collect: true },
  collectOn: true,
  providers: { direct: 'mock', collect: 'mock' },
};
const sealing = mailSealing(Buffer.alloc(32, 14));
const DAY = 86_400_000;
const MINUTE = 60_000;
const addMs = (date, ms) => new Date(date.getTime() + ms);

const codeOf = async (promise) => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error.code;
  }
};

// Gifts in the last 90 days per organisation category, by position: the brief's example.
const COUNTS = [9, 0, 5, 5, 1, 7, 3, 2];

test('When Giving Pro ends', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values = []) =>
    pool.query(text, values).then((result) => result.rows);

  const snapshot = async (organisationId) => ({
    categories: await q(
      `SELECT * FROM giving_categories WHERE organisation_id = $1 ORDER BY id`,
      [organisationId],
    ),
    admins: await q(
      `SELECT * FROM giving_admins WHERE organisation_id = $1 ORDER BY id`,
      [organisationId],
    ),
    branches: await q(
      `SELECT * FROM giving_branches WHERE organisation_id = $1 ORDER BY id`,
      [organisationId],
    ),
    slugs: await q(
      `SELECT * FROM giving_slugs WHERE organisation_id = $1 ORDER BY slug`,
      [organisationId],
    ),
    gifts: await q(
      `SELECT * FROM giving_gifts WHERE organisation_id = $1 ORDER BY id`,
      [organisationId],
    ),
    organisation: (
      await q(
        `SELECT slug, name, branches_on, studio_style, studio_accent, quick_picks_minor
           FROM giving_organisations WHERE id = $1`,
        [organisationId],
      )
    )[0],
  });

  const adminRow = async (organisationId, userId) =>
    (
      await q(
        `SELECT id, role, lapse_suspended_at FROM giving_admins
          WHERE organisation_id = $1 AND user_id = $2 AND removed_at IS NULL`,
        [organisationId, userId],
      )
    )[0];

  const activeOrgCategories = async (organisationId) =>
    (
      await q(
        `SELECT id FROM giving_categories
          WHERE organisation_id = $1 AND branch_id IS NULL AND NOT hidden
            AND archived_at IS NULL AND lapse_archived_at IS NULL
          ORDER BY position`,
        [organisationId],
      )
    ).map((row) => row.id);

  /**
   * A Pro organisation (paid month started now, 14 days' grace) with 8 organisation categories,
   * 2 branches each with a branch-only category, and admins of every role. `at` is the moment the
   * grace ends, so gifts are dated against it.
   */
  async function seedPro() {
    const org = await seedOrganisation(pool, {
      branchesOn: true,
      branches: [
        { slug: 'ikeja', name: 'Ikeja' },
        { slug: 'lekki', name: 'Lekki' },
      ],
    });
    const { organisationId } = org;
    await q(
      `UPDATE giving_organisations SET studio_style = 'journal' WHERE id = $1`,
      [organisationId],
    );
    const ids = Object.values(org.categories);
    for (const [i, slug] of ['youth', 'missions'].entries()) {
      const id = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position)
         VALUES ($1, $2, $3, $4, 'heart', $5)`,
        [id, organisationId, slug, slug, 6 + i],
      );
      await q(
        `INSERT INTO giving_slugs (organisation_id, slug, category_id) VALUES ($1, $2, $3)`,
        [organisationId, slug, id],
      );
      ids.push(id);
    }
    const branchOnly = [];
    for (const [slug, branchId] of [
      ['ikeja-choir', org.branches.ikeja],
      ['lekki-choir', org.branches.lekki],
    ]) {
      const id = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, branch_id, slug, name, icon, position)
         VALUES ($1, $2, $3, $4, 'Choir', 'gift', 20)`,
        [id, organisationId, branchId, slug],
      );
      await q(
        `INSERT INTO giving_slugs (organisation_id, slug, category_id) VALUES ($1, $2, $3)`,
        [organisationId, slug, id],
      );
      branchOnly.push(id);
    }
    // Finance joined first, so "longest-serving" must mean the longest-serving HQ admin (G-R13).
    const finance = await seedAdmin(pool, organisationId, 'finance');
    const hqOld = await seedAdmin(pool, organisationId, 'hq_admin');
    const hqNew = await seedAdmin(pool, organisationId, 'hq_admin');
    const viewer = await seedAdmin(pool, organisationId, 'viewer');
    const branchAdmin = await seedAdmin(
      pool,
      organisationId,
      'branch_admin',
      org.branches.ikeja,
    );
    for (const [userId, at] of [
      [finance, '2026-01-01T00:00:00Z'],
      [hqOld, '2026-02-01T00:00:00Z'],
      [hqNew, '2026-03-01T00:00:00Z'],
      [viewer, '2026-01-15T00:00:00Z'],
      [branchAdmin, '2026-01-10T00:00:00Z'],
    ])
      await q(
        `UPDATE giving_admins SET created_at = $3 WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, userId, at],
      );

    const start = new Date();
    await db.transaction((tx) =>
      startOrganisationPaidPeriod(tx, {
        organisationId,
        purchaseId: randomUUID(),
        paidBy: 'card',
        amountMinor: 700_000n,
        now: start,
      }),
    );
    const [period] = await q(
      `SELECT ends_at, grace_ends_at FROM pro_periods WHERE organisation_id = $1`,
      [organisationId],
    );
    const at = period.grace_ends_at;
    for (const [i, count] of COUNTS.entries())
      for (let n = 0; n < count; n += 1)
        await seedGift(pool, {
          organisationId,
          categoryId: ids[i],
          createdAt: addMs(at, -10 * DAY - n * MINUTE),
        });
    // Outside the 90 days, or never successful: neither counts.
    for (let n = 0; n < 20; n += 1)
      await seedGift(pool, {
        organisationId,
        categoryId: ids[1],
        createdAt: addMs(at, -100 * DAY),
      });
    for (let n = 0; n < 20; n += 1)
      await seedGift(pool, {
        organisationId,
        categoryId: ids[4],
        status: 'failed',
        createdAt: addMs(at, -5 * DAY),
      });
    // A past gift at a branch: its branch and category stay on it.
    await seedGift(pool, {
      organisationId,
      categoryId: branchOnly[0],
      branchId: org.branches.ikeja,
      createdAt: addMs(at, -3 * DAY),
    });
    return {
      ...org,
      ids,
      branchOnly,
      users: { finance, hqOld, hqNew, viewer, branchAdmin },
      endsAt: period.ends_at,
      graceEndsAt: at,
    };
  }

  const sweep = (now, givingOn = true) =>
    expireDuePeriods(db, { now, sealing, givingOn });

  await t.test(
    'with no choice, the grace ends with the default 6 categories and the longest-serving HQ admin',
    async () => {
      await database.fresh();
      const org = await seedPro();
      const before = await snapshot(org.organisationId);

      // The 14-day grace: everything keeps working, nothing is marked.
      await sweep(addMs(org.endsAt, DAY));
      await sweep(addMs(org.graceEndsAt, -MINUTE));
      assert.deepEqual(await snapshot(org.organisationId), before);
      const inGrace = await givingAdminOf(
        db,
        org.users.branchAdmin,
        org.organisationId,
        { action: 'view_branch', branchId: org.branches.ikeja },
      );
      assert.equal(inGrace.plan, 'pro');

      const lapsedAt = addMs(org.graceEndsAt, MINUTE);
      const swept = await sweep(lapsedAt);
      assert.deepEqual(swept.organisationChanges, [
        {
          organisationId: org.organisationId,
          plan: 'free',
          slug: before.organisation.slug,
        },
      ]);

      // Counts 9, 7, 5, 5, 3, 2 stay (positions 0, 5, 2, 3, 6, 7).
      assert.deepEqual(
        new Set(await activeOrgCategories(org.organisationId)),
        new Set([0, 5, 2, 3, 6, 7].map((i) => org.ids[i])),
      );
      const archived = await q(
        `SELECT id, lapse_archived_at, archived_at FROM giving_categories
          WHERE organisation_id = $1 AND lapse_archived_at IS NOT NULL ORDER BY id`,
        [org.organisationId],
      );
      assert.deepEqual(
        new Set(archived.map((row) => row.id)),
        new Set([org.ids[1], org.ids[4], ...org.branchOnly]),
      );
      for (const row of archived) {
        assert.equal(row.lapse_archived_at.getTime(), lapsedAt.getTime());
        assert.equal(row.archived_at, null);
      }

      // One HQ admin kept: the longest-serving HQ admin, not the longest-serving admin (Finance).
      assert.equal(
        (await adminRow(org.organisationId, org.users.hqOld))
          .lapse_suspended_at,
        null,
      );
      for (const who of ['hqNew', 'finance', 'viewer', 'branchAdmin'])
        assert.equal(
          (
            await adminRow(org.organisationId, org.users[who])
          ).lapse_suspended_at?.getTime(),
          lapsedAt.getTime(),
          who,
        );
      assert.equal(
        (await adminRow(org.organisationId, org.ownerId)).lapse_suspended_at,
        null,
      );

      // Access follows: the suspended lose it, the kept keep it.
      assert.equal(
        await codeOf(
          givingAdminOf(db, org.users.branchAdmin, org.organisationId, {
            action: 'view_branch',
            branchId: org.branches.ikeja,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      for (const who of ['hqNew', 'finance', 'viewer'])
        assert.equal(
          await codeOf(
            givingAdminOf(db, org.users[who], org.organisationId, {
              action: 'view_all',
            }),
          ),
          'NOT_A_GIVING_ADMIN',
          who,
        );
      const kept = await givingAdminOf(
        db,
        org.users.hqOld,
        org.organisationId,
        {
          action: 'manage_org_categories',
        },
      );
      assert.equal(kept.plan, 'free');

      // Nothing else changed: branches, slugs, gifts (their branch and category) and the stored look.
      const after = await snapshot(org.organisationId);
      assert.deepEqual(after.branches, before.branches);
      assert.deepEqual(after.slugs, before.slugs);
      assert.deepEqual(after.gifts, before.gifts);
      assert.deepEqual(after.organisation, before.organisation);

      // The branch link answers the main page, with the 6 kept categories and the default look.
      const page = await publicGivingPage(
        db,
        before.organisation.slug,
        ['ikeja'],
        READY,
        lapsedAt,
      );
      assert.ok(page);
      assert.equal(page.branch, null);
      assert.equal(page.branches, null);
      assert.equal(page.canonicalPath, `/give/${before.organisation.slug}`);
      assert.equal(page.categories.length, 6);
      assert.equal(page.organisation.look.style, 'classic');
      // An archived category's link opens the main page with the picker.
      const keptPage = await publicGivingPage(
        db,
        before.organisation.slug,
        ['thanksgiving'],
        READY,
        lapsedAt,
      );
      assert.equal(keptPage.category?.slug ?? null, 'thanksgiving');
      const offering = await publicGivingPage(
        db,
        before.organisation.slug,
        ['offering'],
        READY,
        lapsedAt,
      );
      assert.equal(offering.category, null);
      assert.equal(offering.canonicalPath, `/give/${before.organisation.slug}`);

      // A second sweep changes nothing more.
      const again = await sweep(addMs(lapsedAt, DAY));
      assert.deepEqual(again.organisationChanges, []);
      assert.deepEqual(await snapshot(org.organisationId), after);
    },
  );

  await t.test(
    'with a keep choice, exactly those 6 categories and that admin stay',
    async () => {
      await database.fresh();
      const org = await seedPro();
      const chosen = [1, 4, 6, 7, 2, 0].map((i) => org.ids[i]);
      const hqNew = await adminRow(org.organisationId, org.users.hqNew);
      await setLapseKeep(db, org.ownerId, org.organisationId, {
        categoryIds: chosen,
        adminId: hqNew.id,
      });
      const keep = await givingLapseKeep(db, org.ownerId, org.organisationId);
      assert.deepEqual(new Set(keep.keep.categoryIds), new Set(chosen));
      assert.equal(keep.keep.adminId, hqNew.id);
      assert.equal(keep.chosen, true);

      await sweep(addMs(org.graceEndsAt, MINUTE));
      assert.deepEqual(
        new Set(await activeOrgCategories(org.organisationId)),
        new Set(chosen),
      );
      assert.equal(
        (await adminRow(org.organisationId, org.users.hqNew))
          .lapse_suspended_at,
        null,
      );
      assert.notEqual(
        (await adminRow(org.organisationId, org.users.hqOld))
          .lapse_suspended_at,
        null,
      );
      const audit = await q(
        `SELECT action, actor_user_id FROM giving_audit_events
          WHERE organisation_id = $1 AND action = 'plan.change' ORDER BY created_at`,
        [org.organisationId],
      );
      assert.deepEqual(
        audit.map((row) => row.actor_user_id),
        [org.ownerId, null],
      );
    },
  );

  await t.test(
    'only the owner chooses, and only what a Free organisation can keep',
    async () => {
      await database.fresh();
      const org = await seedPro();
      const other = await seedOrganisation(pool);
      const hqOld = await adminRow(org.organisationId, org.users.hqOld);
      const finance = await adminRow(org.organisationId, org.users.finance);
      const owner = await adminRow(org.organisationId, org.ownerId);
      const six = org.ids.slice(0, 6);
      const keep = (userId, input) =>
        codeOf(setLapseKeep(db, userId, org.organisationId, input));

      assert.equal(
        await keep(org.users.hqOld, { categoryIds: six, adminId: null }),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await keep(await seedUser(pool), { categoryIds: six, adminId: null }),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await keep(org.ownerId, {
          categoryIds: org.ids.slice(0, 7),
          adminId: null,
        }),
        'INVALID_INPUT',
      );
      assert.equal(
        await keep(org.ownerId, {
          categoryIds: [org.ids[0], org.ids[0]],
          adminId: null,
        }),
        'INVALID_INPUT',
      );
      assert.equal(
        await keep(org.ownerId, {
          categoryIds: [org.branchOnly[0]],
          adminId: null,
        }),
        'INVALID_INPUT',
      );
      assert.equal(
        await keep(org.ownerId, {
          categoryIds: [other.categories.tithe],
          adminId: null,
        }),
        'INVALID_INPUT',
      );
      assert.equal(
        await keep(org.ownerId, { categoryIds: ['not-a-uuid'], adminId: null }),
        'INVALID_INPUT',
      );
      // G-R13: the kept admin is an open HQ admin; Finance, Viewer, branch admins and the owner aren't.
      for (const adminId of [finance.id, owner.id, randomUUID(), 'x'])
        assert.equal(
          await keep(org.ownerId, { categoryIds: six, adminId }),
          'INVALID_INPUT',
          adminId,
        );
      assert.equal(
        await keep(org.ownerId, { categoryIds: six, adminId: hqOld.id }),
        'resolved',
      );
      // An empty choice goes back to the default.
      await setLapseKeep(db, org.ownerId, org.organisationId, {
        categoryIds: [],
        adminId: null,
      });
      // Read at the grace's end, the moment the gifts are dated against.
      const state = await givingLapseKeep(
        db,
        org.ownerId,
        org.organisationId,
        org.graceEndsAt,
      );
      assert.equal(state.chosen, false);
      assert.deepEqual(
        new Set(state.keep.categoryIds),
        new Set([0, 5, 2, 3, 6, 7].map((i) => org.ids[i])),
      );
      assert.equal(state.keep.adminId, hqOld.id);
      assert.equal(state.categories.length, 8);
      assert.deepEqual(
        state.admins.map((row) => row.adminId),
        [hqOld.id, (await adminRow(org.organisationId, org.users.hqNew)).id],
      );
      assert.equal(
        await codeOf(givingLapseKeep(db, org.users.hqOld, org.organisationId)),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'renewing after a lapse restores every category, admin and branch exactly',
    async () => {
      await database.fresh();
      const org = await seedPro();
      // Archived by hand before the lapse: it stays archived after the renewal.
      await q(
        `UPDATE giving_categories SET archived_at = now() - interval '1 day' WHERE id = $1`,
        [org.ids[7]],
      );
      const before = await snapshot(org.organisationId);

      const lapsedAt = addMs(org.graceEndsAt, MINUTE);
      await sweep(lapsedAt);
      const lapsed = await snapshot(org.organisationId);
      assert.notDeepEqual(lapsed.categories, before.categories);
      assert.notDeepEqual(lapsed.admins, before.admins);
      const handArchived = lapsed.categories.find(
        (row) => row.id === org.ids[7],
      );
      assert.equal(handArchived.lapse_archived_at, null);
      // 7 active: the one with the fewest gifts (position 1, none in 90 days) is archived.
      const fewest = lapsed.categories.find((row) => row.id === org.ids[1]);
      assert.notEqual(fewest.lapse_archived_at, null);

      const renewedAt = addMs(lapsedAt, 3 * DAY);
      const renewed = await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: 700_000n,
          now: renewedAt,
        }),
      );
      assert.equal(renewed.planChanged, true);
      assert.deepEqual(await snapshot(org.organisationId), before);
      const back = await givingAdminOf(
        db,
        org.users.branchAdmin,
        org.organisationId,
        { action: 'view_branch', branchId: org.branches.ikeja },
      );
      assert.equal(back.plan, 'pro');
      const page = await publicGivingPage(
        db,
        before.organisation.slug,
        ['ikeja'],
        READY,
        renewedAt,
      );
      assert.equal(page.branch?.slug, 'ikeja');
      assert.equal(page.organisation.look.style, 'journal');
    },
  );

  await t.test(
    'fix 1 (I1): after a lapse the owner sees paused admins, removes one and can bring a person back on Free',
    async () => {
      await database.fresh();
      const org = await seedPro();
      const lapsedAt = addMs(org.graceEndsAt, MINUTE);
      await sweep(lapsedAt);
      const seat = (who) => adminRow(org.organisationId, org.users[who]);
      const hqOld = await seat('hqOld');
      const finance = await seat('finance');
      const hqNew = await seat('hqNew');

      // Listed, paused: the kept admin isn't; Finance, the other HQ admin, Viewer and the branch admin are.
      const listed = await listGivingAdmins(
        db,
        org.ownerId,
        org.organisationId,
      );
      const paused = new Map(listed.map((row) => [row.adminId, row.paused]));
      assert.equal(paused.get(hqOld.id), undefined);
      assert.equal(paused.get(finance.id), true);
      assert.equal(paused.get(hqNew.id), true);
      assert.equal(listed.length, 6);
      // Paused rows still have no access and hold no Free seat (G-R12).
      assert.equal(
        await codeOf(
          givingAdminOf(db, org.users.finance, org.organisationId, {
            action: 'view_all',
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );

      // The owner gives the one Free admin place to the former Finance user.
      await removeGivingAdmin(db, org.ownerId, org.organisationId, hqOld.id);
      await removeGivingAdmin(db, org.ownerId, org.organisationId, finance.id);
      const invite = () =>
        inviteGivingAdmin(db, sealing, org.ownerId, org.organisationId, {
          role: 'hq_admin',
          target: { kind: 'link' },
        });
      const first = await invite();
      await acceptGivingInvitation(
        db,
        org.users.finance,
        first.link.split('#join=')[1],
      );
      const back = await givingAdminOf(
        db,
        org.users.finance,
        org.organisationId,
        { action: 'manage_org_categories' },
      );
      assert.equal(back.role, 'hq_admin');
      assert.equal(back.plan, 'free');

      // A paused person who wasn't removed first can accept too: the paused seat closes, the new opens.
      await removeGivingAdmin(
        db,
        org.ownerId,
        org.organisationId,
        back.adminId,
      );
      const second = await invite();
      await acceptGivingInvitation(
        db,
        org.users.hqNew,
        second.link.split('#join=')[1],
      );
      const rows = await q(
        `SELECT id, removed_at, lapse_suspended_at FROM giving_admins
          WHERE organisation_id = $1 AND user_id = $2 ORDER BY created_at`,
        [org.organisationId, org.users.hqNew],
      );
      assert.equal(rows.length, 2);
      assert.equal(rows[0].id, hqNew.id);
      assert.notEqual(rows[0].removed_at, null);
      assert.equal(rows[1].removed_at, null);
      assert.equal(rows[1].lapse_suspended_at, null);

      // A renewal brings back only the paused seats still open; removed ones stay removed.
      await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: 700_000n,
          now: addMs(lapsedAt, DAY),
        }),
      );
      assert.equal(
        await codeOf(
          givingAdminOf(db, org.users.hqOld, org.organisationId, {
            action: 'view_all',
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      await givingAdminOf(db, org.users.viewer, org.organisationId, {
        action: 'view_all',
      });
      await givingAdminOf(db, org.users.hqNew, org.organisationId, {
        action: 'manage_org_categories',
      });
    },
  );

  await t.test(
    'fix 1 (M2, M3): a hidden category can’t be kept; choosing only the admin leaves the categories to the default',
    async () => {
      await database.fresh();
      const org = await seedPro();
      await q(`UPDATE giving_categories SET hidden = true WHERE id = $1`, [
        org.ids[0],
      ]);
      assert.equal(
        await codeOf(
          setLapseKeep(db, org.ownerId, org.organisationId, {
            categoryIds: [org.ids[0]],
            adminId: null,
          }),
        ),
        'INVALID_INPUT',
      );
      const hqNew = await adminRow(org.organisationId, org.users.hqNew);
      await setLapseKeep(db, org.ownerId, org.organisationId, {
        categoryIds: [],
        adminId: hqNew.id,
      });
      const [row] = await q(
        `SELECT lapse_keep_category_ids, lapse_keep_admin_id FROM giving_organisations WHERE id = $1`,
        [org.organisationId],
      );
      assert.equal(row.lapse_keep_category_ids, null);
      assert.equal(row.lapse_keep_admin_id, hqNew.id);
      const keep = await givingLapseKeep(
        db,
        org.ownerId,
        org.organisationId,
        org.graceEndsAt,
      );
      assert.equal(keep.chosen, true);
      assert.equal(keep.categoriesChosen, false);
      assert.equal(keep.keep.adminId, hqNew.id);
    },
  );

  await t.test(
    'with the giving switch off, the grace ending marks nothing',
    async () => {
      await database.fresh();
      const org = await seedPro();
      const before = await snapshot(org.organisationId);
      const swept = await sweep(addMs(org.graceEndsAt, MINUTE), false);
      assert.deepEqual(swept.organisationChanges, []);
      assert.deepEqual(await snapshot(org.organisationId), before);
    },
  );
});
