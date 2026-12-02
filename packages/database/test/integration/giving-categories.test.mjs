import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  activeCategoryCount,
  addGivingCategory,
  archiveGivingCategory,
  deleteGivingCategory,
  listGivingCategories,
  registerOrganisation,
  reorderGivingCategories,
  updateGivingCategory,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 6 (spec §6.3, §6.4, §7.1): an organisation's giving categories. Free keeps up
// to 6 active (not hidden, not archived); Pro is unlimited. A category and a branch share one slug
// namespace (`giving_slugs`); slugs lock once the organisation is verified (G-R9), and a deleted
// category's slug is freed only before that (G-R31). Branch-only categories need Pro with branches
// on (G-R8). Every change writes its audit action.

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
  name: `Fund ${slug}`,
  slug,
  icon: 'heart',
  ...overrides,
});

test('giving categories', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const setUp = async () => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    const org = await registerOrganisation(db, ADA.userId, registration());
    return org.id;
  };
  const plan = (id, value, branchesOn = false) =>
    q(
      `UPDATE giving_organisations SET plan = $2, branches_on = $3 WHERE id = $1`,
      [id, value, branchesOn],
    );
  const verify = (id) =>
    q(
      `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
      [id],
    );
  const branch = async (organisationId, slug) => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_branches (id, organisation_id, slug, name, city) VALUES ($1, $2, $3, 'Example Branch', 'Lagos')`,
      [id, organisationId, slug],
    );
    await q(
      `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, $2, $3)`,
      [organisationId, slug, id],
    );
    return id;
  };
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
  const gift = (organisationId, categoryId) =>
    q(
      `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, source, provider, idempotency_key)
       VALUES ($1, $2, $3, $4, 100000, 'NGN', 'qr', 'mock', $5)`,
      [randomUUID(), organisationId, categoryId, randomUUID(), randomUUID()],
    );
  const audit = async (organisationId) =>
    (
      await q(
        `SELECT action FROM giving_audit_events WHERE organisation_id = $1 AND action LIKE 'category.%' ORDER BY created_at, id`,
        [organisationId],
      )
    ).map((row) => row.action);
  const slugRows = (organisationId, slug) =>
    q(`SELECT * FROM giving_slugs WHERE organisation_id = $1 AND slug = $2`, [
      organisationId,
      slug,
    ]);

  await t.test(
    'Free keeps 6 active: a 7th is refused, hiding frees a place, un-hiding past the limit is refused; Pro has no limit',
    async () => {
      const id = await setUp();
      const list = await listGivingCategories(db, ADA.userId, id, {});
      assert.equal(list.length, 6);
      assert.deepEqual(
        list.map((row) => row.slug),
        [
          'tithe',
          'offering',
          'thanksgiving',
          'building-project',
          'welfare',
          'other',
        ],
      );
      assert.equal(
        await errorOf(addGivingCategory(db, ADA.userId, id, input('seventh'))),
        'GIVING_CATEGORY_LIMIT',
      );
      await updateGivingCategory(db, ADA.userId, id, list[5].id, {
        hidden: true,
      });
      const seventh = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('seventh', { name: 'Seventh Fund', icon: 'book' }),
      );
      assert.equal(seventh.slug, 'seventh');
      assert.equal(seventh.name, 'Seventh Fund');
      assert.equal(seventh.icon, 'book');
      assert.equal(seventh.hidden, false);
      assert.equal(seventh.position, 6);
      assert.equal(
        await errorOf(
          updateGivingCategory(db, ADA.userId, id, list[5].id, {
            hidden: false,
          }),
        ),
        'GIVING_CATEGORY_LIMIT',
      );
      // A hidden or archived category is still hidden; changing its name never needs a place.
      await updateGivingCategory(db, ADA.userId, id, list[5].id, {
        name: 'Renamed',
      });
      await plan(id, 'pro');
      await updateGivingCategory(db, ADA.userId, id, list[5].id, {
        hidden: false,
      });
      assert.equal(
        (await addGivingCategory(db, ADA.userId, id, input('eighth'))).slug,
        'eighth',
      );
      assert.equal(
        (await addGivingCategory(db, ADA.userId, id, input('ninth'))).slug,
        'ninth',
      );
    },
  );

  await t.test(
    'activeCategoryCount leaves out hidden, archived and lapse-archived categories',
    async () => {
      const id = await setUp();
      const list = await listGivingCategories(db, ADA.userId, id, {});
      await updateGivingCategory(db, ADA.userId, id, list[0].id, {
        hidden: true,
      });
      await archiveGivingCategory(db, ADA.userId, id, list[1].id);
      await q(
        `UPDATE giving_categories SET lapse_archived_at = now() WHERE id = $1`,
        [list[2].id],
      );
      assert.equal(
        await db.transaction((tx) => activeCategoryCount(tx, id)),
        3,
      );
    },
  );

  await t.test(
    'one slug namespace: a branch slug or a category slug is taken, and an archived category keeps its slug',
    async () => {
      const id = await setUp();
      await plan(id, 'pro', true);
      await branch(id, 'ikeja');
      assert.equal(
        await errorOf(addGivingCategory(db, ADA.userId, id, input('ikeja'))),
        'GIVING_SLUG_TAKEN',
      );
      assert.equal(
        await errorOf(addGivingCategory(db, ADA.userId, id, input('tithe'))),
        'GIVING_SLUG_TAKEN',
      );
      const added = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('mission'),
      );
      assert.equal((await slugRows(id, 'mission'))[0].category_id, added.id);
      await archiveGivingCategory(db, ADA.userId, id, added.id);
      assert.equal(
        await errorOf(addGivingCategory(db, ADA.userId, id, input('mission'))),
        'GIVING_SLUG_TAKEN',
      );
      const [row] = (await listGivingCategories(db, ADA.userId, id, {})).filter(
        (c) => c.id === added.id,
      );
      assert.equal(row.archived, true);
      // The same slug in another organisation is its own.
      await q(
        `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
        [TOBI.userId],
      );
      const other = await registerOrganisation(db, TOBI.userId, registration());
      await plan(other.id, 'pro');
      assert.equal(
        (await addGivingCategory(db, TOBI.userId, other.id, input('mission')))
          .slug,
        'mission',
      );
    },
  );

  await t.test(
    'a slug that breaks the rules is refused, and the fields are plain',
    async () => {
      const id = await setUp();
      await plan(id, 'pro');
      for (const slug of ['', 'UPPER', '-lead', 'x'.repeat(31), 'with space'])
        assert.equal(
          await errorOf(addGivingCategory(db, ADA.userId, id, input(slug))),
          'INVALID_INPUT',
          slug,
        );
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            ADA.userId,
            id,
            input('fine', { icon: 'nope' }),
          ),
        ),
        'INVALID_INPUT',
      );
      assert.equal(
        await errorOf(
          addGivingCategory(db, ADA.userId, id, input('fine', { name: '' })),
        ),
        'INVALID_INPUT',
      );
    },
  );

  await t.test(
    'deleting a category with a gift is refused; without gifts it goes and, before verification, its slug is freed',
    async () => {
      const id = await setUp();
      const [first, second] = await listGivingCategories(
        db,
        ADA.userId,
        id,
        {},
      );
      await gift(id, first.id);
      assert.equal(
        await errorOf(deleteGivingCategory(db, ADA.userId, id, first.id)),
        'GIVING_CATEGORY_HAS_GIFTS',
      );
      assert.equal(
        (await q(`SELECT 1 FROM giving_categories WHERE id = $1`, [first.id]))
          .length,
        1,
      );
      await deleteGivingCategory(db, ADA.userId, id, second.id);
      assert.equal(
        (await q(`SELECT 1 FROM giving_categories WHERE id = $1`, [second.id]))
          .length,
        0,
      );
      assert.equal((await slugRows(id, second.slug)).length, 0);
      const again = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input(second.slug),
      );
      assert.equal(again.slug, second.slug);
      assert.ok((await audit(id)).includes('category.delete'));
    },
  );

  await t.test(
    'G-R31: after verification a deleted category keeps its slug, so printed codes never point elsewhere',
    async () => {
      const id = await setUp();
      const [, second] = await listGivingCategories(db, ADA.userId, id, {});
      await verify(id);
      await deleteGivingCategory(db, ADA.userId, id, second.id);
      assert.equal(
        (await q(`SELECT 1 FROM giving_categories WHERE id = $1`, [second.id]))
          .length,
        0,
      );
      assert.equal((await slugRows(id, second.slug)).length, 1);
      assert.equal(
        await errorOf(
          addGivingCategory(db, ADA.userId, id, input(second.slug)),
        ),
        'GIVING_SLUG_TAKEN',
      );
      assert.ok((await audit(id)).includes('category.delete'));
    },
  );

  await t.test(
    'G-R9: a slug locks once verified; name, icon and hiding still change, and before it a slug moves and the old one is freed',
    async () => {
      const id = await setUp();
      const [first, second] = await listGivingCategories(
        db,
        ADA.userId,
        id,
        {},
      );
      const moved = await updateGivingCategory(db, ADA.userId, id, first.id, {
        slug: 'first-fruits',
      });
      assert.equal(moved.slug, 'first-fruits');
      assert.equal((await slugRows(id, first.slug)).length, 0);
      assert.equal(
        (await slugRows(id, 'first-fruits'))[0].category_id,
        first.id,
      );
      assert.equal(
        await errorOf(
          updateGivingCategory(db, ADA.userId, id, first.id, {
            slug: second.slug,
          }),
        ),
        'GIVING_SLUG_TAKEN',
      );
      await verify(id);
      assert.equal(
        await errorOf(
          updateGivingCategory(db, ADA.userId, id, first.id, { slug: 'again' }),
        ),
        'GIVING_SLUG_LOCKED',
      );
      // The same slug sent again is no change.
      const same = await updateGivingCategory(db, ADA.userId, id, first.id, {
        slug: 'first-fruits',
        name: 'First Fruits',
        icon: 'leaf',
        hidden: true,
      });
      assert.deepEqual(
        [same.slug, same.name, same.icon, same.hidden],
        ['first-fruits', 'First Fruits', 'leaf', true],
      );
    },
  );

  await t.test(
    'an unknown category, or another organisation’s, is GIVING_CATEGORY_NOT_FOUND',
    async () => {
      const id = await setUp();
      await q(
        `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
        [TOBI.userId],
      );
      const other = await registerOrganisation(db, TOBI.userId, registration());
      const [foreign] = await listGivingCategories(
        db,
        TOBI.userId,
        other.id,
        {},
      );
      for (const categoryId of [randomUUID(), foreign.id, 'not-a-uuid']) {
        assert.equal(
          await errorOf(
            updateGivingCategory(db, ADA.userId, id, categoryId, { name: 'x' }),
          ),
          'GIVING_CATEGORY_NOT_FOUND',
        );
        assert.equal(
          await errorOf(archiveGivingCategory(db, ADA.userId, id, categoryId)),
          'GIVING_CATEGORY_NOT_FOUND',
        );
        assert.equal(
          await errorOf(deleteGivingCategory(db, ADA.userId, id, categoryId)),
          'GIVING_CATEGORY_NOT_FOUND',
        );
      }
    },
  );

  await t.test(
    'reorder is all-or-nothing: an id from another organisation moves nothing',
    async () => {
      const id = await setUp();
      await q(
        `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
        [TOBI.userId],
      );
      const other = await registerOrganisation(db, TOBI.userId, registration());
      const [foreign] = await listGivingCategories(
        db,
        TOBI.userId,
        other.id,
        {},
      );
      const before = await listGivingCategories(db, ADA.userId, id, {});
      const ids = before.map((row) => row.id);
      assert.equal(
        await errorOf(
          reorderGivingCategories(db, ADA.userId, id, [
            ids[5],
            ids[4],
            foreign.id,
          ]),
        ),
        'GIVING_CATEGORY_NOT_FOUND',
      );
      assert.deepEqual(
        (await listGivingCategories(db, ADA.userId, id, {})).map((r) => r.id),
        ids,
      );
      assert.equal(
        await errorOf(
          reorderGivingCategories(db, ADA.userId, id, [ids[0], ids[0]]),
        ),
        'INVALID_INPUT',
      );
      await reorderGivingCategories(db, ADA.userId, id, [...ids].reverse());
      const after = await listGivingCategories(db, ADA.userId, id, {});
      assert.deepEqual(
        after.map((r) => r.id),
        [...ids].reverse(),
      );
      assert.deepEqual(
        after.map((r) => r.position),
        [0, 1, 2, 3, 4, 5],
      );
      // A shorter list swaps only those places.
      await reorderGivingCategories(db, ADA.userId, id, [ids[0], ids[5]]);
      const swapped = await listGivingCategories(db, ADA.userId, id, {});
      assert.deepEqual(
        swapped.map((r) => r.id),
        [ids[0], ids[4], ids[3], ids[2], ids[1], ids[5]],
      );
    },
  );

  await t.test('each change writes its audit action', async () => {
    const id = await setUp();
    const [first, second] = await listGivingCategories(db, ADA.userId, id, {});
    await plan(id, 'pro');
    const added = await addGivingCategory(db, ADA.userId, id, input('mission'));
    await updateGivingCategory(db, ADA.userId, id, first.id, {
      name: 'Renamed',
    });
    await reorderGivingCategories(db, ADA.userId, id, [second.id, first.id]);
    await archiveGivingCategory(db, ADA.userId, id, first.id);
    await deleteGivingCategory(db, ADA.userId, id, added.id);
    assert.deepEqual(await audit(id), [
      'category.add',
      'category.change',
      'category.change',
      'category.archive',
      'category.delete',
    ]);
    const subjects = await q(
      `SELECT subject_id FROM giving_audit_events WHERE organisation_id = $1 AND action = 'category.add'`,
      [id],
    );
    assert.equal(subjects[0].subject_id, added.id);
    // A refused change writes nothing.
    await errorOf(addGivingCategory(db, ADA.userId, id, input('tithe')));
    assert.equal((await audit(id)).length, 5);
  });

  await t.test(
    'branch-only categories: a branch admin adds at their own branch only; an organisation category is beyond them',
    async () => {
      const id = await setUp();
      await plan(id, 'pro', true);
      const mine = await branch(id, 'ikeja');
      const theirs = await branch(id, 'lekki');
      const bola = await person();
      await seat(id, bola, 'branch_admin', mine);
      const added = await addGivingCategory(
        db,
        bola,
        id,
        input('ikeja-hall', { branchId: mine }),
      );
      assert.equal(added.branchId, mine);
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            bola,
            id,
            input('lekki-hall', { branchId: theirs }),
          ),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await errorOf(addGivingCategory(db, bola, id, input('hq-fund'))),
        'NOT_A_GIVING_ADMIN',
      );
      const [orgCategory] = await listGivingCategories(db, ADA.userId, id, {});
      for (const call of [
        () => updateGivingCategory(db, bola, id, orgCategory.id, { name: 'x' }),
        () => archiveGivingCategory(db, bola, id, orgCategory.id),
        () => deleteGivingCategory(db, bola, id, orgCategory.id),
        () => reorderGivingCategories(db, bola, id, [orgCategory.id]),
      ])
        assert.equal(await errorOf(call()), 'NOT_A_GIVING_ADMIN');
      // Their own branch-only category: change, hide and reorder.
      const changed = await updateGivingCategory(db, bola, id, added.id, {
        name: 'Ikeja Hall',
        hidden: true,
      });
      assert.deepEqual([changed.name, changed.hidden], ['Ikeja Hall', true]);
      // Another branch's category, which the owner adds, is beyond them too.
      const lekki = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('lekki-hall', { branchId: theirs }),
      );
      assert.equal(
        await errorOf(
          updateGivingCategory(db, bola, id, lekki.id, { name: 'x' }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // A branch admin sees the organisation's categories and their branch's, never another's.
      const seen = (await listGivingCategories(db, bola, id, {})).map(
        (c) => c.slug,
      );
      assert.ok(seen.includes('tithe') && seen.includes('ikeja-hall'));
      assert.ok(!seen.includes('lekki-hall'));
      // The owner sees every one.
      const all = (await listGivingCategories(db, ADA.userId, id, {})).map(
        (c) => c.slug,
      );
      assert.ok(all.includes('lekki-hall') && all.includes('ikeja-hall'));
      const filtered = (
        await listGivingCategories(db, ADA.userId, id, { branchId: theirs })
      ).map((c) => c.slug);
      assert.ok(
        filtered.includes('lekki-hall') && !filtered.includes('ikeja-hall'),
      );
      assert.ok(filtered.includes('tithe'));
      assert.equal(
        await errorOf(listGivingCategories(db, bola, id, { branchId: theirs })),
        'NOT_A_GIVING_ADMIN',
      );
      // Another organisation's branch id is no branch here.
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            ADA.userId,
            id,
            input('x1', { branchId: randomUUID() }),
          ),
        ),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'G-R8: a branch-only category needs branches in force (Pro, branches on) and an open branch',
    async () => {
      const id = await setUp();
      const ikeja = await branch(id, 'ikeja');
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            ADA.userId,
            id,
            input('hall', { branchId: ikeja }),
          ),
        ),
        'GIVING_PRO_REQUIRED',
      );
      await plan(id, 'pro', false);
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            ADA.userId,
            id,
            input('hall', { branchId: ikeja }),
          ),
        ),
        'GIVING_PRO_REQUIRED',
      );
      await plan(id, 'pro', true);
      const hall = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('hall', { branchId: ikeja }),
      );
      await updateGivingCategory(db, ADA.userId, id, hall.id, { hidden: true });
      // Branches go off: un-hiding would bring a branch-only category back to nobody.
      await plan(id, 'pro', false);
      assert.equal(
        await errorOf(
          updateGivingCategory(db, ADA.userId, id, hall.id, { hidden: false }),
        ),
        'GIVING_PRO_REQUIRED',
      );
      await plan(id, 'pro', true);
      await q(`UPDATE giving_branches SET closed_at = now() WHERE id = $1`, [
        ikeja,
      ]);
      assert.equal(
        await errorOf(
          addGivingCategory(
            db,
            ADA.userId,
            id,
            input('hall2', { branchId: ikeja }),
          ),
        ),
        'GIVING_BRANCH_UNAVAILABLE',
      );
    },
  );

  await t.test(
    'who may change categories: the owner and HQ admins; Finance, Viewer, lapse-suspended, removed and strangers may not (G-R12)',
    async () => {
      const id = await setUp();
      await plan(id, 'pro');
      const people = {};
      for (const role of ['hq_admin', 'finance', 'viewer']) {
        people[role] = await person();
        await seat(id, people[role], role);
      }
      const suspended = await person();
      await seat(id, suspended, 'hq_admin');
      await q(
        `UPDATE giving_admins SET lapse_suspended_at = now() WHERE user_id = $1`,
        [suspended],
      );
      const removed = await person();
      await seat(id, removed, 'hq_admin');
      await q(
        `UPDATE giving_admins SET removed_at = now() WHERE user_id = $1`,
        [removed],
      );
      const stranger = await person();
      assert.equal(
        (await addGivingCategory(db, people.hq_admin, id, input('hq-added')))
          .slug,
        'hq-added',
      );
      for (const who of [
        people.finance,
        people.viewer,
        suspended,
        removed,
        stranger,
      ])
        assert.equal(
          await errorOf(addGivingCategory(db, who, id, input('nope'))),
          'NOT_A_GIVING_ADMIN',
        );
      // Reading: Finance and Viewer see categories; the others see nothing.
      for (const who of [people.finance, people.viewer])
        assert.ok((await listGivingCategories(db, who, id, {})).length > 6);
      for (const who of [suspended, removed, stranger])
        assert.equal(
          await errorOf(listGivingCategories(db, who, id, {})),
          'NOT_A_GIVING_ADMIN',
        );
      assert.equal(
        await errorOf(listGivingCategories(db, ADA.userId, 'not-a-uuid', {})),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'a suspended organisation can be read but not changed',
    async () => {
      const id = await setUp();
      await plan(id, 'pro');
      const [first] = await listGivingCategories(db, ADA.userId, id, {});
      await q(
        `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
        [id],
      );
      assert.equal(
        (await listGivingCategories(db, ADA.userId, id, {})).length,
        6,
      );
      for (const call of [
        () => addGivingCategory(db, ADA.userId, id, input('mission')),
        () => updateGivingCategory(db, ADA.userId, id, first.id, { name: 'x' }),
        () => reorderGivingCategories(db, ADA.userId, id, [first.id]),
        () => archiveGivingCategory(db, ADA.userId, id, first.id),
        () => deleteGivingCategory(db, ADA.userId, id, first.id),
      ])
        assert.equal(await errorOf(call()), 'GIVING_ORGANISATION_SUSPENDED');
    },
  );

  await t.test(
    'two adds racing for the last Free place: one wins (the organisation row is locked)',
    async () => {
      const id = await setUp();
      const [last] = await listGivingCategories(db, ADA.userId, id, {});
      await updateGivingCategory(db, ADA.userId, id, last.id, { hidden: true });
      const results = await Promise.all(
        ['race-a', 'race-b', 'race-c'].map((slug) =>
          errorOf(addGivingCategory(db, ADA.userId, id, input(slug))),
        ),
      );
      assert.deepEqual(results.filter((r) => r === 'resolved').length, 1);
      assert.deepEqual(
        results.filter((r) => r === 'GIVING_CATEGORY_LIMIT').length,
        2,
      );
      assert.equal(
        await db.transaction((tx) => activeCategoryCount(tx, id)),
        6,
      );
    },
  );

  await t.test(
    'an un-hide racing an add for the last place: one wins',
    async () => {
      const id = await setUp();
      const [a, b] = await listGivingCategories(db, ADA.userId, id, {});
      await updateGivingCategory(db, ADA.userId, id, a.id, { hidden: true });
      await updateGivingCategory(db, ADA.userId, id, b.id, { hidden: true });
      await addGivingCategory(db, ADA.userId, id, input('filler'));
      const results = await Promise.all([
        errorOf(
          updateGivingCategory(db, ADA.userId, id, a.id, { hidden: false }),
        ),
        errorOf(
          updateGivingCategory(db, ADA.userId, id, b.id, { hidden: false }),
        ),
      ]);
      assert.equal(results.filter((r) => r === 'resolved').length, 1);
      assert.equal(
        await db.transaction((tx) => activeCategoryCount(tx, id)),
        6,
      );
    },
  );

  await t.test(
    'a slug row always belongs to its category\u2019s own organisation, at add and at update (no key checks it since 0137)',
    async () => {
      const id = await setUp();
      await assert.rejects(
        addGivingCategory(db, ADA.userId, id, input('mission')),
        { code: 'GIVING_CATEGORY_LIMIT' },
      );
      assert.equal((await slugRows(id, 'mission')).length, 0);
      await plan(id, 'pro');
      const created = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('mission'),
      );
      const [first] = await listGivingCategories(db, ADA.userId, id, {});
      await updateGivingCategory(db, ADA.userId, id, first.id, {
        slug: 'moved',
      });
      const mismatched = await q(
        `SELECT s.slug FROM giving_slugs s JOIN giving_categories c ON c.id = s.category_id
          WHERE s.organisation_id <> c.organisation_id`,
      );
      assert.deepEqual(mismatched, []);
      const rows = await q(
        `SELECT s.slug, c.slug AS category_slug FROM giving_slugs s
           JOIN giving_categories c ON c.id = s.category_id AND c.organisation_id = s.organisation_id
          WHERE s.organisation_id = $1 AND s.category_id IN ($2, $3)
          ORDER BY s.slug`,
        [id, created.id, first.id],
      );
      assert.deepEqual(
        rows.map((r) => [r.slug, r.category_slug]),
        [
          ['mission', 'mission'],
          ['moved', 'moved'],
        ],
      );
    },
  );

  await t.test(
    'un-hiding a category at a closed branch is refused as adding is',
    async () => {
      const id = await setUp();
      await plan(id, 'pro', true);
      const ikeja = await branch(id, 'ikeja');
      const hall = await addGivingCategory(
        db,
        ADA.userId,
        id,
        input('hall', { branchId: ikeja }),
      );
      await updateGivingCategory(db, ADA.userId, id, hall.id, { hidden: true });
      await q(`UPDATE giving_branches SET closed_at = now() WHERE id = $1`, [
        ikeja,
      ]);
      assert.equal(
        await errorOf(
          updateGivingCategory(db, ADA.userId, id, hall.id, { hidden: false }),
        ),
        'GIVING_BRANCH_UNAVAILABLE',
      );
      await updateGivingCategory(db, ADA.userId, id, hall.id, { name: 'Hall' });
      await q(`UPDATE giving_branches SET closed_at = NULL WHERE id = $1`, [
        ikeja,
      ]);
      const shown = await updateGivingCategory(db, ADA.userId, id, hall.id, {
        hidden: false,
      });
      assert.equal(shown.hidden, false);
    },
  );

  await t.test(
    'archiving twice is quiet and writes one audit row',
    async () => {
      const id = await setUp();
      const [first] = await listGivingCategories(db, ADA.userId, id, {});
      await archiveGivingCategory(db, ADA.userId, id, first.id);
      await archiveGivingCategory(db, ADA.userId, id, first.id);
      assert.deepEqual(await audit(id), ['category.archive']);
    },
  );
});
