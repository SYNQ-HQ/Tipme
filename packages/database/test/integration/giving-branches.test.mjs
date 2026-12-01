import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addGivingBranch,
  addGivingCategory,
  branchesInForce,
  closeGivingBranch,
  givingAdminOf,
  listGivingBranches,
  registerOrganisation,
  setBranchesOn,
  updateGivingBranch,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 7 (spec §6.4, §7.1): branches, a Pro feature. Off by default; only Pro turns
// them on. A branch and a category share one slug namespace (`giving_slugs`); a branch slug locks
// once the organisation is verified, and a closed branch keeps its slug (printed codes never break;
// G-R33 for the later resolver). Turning branches off keeps every branch and branch admin.

const [ADA, TOBI] = DEMO_PROFILES;
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return 'resolved';
};
const registration = () => ({
  name: 'Example Giving Trust Ltd',
  slug: `example-${randomUUID().slice(0, 8)}`,
  type: 'church',
  contactName: 'Example Contact',
  contactEmail: 'contact@example.com',
});
const input = (slug, overrides = {}) => ({
  name: `Branch ${slug}`,
  slug,
  city: 'Lagos',
  ...overrides,
});

test('giving branches', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const setUp = async (plan = 'pro') => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    const org = await registerOrganisation(db, ADA.userId, registration());
    await q(`UPDATE giving_organisations SET plan = $2 WHERE id = $1`, [
      org.id,
      plan,
    ]);
    return org.id;
  };
  const verify = (id) =>
    q(
      `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
      [id],
    );
  const person = async () => {
    const userId = randomUUID();
    await q(
      `INSERT INTO users (id, phone_e164, email, email_verified_at) VALUES ($1, $2, NULL, NULL)`,
      [
        userId,
        `+23481${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      ],
    );
    return userId;
  };
  const seat = async (organisationId, userId, role, branchId = null) =>
    q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id) VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), organisationId, userId, role, branchId],
    );
  const audit = async (organisationId) =>
    (
      await q(
        `SELECT action FROM giving_audit_events WHERE organisation_id = $1 AND action LIKE 'branch%' ORDER BY created_at, id`,
        [organisationId],
      )
    ).map((row) => row.action);
  const slugRows = (organisationId, slug) =>
    q(`SELECT * FROM giving_slugs WHERE organisation_id = $1 AND slug = $2`, [
      organisationId,
      slug,
    ]);

  await t.test('branchesInForce needs Pro and branches on', () => {
    assert.equal(branchesInForce({ plan: 'pro', branchesOn: true }), true);
    assert.equal(branchesInForce({ plan: 'pro', branchesOn: false }), false);
    assert.equal(branchesInForce({ plan: 'free', branchesOn: true }), false);
  });

  await t.test('Free cannot turn branches on or add one', async () => {
    const id = await setUp('free');
    assert.equal(
      await errorOf(setBranchesOn(db, ADA.userId, id, true)),
      'GIVING_PRO_REQUIRED',
    );
    assert.equal(
      await errorOf(addGivingBranch(db, ADA.userId, id, input('ikeja'))),
      'GIVING_PRO_REQUIRED',
    );
    // Off is always allowed, and quiet when it is off already.
    const detail = await setBranchesOn(db, ADA.userId, id, false);
    assert.equal(detail.branchesOn, false);
    assert.deepEqual(await audit(id), []);
  });

  await t.test(
    'Pro: on, add a branch, list it; changes write their audit actions',
    async () => {
      const id = await setUp();
      const detail = await setBranchesOn(db, ADA.userId, id, true);
      assert.equal(detail.branchesOn, true);
      const branch = await addGivingBranch(
        db,
        ADA.userId,
        id,
        input('ikeja', { name: 'Ikeja Branch' }),
      );
      assert.equal(branch.slug, 'ikeja');
      assert.equal(branch.name, 'Ikeja Branch');
      assert.equal(branch.city, 'Lagos');
      assert.equal(branch.closed, false);
      const rows = await slugRows(id, 'ikeja');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].branch_id, branch.id);
      assert.equal(rows[0].category_id, null);
      assert.deepEqual(await listGivingBranches(db, ADA.userId, id), [branch]);
      await updateGivingBranch(db, ADA.userId, id, branch.id, {
        city: 'Abuja',
      });
      await closeGivingBranch(db, ADA.userId, id, branch.id);
      await setBranchesOn(db, ADA.userId, id, true); // no change: no event
      await setBranchesOn(db, ADA.userId, id, false);
      assert.deepEqual(await audit(id), [
        'branches.on',
        'branch.add',
        'branch.change',
        'branch.close',
        'branches.off',
      ]);
    },
  );

  await t.test('one slug namespace with categories', async () => {
    const id = await setUp();
    await setBranchesOn(db, ADA.userId, id, true);
    // A seeded category slug, and one added later, are both taken for a branch.
    assert.equal(
      await errorOf(addGivingBranch(db, ADA.userId, id, input('tithe'))),
      'GIVING_SLUG_TAKEN',
    );
    await addGivingBranch(db, ADA.userId, id, input('yaba'));
    assert.equal(
      await errorOf(
        addGivingCategory(db, ADA.userId, id, {
          name: 'Yaba',
          slug: 'yaba',
          icon: 'heart',
        }),
      ),
      'GIVING_SLUG_TAKEN',
    );
    assert.equal(
      await errorOf(addGivingBranch(db, ADA.userId, id, input('yaba'))),
      'GIVING_SLUG_TAKEN',
    );
    // A bad slug is a bad input, not a database error.
    assert.equal(
      await errorOf(addGivingBranch(db, ADA.userId, id, input('Bad Slug'))),
      'INVALID_INPUT',
    );
    assert.equal(
      await errorOf(
        addGivingBranch(db, ADA.userId, id, input('ok', { city: '' })),
      ),
      'INVALID_INPUT',
    );
  });

  await t.test(
    'access: HQ and the owner manage; a branch admin only views their own branch',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      const ikeja = await addGivingBranch(db, ADA.userId, id, input('ikeja'));
      const yaba = await addGivingBranch(db, ADA.userId, id, input('yaba'));
      const branchAdmin = await person();
      await seat(id, branchAdmin, 'branch_admin', ikeja.id);
      const hq = TOBI.userId;
      await seat(id, hq, 'hq_admin');
      const finance = await person();
      await seat(id, finance, 'finance');

      assert.equal(
        await errorOf(
          givingAdminOf(db, branchAdmin, id, {
            action: 'view_branch',
            branchId: yaba.id,
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      await givingAdminOf(db, branchAdmin, id, {
        action: 'view_branch',
        branchId: ikeja.id,
      });
      await givingAdminOf(db, hq, id, {
        action: 'view_branch',
        branchId: yaba.id,
      });

      // Writes: branch admin and finance are refused as an unknown organisation is.
      for (const user of [branchAdmin, finance]) {
        assert.equal(
          await errorOf(addGivingBranch(db, user, id, input('x'))),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await errorOf(
            updateGivingBranch(db, user, id, ikeja.id, { city: 'Abuja' }),
          ),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await errorOf(closeGivingBranch(db, user, id, ikeja.id)),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await errorOf(setBranchesOn(db, user, id, false)),
          'NOT_A_GIVING_ADMIN',
        );
      }
      // Reads: the branch admin lists only their own branch; HQ and Finance list all.
      assert.deepEqual(
        (await listGivingBranches(db, branchAdmin, id)).map((b) => b.slug),
        ['ikeja'],
      );
      for (const user of [hq, finance, ADA.userId])
        assert.deepEqual(
          (await listGivingBranches(db, user, id)).map((b) => b.slug),
          ['ikeja', 'yaba'],
        );
      // A stranger, and a seat removed or suspended by a lapse, see an unknown organisation.
      const stranger = await person();
      assert.equal(
        await errorOf(listGivingBranches(db, stranger, id)),
        'NOT_A_GIVING_ADMIN',
      );
      await q(
        `UPDATE giving_admins SET lapse_suspended_at = now() WHERE user_id = $1`,
        [hq],
      );
      assert.equal(
        await errorOf(addGivingBranch(db, hq, id, input('x'))),
        'NOT_A_GIVING_ADMIN',
      );
      await q(
        `UPDATE giving_admins SET removed_at = now() WHERE user_id = $1`,
        [finance],
      );
      assert.equal(
        await errorOf(listGivingBranches(db, finance, id)),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'turning branches off keeps every branch and branch admin row',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      const ikeja = await addGivingBranch(db, ADA.userId, id, input('ikeja'));
      await addGivingBranch(db, ADA.userId, id, input('yaba'));
      await seat(id, await person(), 'branch_admin', ikeja.id);
      const before = {
        branches: await q(`SELECT * FROM giving_branches ORDER BY slug`),
        admins: await q(
          `SELECT * FROM giving_admins WHERE organisation_id = $1 ORDER BY id`,
          [id],
        ),
        slugs: await q(
          `SELECT * FROM giving_slugs WHERE organisation_id = $1 ORDER BY slug`,
          [id],
        ),
      };
      const detail = await setBranchesOn(db, ADA.userId, id, false);
      assert.equal(detail.branchesOn, false);
      assert.deepEqual(
        await q(`SELECT * FROM giving_branches ORDER BY slug`),
        before.branches,
      );
      assert.deepEqual(
        await q(
          `SELECT * FROM giving_admins WHERE organisation_id = $1 ORDER BY id`,
          [id],
        ),
        before.admins,
      );
      assert.deepEqual(
        await q(
          `SELECT * FROM giving_slugs WHERE organisation_id = $1 ORDER BY slug`,
          [id],
        ),
        before.slugs,
      );
      // The rows are still listed to HQ; turning on again finds them as they were.
      assert.equal((await listGivingBranches(db, ADA.userId, id)).length, 2);
      await setBranchesOn(db, ADA.userId, id, true);
      assert.equal((await listGivingBranches(db, ADA.userId, id)).length, 2);
    },
  );

  await t.test(
    'before verification a slug moves (the old one is freed); after, it is locked but name and city change',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      const branch = await addGivingBranch(db, ADA.userId, id, input('ikeja'));
      const other = await addGivingBranch(db, ADA.userId, id, input('yaba'));
      assert.equal(
        await errorOf(
          updateGivingBranch(db, ADA.userId, id, branch.id, { slug: 'yaba' }),
        ),
        'GIVING_SLUG_TAKEN',
      );
      assert.equal(
        await errorOf(
          updateGivingBranch(db, ADA.userId, id, branch.id, { slug: 'tithe' }),
        ),
        'GIVING_SLUG_TAKEN',
      );
      const moved = await updateGivingBranch(db, ADA.userId, id, branch.id, {
        slug: 'ikeja-north',
      });
      assert.equal(moved.slug, 'ikeja-north');
      assert.equal((await slugRows(id, 'ikeja')).length, 0);
      assert.equal((await slugRows(id, 'ikeja-north')).length, 1);

      await verify(id);
      assert.equal(
        await errorOf(
          updateGivingBranch(db, ADA.userId, id, branch.id, { slug: 'ikeja' }),
        ),
        'GIVING_SLUG_LOCKED',
      );
      // Sending the current slug again is no change.
      const renamed = await updateGivingBranch(db, ADA.userId, id, branch.id, {
        slug: 'ikeja-north',
        name: 'Ikeja North',
        city: 'Ikeja',
      });
      assert.equal(renamed.slug, 'ikeja-north');
      assert.equal(renamed.name, 'Ikeja North');
      assert.equal(renamed.city, 'Ikeja');
      assert.equal(other.slug, 'yaba');
      // Locked slug stays put in the namespace.
      assert.equal((await slugRows(id, 'ikeja-north'))[0].branch_id, branch.id);
    },
  );

  await t.test(
    'closing keeps the slug row, is quiet twice, and the slug stays taken',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      const branch = await addGivingBranch(db, ADA.userId, id, input('ikeja'));
      await closeGivingBranch(db, ADA.userId, id, branch.id);
      await closeGivingBranch(db, ADA.userId, id, branch.id);
      assert.deepEqual(await audit(id), [
        'branches.on',
        'branch.add',
        'branch.close',
      ]);
      const rows = await slugRows(id, 'ikeja');
      assert.equal(rows.length, 1);
      assert.equal(rows[0].branch_id, branch.id);
      const [listed] = await listGivingBranches(db, ADA.userId, id);
      assert.equal(listed.closed, true);
      assert.equal(
        await errorOf(addGivingBranch(db, ADA.userId, id, input('ikeja'))),
        'GIVING_SLUG_TAKEN',
      );
      // A closed branch is not edited.
      assert.equal(
        await errorOf(
          updateGivingBranch(db, ADA.userId, id, branch.id, { city: 'Abuja' }),
        ),
        'GIVING_BRANCH_UNAVAILABLE',
      );
    },
  );

  await t.test(
    'an unknown or foreign branch id is GIVING_BRANCH_NOT_FOUND for a manager',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      await q(
        `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
        [TOBI.userId],
      );
      const otherId = await (async () => {
        const org = await registerOrganisation(db, TOBI.userId, registration());
        await q(`UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`, [
          org.id,
        ]);
        await setBranchesOn(db, TOBI.userId, org.id, true);
        return addGivingBranch(db, TOBI.userId, org.id, input('lekki'));
      })();
      for (const branchId of [randomUUID(), 'not-a-uuid', otherId.id]) {
        assert.equal(
          await errorOf(
            updateGivingBranch(db, ADA.userId, id, branchId, { city: 'X' }),
          ),
          'GIVING_BRANCH_NOT_FOUND',
        );
        assert.equal(
          await errorOf(closeGivingBranch(db, ADA.userId, id, branchId)),
          'GIVING_BRANCH_NOT_FOUND',
        );
      }
    },
  );

  await t.test(
    'a suspended organisation can still change branches (G-R32: left allowed, like the profile)',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      await verify(id);
      await q(
        `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
        [id],
      );
      const branch = await addGivingBranch(db, ADA.userId, id, input('ikeja'));
      await updateGivingBranch(db, ADA.userId, id, branch.id, {
        city: 'Abuja',
      });
      await closeGivingBranch(db, ADA.userId, id, branch.id);
    },
  );

  await t.test(
    'concurrent adds of one slug: exactly one wins, the other is GIVING_SLUG_TAKEN',
    async () => {
      const id = await setUp();
      await setBranchesOn(db, ADA.userId, id, true);
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          errorOf(addGivingBranch(db, ADA.userId, id, input('race'))),
        ),
      );
      assert.equal(results.filter((r) => r === 'resolved').length, 1);
      assert.equal(results.filter((r) => r === 'GIVING_SLUG_TAKEN').length, 4);
    },
  );
});
