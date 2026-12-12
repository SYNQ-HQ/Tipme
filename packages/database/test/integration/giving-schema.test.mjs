import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DEMO_PROFILES } from '../../dist/index.js';
import { ADA, useDatabase } from './helpers.mjs';

// TipMe Giving, phase 1 Task 2: what the database itself refuses, so no lane can write it wrongly.

const ADA_USER = DEMO_PROFILES[0].userId;
const TOBI_USER = DEMO_PROFILES[1].userId;
const refused = (promise, name) =>
  assert.rejects(promise, (error) => {
    assert.match(String(error.constraint ?? error.message), name);
    return true;
  });

test('giving schema', async (t) => {
  const database = await useDatabase(t);
  const q = (text, values) => database.pool.query(text, values);
  const organisation = async (values = {}) => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_organisations (id, slug, name, type, contact_name, contact_email, country, status, verified_at, suspended_at, suspended_reason, quick_picks_minor, created_by)
       VALUES ($1, $2, $3, $4, 'Pastor Ade', 'office@example.org', $5, $6, $7, $8, $9, '{100000,500000,1000000}', $10)`,
      [
        id,
        values.slug ?? `org-${randomUUID().slice(0, 8)}`,
        values.name ?? 'Grace Chapel',
        values.type ?? 'church',
        values.country ?? 'NG',
        values.status ?? 'pending',
        values.verifiedAt ?? null,
        values.suspendedAt ?? null,
        values.suspendedReason ?? null,
        ADA_USER,
      ],
    );
    return id;
  };
  const admin = (organisationId, values) =>
    q(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id, added_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        randomUUID(),
        organisationId,
        values.userId ?? TOBI_USER,
        values.role,
        values.branchId ?? null,
        ADA_USER,
      ],
    );
  const branch = async (organisationId, slug = 'ikeja') => {
    const id = randomUUID();
    await q(
      `INSERT INTO giving_branches (id, organisation_id, slug, name, city) VALUES ($1, $2, $3, 'Ikeja', 'Lagos')`,
      [id, organisationId, slug],
    );
    return id;
  };

  await t.test(
    'a branch and a category share one slug namespace; a slug names exactly one of them',
    async () => {
      await database.fresh();
      const organisationId = await organisation();
      const branchId = await branch(organisationId, 'ikeja');
      const categoryId = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position) VALUES ($1, $2, 'ikeja', 'Ikeja fund', 'coins', 0)`,
        [categoryId, organisationId],
      );
      await q(
        `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, 'ikeja', $2)`,
        [organisationId, branchId],
      );
      await refused(
        q(
          `INSERT INTO giving_slugs (organisation_id, slug, category_id) VALUES ($1, 'ikeja', $2)`,
          [organisationId, categoryId],
        ),
        /giving_slugs_organisation_id_slug_pk/,
      );
      await refused(
        q(
          `INSERT INTO giving_slugs (organisation_id, slug, branch_id, category_id) VALUES ($1, 'both', $2, $3)`,
          [organisationId, branchId, categoryId],
        ),
        /giving_slugs_one_target/,
      );
      await refused(
        q(
          `INSERT INTO giving_slugs (organisation_id, slug) VALUES ($1, 'none')`,
          [organisationId],
        ),
        /giving_slugs_one_target/,
      );
      for (const slug of ['', 'a'.repeat(31), 'Yellow', '-x', 'x-'])
        await refused(
          q(
            `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, $2, $3)`,
            [organisationId, slug, branchId],
          ),
          /giving_slugs_slug/,
        );
    },
  );

  await t.test('organisation rules: slug, country, status, type', async () => {
    await database.fresh();
    for (const slug of [
      'ab',
      'a'.repeat(41),
      'Grace',
      '-grace',
      'grace-',
      'a_b',
    ])
      await refused(organisation({ slug }), /giving_organisations_slug/);
    await refused(
      organisation({ country: 'GH' }),
      /giving_organisations_country/,
    );
    await refused(organisation({ type: 'club' }), /giving_organisations_type/);
    await refused(organisation({ name: '' }), /giving_organisations_name/);
    // Suspended needs both stamps and a reason; a verified or suspended one was verified first.
    await refused(
      organisation({ status: 'suspended' }),
      /giving_organisations_suspended/,
    );
    await refused(
      organisation({ status: 'verified' }),
      /giving_organisations_verified/,
    );
    await organisation({ slug: 'grace-chapel' });
    await refused(
      organisation({ slug: 'grace-chapel' }),
      /giving_organisations_slug_unique/,
    );
    await organisation({
      status: 'suspended',
      verifiedAt: new Date(),
      suspendedAt: new Date(),
      suspendedReason: 'Reported',
    });
  });

  await t.test(
    'admins: one open owner, one open row per person, a branch only for a branch admin',
    async () => {
      await database.fresh();
      const organisationId = await organisation();
      const branchId = await branch(organisationId);
      await admin(organisationId, { role: 'owner', userId: ADA_USER });
      await refused(
        admin(organisationId, { role: 'owner', userId: TOBI_USER }),
        /giving_admins_one_owner/,
      );
      await refused(
        admin(organisationId, { role: 'branch_admin' }),
        /giving_admins_branch/,
      );
      await refused(
        admin(organisationId, { role: 'viewer', branchId }),
        /giving_admins_branch/,
      );
      await refused(
        admin(organisationId, { role: 'janitor' }),
        /giving_admins_role/,
      );
      await admin(organisationId, { role: 'branch_admin', branchId });
      await refused(
        admin(organisationId, { role: 'finance' }),
        /giving_admins_open/,
      );
      // Once removed, the owner seat and the person's seat are free again.
      await q(
        `UPDATE giving_admins SET removed_at = now() WHERE role = 'owner'`,
      );
      await admin(organisationId, { role: 'owner', userId: ADA_USER });
    },
  );

  await t.test('invitations: never an owner, one outcome at most', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const invite = (values) =>
      q(
        `INSERT INTO giving_invitations (id, organisation_id, role, target, email_lower, code_sha256, invited_by, expires_at, accepted_at, accepted_by, declined_at)
         VALUES ($1, $2, $3, 'email', 'a@example.org', $4, $5, now() + interval '7 days', $6, $7, $8)`,
        [
          randomUUID(),
          organisationId,
          values.role ?? 'viewer',
          randomUUID(),
          ADA_USER,
          values.acceptedAt ?? null,
          values.acceptedBy ?? null,
          values.declinedAt ?? null,
        ],
      );
    await invite({});
    await refused(invite({ role: 'owner' }), /giving_invitations_role/);
    await refused(
      invite({
        acceptedAt: new Date(),
        acceptedBy: TOBI_USER,
        declinedAt: new Date(),
      }),
      /giving_invitations_outcome/,
    );
    await refused(
      invite({ acceptedAt: new Date() }),
      /giving_invitations_outcome/,
    );
  });

  await t.test('verifications and documents', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const verification = (state) =>
      q(
        `INSERT INTO giving_verifications (id, organisation_id, state) VALUES ($1, $2, $3)`,
        [randomUUID(), organisationId, state],
      );
    await verification('approved');
    await verification('draft');
    await refused(verification('submitted'), /giving_verifications_open/);
    await refused(verification('rejected'), /giving_verifications_state/);
    const verificationId = (
      await q(`SELECT id FROM giving_verifications WHERE state = 'draft'`)
    ).rows[0].id;
    const document = (values) =>
      q(
        `INSERT INTO giving_documents (id, verification_id, kind, content_type, size_bytes, bytes, object_key, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          randomUUID(),
          verificationId,
          values.kind ?? 'registration_certificate',
          values.contentType ?? 'application/pdf',
          values.size ?? 1000,
          values.bytes === undefined ? Buffer.from('x') : values.bytes,
          values.objectKey ?? null,
          ADA_USER,
        ],
      );
    await document({});
    await refused(document({ size: 5_242_881 }), /giving_documents_size/);
    await refused(document({ size: 0 }), /giving_documents_size/);
    await refused(
      document({ contentType: 'image/gif' }),
      /giving_documents_content_type/,
    );
    await refused(document({ bytes: null }), /giving_documents_one_place/);
    await refused(document({ objectKey: 'k' }), /giving_documents_one_place/);
    await document({ bytes: null, objectKey: 'k' });
    await refused(document({ kind: 'selfie' }), /giving_documents_kind/);
  });

  await t.test('images keep exactly one of bytes or object key', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const image = (kind, bytes, objectKey) =>
      q(
        `INSERT INTO giving_images (organisation_id, kind, version, bytes, object_key) VALUES ($1, $2, 1, $3, $4)`,
        [organisationId, kind, bytes, objectKey],
      );
    await image('logo', Buffer.from('x'), null);
    await refused(
      image('logo', Buffer.from('x'), null),
      /giving_images_organisation_id_kind_pk/,
    );
    await refused(image('cover', null, null), /giving_images_one_place/);
    await refused(
      image('banner', Buffer.from('x'), null),
      /giving_images_kind/,
    );
  });

  await t.test('gifts', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const categoryId = randomUUID();
    await q(
      `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position) VALUES ($1, $2, 'tithe', 'Tithe', 'coins', 0)`,
      [categoryId, organisationId],
    );
    const gift = (values = {}) =>
      q(
        `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, status, failure, source, provider, provider_reference, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'qr', 'mock', $9, $10)`,
        [
          randomUUID(),
          organisationId,
          categoryId,
          values.reference ?? randomUUID(),
          values.amount ?? 100000,
          values.currency ?? 'NGN',
          values.status ?? 'pending',
          values.failure ?? null,
          values.providerReference ?? null,
          values.idempotencyKey ?? randomUUID(),
        ],
      );
    await gift();
    await refused(gift({ amount: 0 }), /giving_gifts_amount/);
    await refused(gift({ currency: 'USD' }), /giving_gifts_currency/);
    await refused(gift({ status: 'lost' }), /giving_gifts_status/);
    await refused(gift({ failure: 'bad_luck' }), /giving_gifts_failure/);
    await refused(
      gift({ reference: 'r1' }).then(() => gift({ reference: 'r1' })),
      /giving_gifts_reference_unique/,
    );
  });

  await t.test(
    'gift route and money snapshot: priced together, collect gifts priced, one charge reference',
    async () => {
      await database.fresh();
      const organisationId = await organisation();
      const categoryId = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position) VALUES ($1, $2, 'tithe', 'Tithe', 'coins', 0)`,
        [categoryId, organisationId],
      );
      const gift = (values = {}) =>
        q(
          `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, source, provider, idempotency_key, route, fee_bps, fee_minor, organisation_minor, charge_reference)
           VALUES ($1, $2, $3, $4, $5, 'NGN', 'qr', 'mock', $6, $7, $8, $9, $10, $11)`,
          [
            randomUUID(),
            organisationId,
            categoryId,
            randomUUID(),
            values.amount ?? 100000,
            randomUUID(),
            values.route ?? 'direct',
            values.feeBps ?? null,
            values.fee ?? null,
            values.organisation ?? null,
            values.chargeReference ?? null,
          ],
        );
      // A phase 1 row: direct, no snapshot.
      await gift();
      await gift({
        route: 'collect',
        feeBps: 300,
        fee: 3000,
        organisation: 97000,
      });
      await refused(gift({ route: 'collect' }), /giving_gifts_collect_priced/);
      await refused(
        gift({ feeBps: 300, fee: 3000, organisation: 96000 }),
        /giving_gifts_price/,
      );
      await refused(gift({ fee: 3000 }), /giving_gifts_price/);
      await refused(gift({ route: 'other' }), /giving_gifts_route/);
      await gift({ chargeReference: 'charge-1' });
      await refused(
        gift({ chargeReference: 'charge-1' }),
        /giving_gifts_charge_reference/,
      );
      await gift();
    },
  );

  await t.test(
    'an organisation holds one merchant and one receive-only account, never two of a kind',
    async () => {
      const organisationId = await organisation();
      const account = (values = {}) =>
        q(
          `INSERT INTO payment_accounts (id, organisation_id, profile_id, provider, environment, status, receive_only)
           VALUES ($1, $2, $3, 'bachs', $4, 'CREATING', $5)`,
          [
            randomUUID(),
            values.organisationId === undefined
              ? organisationId
              : values.organisationId,
            values.profileId ?? null,
            values.environment ?? 'sandbox',
            values.receiveOnly ?? false,
          ],
        );
      await account();
      await account({ receiveOnly: true });
      const kind = /payment_accounts_organisation_provider_environment_kind/;
      await refused(account(), kind);
      await refused(account({ receiveOnly: true }), kind);
      await account({ environment: 'live' });
    },
  );

  await t.test('an account has exactly one owner', async () => {
    const organisationId = await organisation();
    const account = (organisation, profileId) =>
      q(
        `INSERT INTO payment_accounts (id, organisation_id, profile_id, provider, environment, status)
         VALUES ($1, $2, $3, 'bachs', 'sandbox', 'CREATING')`,
        [randomUUID(), organisation, profileId],
      );
    await refused(account(organisationId, ADA), /payment_accounts_owner/);
    await refused(account(null, null), /payment_accounts_owner/);
  });

  await t.test(
    'after the migration only the owner role holds giving.route and giving.fees',
    async () => {
      // A fresh test database has no roles yet, so make an owner and a support role, then run
      // the migration's own grant (its last statement) twice: the owner gets both, and only it.
      await q(
        `INSERT INTO roles (id, name, system) VALUES ('owner', 'Owner', true), ('support-test', 'Support test', false)
         ON CONFLICT DO NOTHING`,
      );
      const file = await readFile(
        new URL('../../drizzle/0154_giving_org_accounts.sql', import.meta.url),
        'utf8',
      );
      const grant = file.slice(
        file.lastIndexOf('INSERT INTO role_permissions'),
      );
      await q(grant);
      await q(grant);
      for (const permission of ['giving.route', 'giving.fees']) {
        const { rows } = await q(
          `SELECT role_id FROM role_permissions WHERE permission = $1`,
          [permission],
        );
        assert.deepEqual(
          rows.map((row) => row.role_id),
          ['owner'],
          permission,
        );
      }
    },
  );

  await t.test('an organisation route is direct or collect', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const [{ giving_route: route }] = (
      await q(`SELECT giving_route FROM giving_organisations WHERE id = $1`, [
        organisationId,
      ])
    ).rows;
    assert.equal(route, 'direct');
    await refused(
      q(
        `UPDATE giving_organisations SET giving_route = 'other' WHERE id = $1`,
        [organisationId],
      ),
      /giving_organisations_route/,
    );
  });

  await t.test('audit events accept only the listed actions', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const audit = (action) =>
      q(
        `INSERT INTO giving_audit_events (id, organisation_id, action) VALUES ($1, $2, $3)`,
        [randomUUID(), organisationId, action],
      );
    await audit('category.delete');
    await refused(audit('category.explode'), /giving_audit_events_action/);
  });

  await t.test('settings are history: never edited or deleted', async () => {
    await database.fresh();
    await q(
      `INSERT INTO giving_settings (id, grace_days, required_documents, effective_from, reason) VALUES ($1, 14, '{registration_certificate}', now(), 'Launch')`,
      [randomUUID()],
    );
    await refused(
      q(
        `INSERT INTO giving_settings (id, grace_days, required_documents, effective_from, reason) VALUES ($1, 0, '{}', now(), 'x')`,
        [randomUUID()],
      ),
      /giving_settings_grace_days/,
    );
    await refused(
      q(
        `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason) VALUES ($1, 14, 0, '{}', now(), 'x')`,
        [randomUUID()],
      ),
      /giving_settings_max_gift/,
    );
    await refused(q(`UPDATE giving_settings SET grace_days = 30`), /./);
    await refused(q(`DELETE FROM giving_settings`), /./);
    await refused(q(`TRUNCATE giving_settings`), /./);
  });

  await t.test('a giving_waiting issue can be raised', async () => {
    await database.fresh();
    await q(
      `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
       VALUES ($1, $2, 'giving_waiting', 'info', '{"type":"giving"}', 'An organisation is waiting', now())`,
      [randomUUID(), randomUUID()],
    );
  });

  await t.test(
    'audit events are history: never edited, deleted or truncated',
    async () => {
      await database.fresh();
      const organisationId = await organisation();
      await q(
        `INSERT INTO giving_audit_events (id, organisation_id, action) VALUES ($1, $2, 'category.add')`,
        [randomUUID(), organisationId],
      );
      await refused(
        q(`UPDATE giving_audit_events SET action = 'category.change'`),
        /append-only|forbid|not allowed|cannot/i,
      );
      await refused(
        q(`DELETE FROM giving_audit_events`),
        /append-only|forbid|not allowed|cannot/i,
      );
      await refused(q(`TRUNCATE giving_audit_events`), /truncate/i);
      // A test reset still empties it (history-table opt-in).
      await database.reset();
      assert.equal(await database.count('giving_audit_events'), 0);
    },
  );

  await t.test(
    'everything a row points at belongs to its own organisation',
    async () => {
      await database.fresh();
      const a = await organisation();
      const b = await organisation();
      const branchB = await branch(b, 'ikeja');
      const categoryB = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position) VALUES ($1, $2, 'tithe', 'Tithe', 'coins', 0)`,
        [categoryB, b],
      );
      const gift = (organisationId, branchId, categoryId) =>
        q(
          `INSERT INTO giving_gifts (id, organisation_id, branch_id, category_id, reference, amount_minor, currency, source, provider, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 100000, 'NGN', 'qr', 'mock', $6)`,
          [
            randomUUID(),
            organisationId,
            branchId,
            categoryId,
            randomUUID(),
            randomUUID(),
          ],
        );
      await gift(b, branchB, categoryB);
      await refused(gift(a, null, categoryB), /giving_gifts_category_org/);
      await refused(
        gift(a, branchB, categoryB),
        /giving_gifts_(branch|category)_org/,
      );
      await refused(
        q(
          `INSERT INTO giving_categories (id, organisation_id, branch_id, slug, name, icon, position) VALUES ($1, $2, $3, 'x', 'X', 'coins', 1)`,
          [randomUUID(), a, branchB],
        ),
        /giving_categories_branch_org/,
      );
      await refused(
        q(
          `INSERT INTO giving_slugs (organisation_id, slug, branch_id) VALUES ($1, 'ikeja', $2)`,
          [a, branchB],
        ),
        /giving_slugs_branch_org/,
      );
      // No key from giving_slugs to a category since migration 0137: after verification a deleted
      // category's slug stays taken (ruling G-R31), so the row outlives its category. The
      // operations (giving-categories.ts) always write the category's own organisation.
      await refused(
        admin(a, { role: 'branch_admin', branchId: branchB }),
        /giving_admins_branch_org/,
      );
      await refused(
        q(
          `INSERT INTO giving_invitations (id, organisation_id, role, branch_id, target, code_sha256, invited_by, expires_at)
         VALUES ($1, $2, 'branch_admin', $3, 'link', $4, $5, now() + interval '7 days')`,
          [randomUUID(), a, branchB, randomUUID(), ADA_USER],
        ),
        /giving_invitations_branch_org/,
      );
    },
  );

  await t.test(
    'gift state: successful needs verified_at; failure only on failed; word limits; invitation branch rule; open verification',
    async () => {
      await database.fresh();
      const organisationId = await organisation();
      const categoryId = randomUUID();
      await q(
        `INSERT INTO giving_categories (id, organisation_id, slug, name, icon, position) VALUES ($1, $2, 'tithe', 'Tithe', 'coins', 0)`,
        [categoryId, organisationId],
      );
      const gift = (status, failure, verifiedAt, giverName = null) =>
        q(
          `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency, status, failure, verified_at, giver_name, source, provider, idempotency_key)
         VALUES ($1, $2, $3, $4, 100000, 'NGN', $5, $6, $7, $8, 'qr', 'mock', $9)`,
          [
            randomUUID(),
            organisationId,
            categoryId,
            randomUUID(),
            status,
            failure,
            verifiedAt,
            giverName,
            randomUUID(),
          ],
        );
      await gift('successful', null, new Date());
      await gift('failed', 'declined', null);
      await refused(
        gift('successful', null, null),
        /giving_gifts_successful_verified/,
      );
      await refused(
        gift('pending', 'declined', null),
        /giving_gifts_failure_when_failed/,
      );
      await refused(
        gift('pending', null, null, 'a'.repeat(61)),
        /giving_gifts_words/,
      );
      await gift('pending', null, null, 'a'.repeat(60));

      const invite = (role, branchId) =>
        q(
          `INSERT INTO giving_invitations (id, organisation_id, role, branch_id, target, code_sha256, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, 'link', $5, $6, now() + interval '7 days')`,
          [
            randomUUID(),
            organisationId,
            role,
            branchId,
            randomUUID(),
            ADA_USER,
          ],
        );
      await refused(invite('branch_admin', null), /giving_invitations_role/);
      const branchId = await branch(organisationId);
      await refused(invite('viewer', branchId), /giving_invitations_role/);
      await invite('branch_admin', branchId);

      // The one-open-verification rule holds whichever non-approved state the open row is in.
      const verification = (state) =>
        q(
          `INSERT INTO giving_verifications (id, organisation_id, state) VALUES ($1, $2, $3)`,
          [randomUUID(), organisationId, state],
        );
      await verification('more_needed');
      await refused(verification('draft'), /giving_verifications_open/);
    },
  );

  await t.test('a route switch is kept as written', async () => {
    await database.fresh();
    const organisationId = await organisation();
    const id = randomUUID();
    const insert = (from, to, reason = 'Owner asked') =>
      q(
        `INSERT INTO giving_route_switches (id, organisation_id, from_route, to_route, reason, requested_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, organisationId, from, to, reason, ADA_USER],
      );
    await insert('collect', 'direct');
    await refused(
      q(`UPDATE giving_route_switches SET reason = 'x' WHERE id = $1`, [id]),
      /append-only/,
    );
    await refused(
      q(`DELETE FROM giving_route_switches WHERE id = $1`, [id]),
      /append-only/,
    );
    await refused(q(`TRUNCATE giving_route_switches`), /append-only|truncate/i);
    await refused(insert('direct', 'direct'), /giving_route_switches_routes/);
    await refused(insert('collect', 'bank'), /giving_route_switches_routes/);
    await refused(
      insert('collect', 'direct', ''),
      /giving_route_switches_reason/,
    );
  });

  await t.test('the default route starts as You collect', async () => {
    await database.fresh();
    const row = (route) =>
      q(
        `INSERT INTO giving_settings (id, grace_days, required_documents, effective_from, reason${route ? ', default_route' : ''})
         VALUES ($1, 14, '{}', now(), 'test'${route ? ', $2' : ''}) RETURNING default_route`,
        route ? [randomUUID(), route] : [randomUUID()],
      );
    assert.equal((await row()).rows[0].default_route, 'collect');
    assert.equal((await row('direct')).rows[0].default_route, 'direct');
    await refused(row('bank'), /giving_settings_default_route/);
  });
});
