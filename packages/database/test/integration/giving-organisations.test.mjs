import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  givingAdminOf,
  givingImageFor,
  managedGivingImage,
  myGivingRoles,
  organisationDetail,
  registerOrganisation,
  setGivingImage,
  updateOrganisation,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 3: registering an organisation, its profile, logo and cover. Every refusal to
// someone who isn't an admin reads like an unknown organisation (as Business's rule 2).

const [ADA, TOBI] = DEMO_PROFILES;
const STRANGER = '00000000-0000-7000-8000-00000000f00d';

const registration = (overrides = {}) => ({
  name: 'Test Assembly',
  slug: `test-${randomUUID().slice(0, 8)}`,
  type: 'church',
  contactName: 'Test Contact',
  contactEmail: 'contact@example.com',
  ...overrides,
});

const codeOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return 'resolved';
};

const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 test-bytes');

test('giving organisations', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const setUp = async () => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    await q(
      `INSERT INTO users (id, phone_e164) VALUES ($1, '+2348000000999')`,
      [STRANGER],
    );
  };
  const counts = async () =>
    Object.fromEntries(
      await Promise.all(
        [
          'giving_organisations',
          'giving_admins',
          'giving_categories',
          'giving_slugs',
          'issues',
        ].map(async (table) => [
          table,
          (await q(`SELECT count(*)::int AS n FROM ${table}`))[0].n,
        ]),
      ),
    );
  const verify = (organisationId) =>
    q(
      `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
      [organisationId],
    );
  const addAdmin = (organisationId, userId, role) =>
    q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), organisationId, userId, role],
    );

  await t.test(
    'registering with giving_collect off starts on direct; with it on, on You collect',
    async () => {
      await setUp();
      const setSwitch = (enabled) =>
        q(
          `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
           VALUES ('giving_collect', $1, 'staff', now(), 'Set by a test')
           ON CONFLICT (key) DO UPDATE SET enabled = $1`,
          [enabled],
        );
      const routeOf = async (id) =>
        (
          await q(
            `SELECT giving_route FROM giving_organisations WHERE id = $1`,
            [id],
          )
        )[0].giving_route;
      await setSwitch(false);
      const off = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      assert.equal(await routeOf(off.id), 'direct');
      await setSwitch(true);
      const on = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      assert.equal(await routeOf(on.id), 'collect');
    },
  );

  await t.test(
    'registering makes a pending organisation, its owner, six default categories with slugs, default quick picks and one giving_waiting issue',
    async () => {
      await setUp();
      const input = registration({ description: 'A test congregation.' });
      const detail = await registerOrganisation(database.db, ADA.userId, input);
      assert.equal(detail.status, 'pending');
      assert.equal(detail.slug, input.slug);
      assert.equal(detail.name, 'Test Assembly');
      assert.equal(detail.type, 'church');
      assert.equal(detail.verification, 'not_started');
      assert.equal(detail.plan, 'free');
      assert.equal(detail.branchesOn, false);
      assert.equal(detail.askName, false);
      assert.equal(detail.otherAsksPurpose, false);
      assert.equal(detail.role, 'owner');
      assert.equal(detail.studioStyle, 'classic');
      assert.equal(detail.logoPath, null);
      assert.equal(detail.coverPath, null);
      assert.deepEqual(detail.quickPicksMinor, ['200000', '500000', '1000000']);
      assert.deepEqual(detail.links, { page: `/give/${input.slug}` });

      const [org] = await q(
        `SELECT status, created_by, quick_picks_minor, country FROM giving_organisations WHERE id = $1`,
        [detail.id],
      );
      assert.deepEqual(org, {
        status: 'pending',
        created_by: ADA.userId,
        quick_picks_minor: ['200000', '500000', '1000000'],
        country: 'NG',
      });
      const admins = await q(
        `SELECT user_id, role, branch_id FROM giving_admins WHERE organisation_id = $1`,
        [detail.id],
      );
      assert.deepEqual(admins, [
        { user_id: ADA.userId, role: 'owner', branch_id: null },
      ]);
      const categories = await q(
        `SELECT c.slug, c.name, c.icon, c.position, c.branch_id, s.category_id = c.id AS slug_row
           FROM giving_categories c
           LEFT JOIN giving_slugs s ON s.organisation_id = c.organisation_id AND s.slug = c.slug
          WHERE c.organisation_id = $1 ORDER BY c.position`,
        [detail.id],
      );
      assert.deepEqual(
        categories.map((c) => [c.position, c.slug, c.name, c.slug_row]),
        [
          [0, 'tithe', 'Tithe', true],
          [1, 'offering', 'Offering', true],
          [2, 'thanksgiving', 'Thanksgiving', true],
          [3, 'building-project', 'Building Project', true],
          [4, 'welfare', 'Welfare', true],
          [5, 'other', 'Other', true],
        ],
      );
      assert.ok(categories.every((c) => c.branch_id === null));
      const issues = await q(
        `SELECT kind, status, dedupe_key, subject, summary FROM issues WHERE kind = 'giving_waiting'`,
      );
      assert.equal(issues.length, 1);
      assert.equal(issues[0].status, 'open');
      assert.equal(issues[0].dedupe_key, `giving_waiting:${detail.id}`);
      // Ids only: never the organisation's name, contact or description.
      assert.equal(issues[0].subject.organisationId, detail.id);
      assert.equal(issues[0].subject.userId, ADA.userId);
      for (const value of Object.values(issues[0].subject))
        assert.match(String(value), /^[0-9a-f-]{36}$/);
      assert.doesNotMatch(
        JSON.stringify(issues[0]),
        /Test Assembly|Test Contact|contact@example|congregation/,
      );
    },
  );

  await t.test(
    'registering needs a proven email (EMAIL_VERIFICATION_REQUIRED)',
    async () => {
      await setUp();
      assert.equal(
        await codeOf(
          registerOrganisation(database.db, TOBI.userId, registration()),
        ),
        'EMAIL_VERIFICATION_REQUIRED',
      );
      assert.equal((await counts()).giving_organisations, 0);
    },
  );

  await t.test(
    'a reserved word, a staff-reserved name or a taken slug is refused and nothing is written',
    async () => {
      await setUp();
      assert.equal(
        await codeOf(
          registerOrganisation(
            database.db,
            ADA.userId,
            registration({ slug: 'give' }),
          ),
        ),
        'GIVING_SLUG_RESERVED',
      );
      await q(
        `INSERT INTO handle_reservations (id, handle_lower, source, reason, reserved_by, reserved_at)
         VALUES ($1, 'kept4brand', 'staff', 'Test reservation', $2, now())`,
        [randomUUID(), ADA.userId],
      );
      assert.equal(
        await codeOf(
          registerOrganisation(
            database.db,
            ADA.userId,
            registration({ slug: 'kept4brand' }),
          ),
        ),
        'GIVING_SLUG_RESERVED',
      );
      // A released reservation no longer keeps the name.
      await q(
        `UPDATE handle_reservations SET released_at = now(), released_by = $1, release_reason = 'Test release'`,
        [ADA.userId],
      );
      await registerOrganisation(
        database.db,
        ADA.userId,
        registration({ slug: 'kept4brand' }),
      );
      const before = await counts();
      assert.equal(
        await codeOf(
          registerOrganisation(
            database.db,
            ADA.userId,
            registration({ slug: 'kept4brand', name: 'Another' }),
          ),
        ),
        'GIVING_SLUG_TAKEN',
      );
      assert.deepEqual(await counts(), before);
    },
  );

  await t.test(
    'once verified, the slug and name are locked; description and contacts still change and are audited',
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      // While pending, the owner may change both.
      const renamed = await updateOrganisation(database.db, ADA.userId, id, {
        name: 'Test Assembly Two',
        slug: `two-${randomUUID().slice(0, 8)}`,
      });
      assert.equal(renamed.name, 'Test Assembly Two');
      await verify(id);
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, ADA.userId, id, {
            slug: 'another-slug',
          }),
        ),
        'GIVING_SLUG_LOCKED',
      );
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, ADA.userId, id, {
            name: 'Renamed',
          }),
        ),
        'GIVING_NAME_LOCKED',
      );
      // The same slug and name as now are no change.
      await updateOrganisation(database.db, ADA.userId, id, {
        slug: renamed.slug,
        name: renamed.name,
      });
      const before = (
        await q(
          `SELECT count(*)::int AS n FROM giving_audit_events WHERE organisation_id = $1 AND action = 'profile.change'`,
          [id],
        )
      )[0].n;
      const changed = await updateOrganisation(database.db, ADA.userId, id, {
        description: 'Now with a description.',
        contactName: 'New Contact',
        contactEmail: 'new@example.com',
        contactPhone: '+234 800 000 0000',
      });
      assert.equal(changed.description, 'Now with a description.');
      assert.deepEqual(changed.contact, {
        name: 'New Contact',
        email: 'new@example.com',
        phone: '+234 800 000 0000',
      });
      const audits = await q(
        `SELECT actor_user_id, action FROM giving_audit_events WHERE organisation_id = $1 AND action = 'profile.change'`,
        [id],
      );
      assert.equal(audits.length, before + 1);
      assert.equal(audits.at(-1).actor_user_id, ADA.userId);
    },
  );

  await t.test(
    "the type is the owner's to change while pending, and locked once verified (G-R27)",
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration({ type: 'church' }),
      );
      const changed = await updateOrganisation(database.db, ADA.userId, id, {
        type: 'ngo_charity',
      });
      assert.equal(changed.type, 'ngo_charity');
      await verify(id);
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, ADA.userId, id, { type: 'church' }),
        ),
        'GIVING_TYPE_LOCKED',
      );
      // The same type as now is no change.
      await updateOrganisation(database.db, ADA.userId, id, {
        type: 'ngo_charity',
      });
      const [row] = await q(
        `SELECT type FROM giving_organisations WHERE id = $1`,
        [id],
      );
      assert.equal(row.type, 'ngo_charity');
    },
  );

  await t.test(
    'a seat removed while the update waits for the organisation lock commits nothing',
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration({ description: 'Before.' }),
      );
      await addAdmin(id, TOBI.userId, 'hq_admin');
      const holder = await database.pool.connect();
      try {
        await holder.query('BEGIN');
        await holder.query(
          `SELECT id FROM giving_organisations WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const pending = codeOf(
          updateOrganisation(database.db, TOBI.userId, id, {
            description: 'After.',
          }),
        );
        // Let the update pass its first seat check and queue on the lock.
        for (let i = 0; i < 50; i += 1) {
          const [waiting] = await q(
            `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          if (waiting.n > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const [queued] = await q(
          `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        assert.equal(queued.n, 1, 'the update waits on the organisation lock');
        await holder.query(
          `UPDATE giving_admins SET removed_at = now() WHERE user_id = $1 AND organisation_id = $2`,
          [TOBI.userId, id],
        );
        await holder.query('COMMIT');
        assert.equal(await pending, 'NOT_A_GIVING_ADMIN');
      } finally {
        holder.release();
      }
      const [row] = await q(
        `SELECT description FROM giving_organisations WHERE id = $1`,
        [id],
      );
      assert.equal(row.description, 'Before.');
    },
  );

  await t.test(
    'a quick pick below the platform minimum is refused; at it, saved',
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, ADA.userId, id, {
            quickPicksMinor: ['199999', '500000', '1000000'],
          }),
        ),
        'GIVING_QUICK_PICK_TOO_SMALL',
      );
      const saved = await updateOrganisation(database.db, ADA.userId, id, {
        quickPicksMinor: ['200000', '300000', '2500000'],
        askName: true,
        otherAsksPurpose: true,
      });
      assert.deepEqual(saved.quickPicksMinor, ['200000', '300000', '2500000']);
      assert.equal(saved.askName, true);
      assert.equal(saved.otherAsksPurpose, true);
    },
  );

  await t.test(
    'an HQ admin edits the profile but not the slug; a stranger reads like an unknown id',
    async () => {
      await setUp();
      const { id, slug } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      await addAdmin(id, TOBI.userId, 'hq_admin');
      const edited = await updateOrganisation(database.db, TOBI.userId, id, {
        description: 'Edited by an HQ admin.',
      });
      assert.equal(edited.description, 'Edited by an HQ admin.');
      assert.equal(edited.role, 'hq_admin');
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, TOBI.userId, id, {
            slug: 'hq-admin-slug',
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, TOBI.userId, id, { name: 'X' }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      // G-R27: the type is checked by TipMe too, so it is the owner's alone.
      assert.equal(
        await codeOf(
          updateOrganisation(database.db, TOBI.userId, id, { type: 'mosque' }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      const [row] = await q(
        `SELECT slug FROM giving_organisations WHERE id = $1`,
        [id],
      );
      assert.equal(row.slug, slug);
      assert.equal(
        await codeOf(organisationDetail(database.db, STRANGER, id)),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await codeOf(organisationDetail(database.db, STRANGER, randomUUID())),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await codeOf(organisationDetail(database.db, STRANGER, 'not-a-uuid')),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'givingAdminOf counts only open seats that a lapse has not suspended (G-R12)',
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      await addAdmin(id, TOBI.userId, 'hq_admin');
      const seat = await givingAdminOf(database.db, TOBI.userId, id, {
        action: 'edit_profile',
      });
      assert.equal(seat.role, 'hq_admin');
      assert.equal(seat.plan, 'free');
      assert.equal(seat.branchId, null);
      assert.equal(
        await codeOf(
          givingAdminOf(database.db, TOBI.userId, id, {
            action: 'manage_verification_plan',
          }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      await q(
        `UPDATE giving_admins SET lapse_suspended_at = now() WHERE user_id = $1`,
        [TOBI.userId],
      );
      assert.equal(
        await codeOf(
          givingAdminOf(database.db, TOBI.userId, id, { action: 'view_all' }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
      assert.equal(
        await codeOf(organisationDetail(database.db, TOBI.userId, id)),
        'NOT_A_GIVING_ADMIN',
      );
      assert.deepEqual(
        (await myGivingRoles(database.db, TOBI.userId)).organisations,
        [],
      );
      await q(
        `UPDATE giving_admins SET lapse_suspended_at = NULL, removed_at = now() WHERE user_id = $1`,
        [TOBI.userId],
      );
      assert.equal(
        await codeOf(
          givingAdminOf(database.db, TOBI.userId, id, { action: 'view_all' }),
        ),
        'NOT_A_GIVING_ADMIN',
      );
    },
  );

  await t.test(
    'myGivingRoles lists the organisations an account administers, with its role',
    async () => {
      await setUp();
      const { id, slug } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration({ name: 'Test Assembly' }),
      );
      assert.deepEqual(await myGivingRoles(database.db, ADA.userId), {
        organisations: [
          { id, slug, name: 'Test Assembly', role: 'owner', logoPath: null },
        ],
      });
      assert.deepEqual(await myGivingRoles(database.db, TOBI.userId), {
        organisations: [],
      });
    },
  );

  await t.test(
    'a logo and a cover: a new version each time, served publicly only once verified, to admins always',
    async () => {
      await setUp();
      const { id } = await registerOrganisation(
        database.db,
        ADA.userId,
        registration(),
      );
      assert.equal(
        await codeOf(setGivingImage(database.db, STRANGER, id, 'logo', WEBP)),
        'NOT_A_GIVING_ADMIN',
      );
      const first = await setGivingImage(
        database.db,
        ADA.userId,
        id,
        'logo',
        WEBP,
      );
      assert.equal(first.path, `/v1/giving-images/${id}/logo/1.webp`);
      const second = await setGivingImage(
        database.db,
        ADA.userId,
        id,
        'logo',
        WEBP,
      );
      assert.equal(second.path, `/v1/giving-images/${id}/logo/2.webp`);
      const cover = await setGivingImage(
        database.db,
        ADA.userId,
        id,
        'cover',
        WEBP,
      );
      assert.equal(cover.path, `/v1/giving-images/${id}/cover/1.webp`);
      const detail = await organisationDetail(database.db, ADA.userId, id);
      assert.equal(detail.logoPath, second.path);
      assert.equal(detail.coverPath, cover.path);

      // Pending: no public image, but the admin's preview works (G-R14).
      assert.equal(await givingImageFor(database.db, id, 'logo', 2), null);
      assert.deepEqual(
        await managedGivingImage(database.db, ADA.userId, id, 'logo'),
        WEBP,
      );
      assert.equal(
        await codeOf(managedGivingImage(database.db, STRANGER, id, 'logo')),
        'NOT_A_GIVING_ADMIN',
      );
      await verify(id);
      assert.deepEqual(await givingImageFor(database.db, id, 'logo', 2), WEBP);
      // An old version's address stops working.
      assert.equal(await givingImageFor(database.db, id, 'logo', 1), null);
      assert.deepEqual(await givingImageFor(database.db, id, 'cover', 1), WEBP);
      // The account menu shows a verified organisation's logo.
      assert.equal(
        (await myGivingRoles(database.db, ADA.userId)).organisations[0]
          .logoPath,
        second.path,
      );
      const audits = await q(
        `SELECT count(*)::int AS n FROM giving_audit_events WHERE organisation_id = $1 AND action = 'profile.change'`,
        [id],
      );
      assert.equal(audits[0].n, 3);
    },
  );
});
