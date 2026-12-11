import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  givingRequiredDocuments,
  givingSettingsHistory,
  givingSettingsInForce,
  listOpsGivingOrganisations,
  opsGiftByReference,
  opsGivingOverview,
  setGivingDefaultRoute,
  givingDefaultRouteHistory,
  setGivingSettings,
} from '../../dist/index.js';
import { seedGift, seedOrganisation, seedUser } from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 16 (spec §6.7, §8, ruling G-R41): the Giving settings staff set (the grace
// days and the largest gift; the documents are not a setting until O1), and the staff reads behind
// the ops screens: the organisations list, the overview counts and the gift lookup, which never
// answers the giver's name, email or note.

const REASON = 'Agreed with the owner on the support call';
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return 'resolved';
};

test('giving settings and staff reads', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values) =>
    pool.query(text, values).then((result) => result.rows);

  await t.test(
    'no rows: the coded defaults, grace 14 days and no largest gift',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 14,
        maxGiftMinor: null,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingRequiredDocuments(db), [
        'registration_certificate',
        'proof_of_authority',
      ]);
      assert.deepEqual(await givingSettingsHistory(db), []);
    },
  );

  await t.test(
    'a change effective at T applies from T, is audited, and keeps the documents in force',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      const staffId = await seedUser(pool);
      // A row written before G-R41 asked for one document only: a change never alters that.
      await q(
        `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
         VALUES (gen_random_uuid(), 14, NULL, '{registration_certificate}', now() - interval '2 days', 'Test row')`,
      );
      const T = new Date(Date.now() - 60_000);
      await setGivingSettings(db, {
        graceDays: 21,
        maxGiftMinor: 50_000_000n,
        staffUserId: staffId,
        reason: `  ${REASON}  `,
        now: T,
      });
      assert.deepEqual(
        await givingSettingsInForce(db, new Date(T.getTime() - 1)),
        { graceDays: 14, maxGiftMinor: null, defaultRoute: 'collect' },
      );
      assert.deepEqual(await givingSettingsInForce(db, T), {
        graceDays: 21,
        maxGiftMinor: 50_000_000n,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 21,
        maxGiftMinor: 50_000_000n,
        defaultRoute: 'collect',
      });
      assert.deepEqual(await givingRequiredDocuments(db), [
        'registration_certificate',
      ]);
      const [row] = await q(
        `SELECT id, set_by, reason, effective_from FROM giving_settings WHERE grace_days = 21`,
      );
      assert.equal(row.set_by, staffId);
      assert.equal(row.reason, REASON);
      assert.equal(row.effective_from.getTime(), T.getTime());
      assert.deepEqual(
        await q(
          `SELECT staff_user_id, permission, subject_type, reason FROM audit_events
            WHERE action = 'giving_settings.change' AND subject_id = $1`,
          [row.id],
        ),
        [
          {
            staff_user_id: staffId,
            permission: 'fees.manage',
            subject_type: 'giving_settings',
            reason: REASON,
          },
        ],
      );
      // Back to no largest gift.
      await setGivingSettings(db, {
        graceDays: 21,
        maxGiftMinor: null,
        staffUserId: staffId,
        reason: REASON,
      });
      assert.equal((await givingSettingsInForce(db)).maxGiftMinor, null);
      const history = await givingSettingsHistory(db);
      assert.deepEqual(
        history.map((entry) => [entry.graceDays, entry.maxGiftMinor]),
        [
          [21, null],
          [21, 50_000_000n],
          [14, null],
        ],
      );
    },
  );

  await t.test(
    'out of bounds is refused and writes nothing: grace 1–60 days, a largest gift of at least the minimum in whole naira',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      const staffId = await seedUser(pool);
      const set = (values) =>
        errorOf(
          setGivingSettings(db, {
            graceDays: 14,
            maxGiftMinor: null,
            staffUserId: staffId,
            reason: REASON,
            ...values,
          }),
        );
      assert.equal(await set({ graceDays: 0 }), 'INVALID_INPUT');
      assert.equal(await set({ graceDays: 61 }), 'INVALID_INPUT');
      assert.equal(await set({ graceDays: 1.5 }), 'INVALID_INPUT');
      assert.equal(await set({ reason: '   ' }), 'INVALID_INPUT');
      // ₦2,000 is the platform minimum (FEE_POLICY minTipMinor).
      assert.equal(
        await set({ maxGiftMinor: 199_900n }),
        'GIVING_MAX_GIFT_INVALID',
      );
      assert.equal(
        await set({ maxGiftMinor: 250_050n }),
        'GIVING_MAX_GIFT_INVALID',
      );
      assert.equal(await database.count('giving_settings'), 0);
      assert.equal(
        await set({ graceDays: 60, maxGiftMinor: 200_000n }),
        'resolved',
      );
      assert.equal(await set({ graceDays: 1 }), 'resolved');
    },
  );

  await t.test(
    'a gift by its whole reference, any case, answers only the masked email hint: never the name, email or note',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool, {
        name: 'Grace Assembly',
        branchesOn: true,
        branches: [{ slug: 'ikeja', name: 'Ikeja' }],
      });
      const { reference } = await seedGift(pool, {
        organisationId: org.organisationId,
        categoryId: org.categories.offering,
        branchId: org.branches.ikeja,
        amountMinor: 750_000n,
        method: 'bank_transfer',
        giverName: 'Example Giver Name',
        note: 'Example private note',
        purposeNote: 'Example purpose',
        receiptEmailSealed: 'example-sealed-value',
        receiptEmailHint: 'g•••@example.com',
        shareContact: true,
      });
      await q(
        `UPDATE giving_gifts SET reference = 'TMG-ABCD-EFGH' WHERE reference = $1`,
        [reference],
      );
      const gift = await opsGiftByReference(db, '  tmg-abcd-efgh ');
      assert.ok(gift);
      assert.deepEqual(Object.keys(gift).sort(), [
        'amountMinor',
        'booked',
        'branch',
        'category',
        'createdAt',
        'currency',
        'emailHint',
        'feeMinor',
        'method',
        'organisation',
        'organisationMinor',
        'reference',
        'route',
        'status',
        'verifiedAt',
      ]);
      assert.equal(gift.reference, 'TMG-ABCD-EFGH');
      assert.deepEqual(gift.organisation, {
        id: org.organisationId,
        slug: (
          await q(`SELECT slug FROM giving_organisations WHERE id = $1`, [
            org.organisationId,
          ])
        )[0].slug,
        name: 'Grace Assembly',
      });
      assert.equal(gift.branch, 'Ikeja');
      assert.equal(gift.category, 'Offering');
      assert.equal(gift.amountMinor, '750000');
      assert.equal(gift.currency, 'NGN');
      assert.equal(gift.status, 'successful');
      assert.equal(gift.method, 'bank_transfer');
      assert.ok(gift.verifiedAt);
      assert.equal(gift.emailHint, 'g•••@example.com');
      const text = JSON.stringify(gift);
      for (const secret of [
        'Example Giver Name',
        'Example private note',
        'Example purpose',
        'example-sealed-value',
      ])
        assert.ok(!text.includes(secret), secret);
      assert.equal(await opsGiftByReference(db, 'TMG-ABCD-EFGJ'), null);
      assert.equal(await opsGiftByReference(db, 'TMG-ABCD'), null);
      assert.equal(await opsGiftByReference(db, "x' OR 1=1 --"), null);
    },
  );

  await t.test(
    'the organisations list masks contacts, filters by status and name, and says where verification stands; the overview counts them',
    async () => {
      await database.fresh();
      const pending = await seedOrganisation(pool, {
        status: 'pending',
        name: 'Hope Chapel',
        slug: 'hope-chapel',
      });
      await seedOrganisation(pool, { status: 'verified', slug: 'grace-a' });
      const paused = await seedOrganisation(pool, { slug: 'grace-b' });
      await q(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test suspension' WHERE id = $1`,
        [paused.organisationId],
      );
      await q(
        `INSERT INTO giving_verifications (id, organisation_id, state, submitted_at)
         VALUES (gen_random_uuid(), $1, 'submitted', now())`,
        [pending.organisationId],
      );
      const rows = await listOpsGivingOrganisations(db, { status: 'pending' });
      assert.deepEqual(
        rows.map((row) => row.slug),
        ['hope-chapel'],
      );
      assert.equal(rows[0].verification, 'submitted');
      assert.ok(rows[0].submittedAt);
      assert.equal(rows[0].contactEmailMasked, 'o•••@example.com');
      assert.ok(!JSON.stringify(rows).includes('office@example.com'));
      assert.deepEqual(
        (await listOpsGivingOrganisations(db, { q: 'HOPE' })).map(
          (r) => r.slug,
        ),
        ['hope-chapel'],
      );
      assert.equal((await listOpsGivingOrganisations(db, {})).length, 3);
      const verified = await listOpsGivingOrganisations(db, {
        status: 'verified',
      });
      assert.equal(verified[0].verification, 'not_started');
      assert.equal(verified[0].submittedAt, null);
      assert.deepEqual(await opsGivingOverview(db), {
        pending: 1,
        verified: 1,
        suspended: 1,
        waiting: 1,
      });
    },
  );
  await t.test(
    'the default route is You collect until staff change it',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      assert.equal((await givingSettingsInForce(db)).defaultRoute, 'collect');
      const staffId = await seedUser(pool);
      await setGivingDefaultRoute(db, {
        route: 'direct',
        staffUserId: staffId,
        reason: REASON,
      });
      assert.equal((await givingSettingsInForce(db)).defaultRoute, 'direct');
      const history = await givingDefaultRouteHistory(db);
      assert.equal(history.length, 1);
      assert.equal(history[0].route, 'direct');
      assert.equal(history[0].reason, REASON);
      assert.equal(history[0].setBy, staffId);
      assert.deepEqual(
        await q(
          `SELECT staff_user_id, permission, reason FROM audit_events WHERE action = 'giving_settings.default_route'`,
        ),
        [
          {
            staff_user_id: staffId,
            permission: 'giving.route',
            reason: REASON,
          },
        ],
      );
    },
  );

  await t.test(
    'changing the default keeps the grace days and largest gift, and a grace change keeps the default',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      const staffId = await seedUser(pool);
      await setGivingSettings(db, {
        graceDays: 30,
        maxGiftMinor: 50_000_000n,
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 3000),
      });
      await setGivingDefaultRoute(db, {
        route: 'direct',
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 2000),
      });
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 30,
        maxGiftMinor: 50_000_000n,
        defaultRoute: 'direct',
      });
      await setGivingSettings(db, {
        graceDays: 20,
        maxGiftMinor: null,
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 1000),
      });
      assert.deepEqual(await givingSettingsInForce(db), {
        graceDays: 20,
        maxGiftMinor: null,
        defaultRoute: 'direct',
      });
    },
  );

  await t.test('an unknown route or an empty reason is refused', async () => {
    await database.fresh();
    const staffId = await seedUser(pool);
    for (const input of [
      { route: 'elsewhere', reason: REASON },
      { route: 'direct', reason: '   ' },
    ])
      assert.equal(
        await errorOf(
          setGivingDefaultRoute(db, { ...input, staffUserId: staffId }),
        ),
        'INVALID_INPUT',
      );
  });
  await t.test(
    'a default-route change does not appear in the grace and largest-gift history',
    async () => {
      await database.fresh();
      await q(`DELETE FROM giving_settings`);
      const staffId = await seedUser(pool);
      await setGivingDefaultRoute(db, {
        route: 'direct',
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 3000),
      });
      assert.deepEqual(await givingSettingsHistory(db), []);
      await setGivingSettings(db, {
        graceDays: 30,
        maxGiftMinor: null,
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 2000),
      });
      await setGivingDefaultRoute(db, {
        route: 'collect',
        staffUserId: staffId,
        reason: REASON,
        now: new Date(Date.now() - 1000),
      });
      const history = await givingSettingsHistory(db);
      assert.equal(history.length, 1);
      assert.equal(history[0].graceDays, 30);
    },
  );
});
