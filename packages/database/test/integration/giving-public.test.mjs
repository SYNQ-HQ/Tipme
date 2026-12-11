import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addGivingBranch,
  addGivingCategory,
  archiveGivingCategory,
  closeGivingBranch,
  collectAccountReady,
  deleteGivingCategory,
  givingReadinessFor,
  mailSealing,
  openOrganisationBankNameReviewIn,
  publicGivingPage,
  givingReadinessFor,
  routeAccountReady,
  registerOrganisation,
  updateGivingCategory,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving, Task 8 (spec §6.1, §6.3): the public page's read and the address resolution. A path
// that no longer resolves answers the organisation's page with `canonicalPath` naming what was kept
// (never null); null only for an unknown organisation (ruling G-R14). Every resolver LEFT JOINs, so
// a slug whose branch or category is gone never errors (G-R33).

const [ADA] = DEMO_PROFILES;
// The copy can collect gifts (a chosen collection); `false` is one that can't.
const READY = {
  wired: { direct: true, collect: true },
  collectOn: true,
  providers: { direct: 'mock', collect: 'mock' },
};
// Registering seeds six categories (GIVING_DEFAULT_CATEGORIES), in this order.
const DEFAULTS = [
  'tithe',
  'offering',
  'thanksgiving',
  'building-project',
  'welfare',
  'other',
];
const registration = (slug = 'grace') => ({
  name: 'Example Giving Trust Ltd',
  slug,
  type: 'church',
  contactName: 'Example Contact',
  contactEmail: 'contact@example.com',
});

test('public giving page', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);
  const setUp = async ({
    plan = 'pro',
    branchesOn = true,
    status = 'verified',
  } = {}) => {
    await database.fresh();
    await q(
      `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
      [ADA.userId],
    );
    const org = await registerOrganisation(db, ADA.userId, registration());
    await q(
      `UPDATE giving_organisations SET plan = $2, branches_on = $3 WHERE id = $1`,
      [org.id, plan, branchesOn],
    );
    // Branches and branch-only categories are made while Pro, then the plan is set as asked.
    const category = (slug, extra = {}) =>
      addGivingCategory(db, ADA.userId, org.id, {
        name: `Category ${slug}`,
        slug,
        icon: 'heart',
        ...extra,
      });
    const branch = (slug, city = 'Lagos') =>
      addGivingBranch(db, ADA.userId, org.id, {
        name: `Branch ${slug}`,
        slug,
        city,
      });
    // A direct organisation takes gifts only with a ready account of its own (slice 2).
    await seedOrganisationAccount(database.pool, org.id);
    const verify = () =>
      q(
        `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
        [org.id],
      );
    if (status !== 'pending') await verify();
    if (status === 'suspended')
      await q(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'test' WHERE id = $1`,
        [org.id],
      );
    return { org, category, branch, verify };
  };

  await t.test(
    'organisation page: branches listed as a picker when in force',
    async () => {
      const { category, branch } = await setUp();
      await branch('ikeja');
      await branch('yaba', 'Yaba');
      const page = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(page.organisation.slug, 'grace');
      assert.equal(page.branch, null);
      assert.deepEqual(page.branches, [
        { slug: 'ikeja', name: 'Branch ikeja', city: 'Lagos' },
        { slug: 'yaba', name: 'Branch yaba', city: 'Yaba' },
      ]);
      assert.equal(page.category, null);
      assert.equal(page.canonicalPath, '/give/grace');
    },
  );

  await t.test('branches off, or Free: no picker', async () => {
    const { org, branch } = await setUp();
    await branch('ikeja');
    await q(
      `UPDATE giving_organisations SET branches_on = false WHERE id = $1`,
      [org.id],
    );
    assert.equal(
      (await publicGivingPage(db, 'grace', [], READY)).branches,
      null,
    );
    await q(
      `UPDATE giving_organisations SET branches_on = true, plan = 'free' WHERE id = $1`,
      [org.id],
    );
    assert.equal(
      (await publicGivingPage(db, 'grace', [], READY)).branches,
      null,
    );
  });

  await t.test('a closed branch is not in the picker', async () => {
    const { org, branch } = await setUp();
    const ikeja = await branch('ikeja');
    await branch('yaba');
    await closeGivingBranch(db, ADA.userId, org.id, ikeja.id);
    const page = await publicGivingPage(db, 'grace', [], READY);
    assert.deepEqual(
      page.branches.map((b) => b.slug),
      ['yaba'],
    );
  });

  await t.test('a branch link, a category link, both', async () => {
    const { category, branch } = await setUp();
    const ikeja = await branch('ikeja');
    await category('youth', { branchId: ikeja.id });
    const atBranch = await publicGivingPage(db, 'grace', ['ikeja'], READY);
    assert.equal(atBranch.branch.slug, 'ikeja');
    assert.equal(atBranch.branches, null);
    assert.equal(atBranch.category, null);
    assert.equal(atBranch.canonicalPath, '/give/grace/ikeja');
    const atCategory = await publicGivingPage(db, 'grace', ['offering'], READY);
    assert.equal(atCategory.category.slug, 'offering');
    assert.equal(atCategory.branch, null);
    assert.equal(atCategory.canonicalPath, '/give/grace/offering');
    const both = await publicGivingPage(db, 'grace', ['ikeja', 'youth'], READY);
    assert.equal(both.branch.slug, 'ikeja');
    assert.equal(both.category.slug, 'youth');
    assert.equal(both.canonicalPath, '/give/grace/ikeja/youth');
    // An organisation-wide category under a branch.
    const wide = await publicGivingPage(
      db,
      'grace',
      ['ikeja', 'offering'],
      READY,
    );
    assert.equal(wide.category.slug, 'offering');
    assert.equal(wide.branch.slug, 'ikeja');
  });

  await t.test('category then branch falls back to the category', async () => {
    const { branch } = await setUp();
    await branch('ikeja');
    const page = await publicGivingPage(
      db,
      'grace',
      ['offering', 'ikeja'],
      READY,
    );
    assert.equal(page.category.slug, 'offering');
    assert.equal(page.branch, null);
    assert.equal(page.canonicalPath, '/give/grace/offering');
  });

  await t.test(
    'a branch link on a lapsed organisation answers the main page with no branch',
    async () => {
      const { org, branch } = await setUp();
      await branch('ikeja');
      await q(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
        org.id,
      ]);
      const page = await publicGivingPage(db, 'grace', ['ikeja'], READY);
      assert.equal(page.branch, null);
      assert.equal(page.branches, null);
      assert.equal(page.canonicalPath, '/give/grace');
    },
  );

  await t.test('a closed branch link answers the main page', async () => {
    const { org, branch } = await setUp();
    const ikeja = await branch('ikeja');
    await branch('yaba');
    await closeGivingBranch(db, ADA.userId, org.id, ikeja.id);
    const page = await publicGivingPage(db, 'grace', ['ikeja'], READY);
    assert.equal(page.branch, null);
    assert.equal(page.canonicalPath, '/give/grace');
    assert.deepEqual(
      page.branches.map((b) => b.slug),
      ['yaba'],
    );
  });

  await t.test(
    'an archived category link answers the main page with the picker',
    async () => {
      const { org, branch } = await setUp();
      await branch('ikeja');
      const [welfare] = await q(
        `SELECT id FROM giving_categories WHERE organisation_id = $1 AND slug = 'welfare'`,
        [org.id],
      );
      await archiveGivingCategory(db, ADA.userId, org.id, welfare.id);
      const page = await publicGivingPage(db, 'grace', ['welfare'], READY);
      assert.equal(page.category, null);
      assert.equal(page.categories.length, 5);
      assert.equal(page.branches.length, 1);
      assert.equal(page.canonicalPath, '/give/grace');
    },
  );

  await t.test('hidden and lapse-archived categories never show', async () => {
    const { org } = await setUp();
    const idOf = async (slug) =>
      (
        await q(
          `SELECT id FROM giving_categories WHERE organisation_id = $1 AND slug = $2`,
          [org.id, slug],
        )
      )[0].id;
    await updateGivingCategory(db, ADA.userId, org.id, await idOf('tithe'), {
      hidden: true,
    });
    await q(
      `UPDATE giving_categories SET lapse_archived_at = now() WHERE id = $1`,
      [await idOf('welfare')],
    );
    const page = await publicGivingPage(db, 'grace', [], READY);
    assert.deepEqual(
      page.categories.map((c) => c.slug),
      ['offering', 'thanksgiving', 'building-project', 'other'],
    );
    for (const slug of ['tithe', 'welfare']) {
      const link = await publicGivingPage(db, 'grace', [slug], READY);
      assert.equal(link.category, null, slug);
      assert.equal(link.canonicalPath, '/give/grace', slug);
    }
  });

  await t.test(
    'categories: the organisation-wide ones plus the branch own, in position order',
    async () => {
      const { category, branch } = await setUp();
      const ikeja = await branch('ikeja');
      const yaba = await branch('yaba');
      const own = await category('ikeja-only', { branchId: ikeja.id });
      await category('yaba-only', { branchId: yaba.id });
      // The branch's own category sits between two organisation-wide ones.
      await q(`UPDATE giving_categories SET position = 1 WHERE id = $1`, [
        own.id,
      ]);
      await q(`UPDATE giving_categories SET position = 0 WHERE slug = 'tithe'`);
      await q(
        `UPDATE giving_categories SET position = 2 WHERE slug = 'offering'`,
      );
      const main = await publicGivingPage(db, 'grace', [], READY);
      assert.deepEqual(main.categories.map((c) => c.slug).slice(0, 2), [
        'tithe',
        'offering',
      ]);
      assert.equal(main.categories.length, 6);
      const atIkeja = await publicGivingPage(db, 'grace', ['ikeja'], READY);
      assert.deepEqual(atIkeja.categories.map((c) => c.slug).slice(0, 3), [
        'tithe',
        'ikeja-only',
        'offering',
      ]);
      assert.equal(atIkeja.categories.length, 7);
      // Another branch's category isn't reachable here: back to the branch's page.
      const other = await publicGivingPage(
        db,
        'grace',
        ['ikeja', 'yaba-only'],
        READY,
      );
      assert.equal(other.category, null);
      assert.equal(other.canonicalPath, '/give/grace/ikeja');
      // A branch-only category has no page without its branch.
      const bare = await publicGivingPage(db, 'grace', ['ikeja-only'], READY);
      assert.equal(bare.category, null);
      assert.equal(bare.canonicalPath, '/give/grace');
    },
  );

  await t.test(
    'a deleted category and a vanished slug fall back, never fail (G-R33)',
    async () => {
      const { org, category, verify } = await setUp({ status: 'pending' });
      const gone = await category('gone');
      await verify();
      await deleteGivingCategory(db, ADA.userId, org.id, gone.id);
      // The tombstone: a slug row with no category behind it.
      const rows = await q(
        `SELECT slug FROM giving_slugs WHERE organisation_id = $1 AND slug = 'gone'`,
        [org.id],
      );
      assert.equal(rows.length, 1);
      const page = await publicGivingPage(db, 'grace', ['gone'], READY);
      assert.equal(page.category, null);
      assert.equal(page.canonicalPath, '/give/grace');
      assert.deepEqual(
        page.categories.map((c) => c.slug),
        DEFAULTS,
      );
      const never = await publicGivingPage(db, 'grace', ['never-was'], READY);
      assert.equal(never.canonicalPath, '/give/grace');
      const deep = await publicGivingPage(
        db,
        'grace',
        ['gone', 'offering'],
        READY,
      );
      assert.equal(deep.canonicalPath, '/give/grace');
    },
  );

  await t.test(
    "a verified organisation whose copy can't collect gifts reads as not taking gifts",
    async () => {
      await setUp();
      const cannot = await publicGivingPage(db, 'grace', [], {
        wired: { direct: false, collect: true },
        collectOn: true,
      });
      assert.equal(cannot.organisation.verified, true);
      assert.equal(cannot.organisation.takingGifts, false);
      const can = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(can.organisation.takingGifts, true);
    },
  );

  await t.test(
    "a page whose route account isn't ready isn't taking gifts",
    async () => {
      await setUp();
      const notReady = await publicGivingPage(db, 'grace', [], {
        ...READY,
        accountCheck: async () => false,
      });
      assert.equal(notReady.organisation.verified, true);
      assert.equal(notReady.organisation.takingGifts, false);
      // Without a check the default answers ready, as before.
      const ready = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(ready.organisation.takingGifts, true);
      // A page that is already refused costs no account query.
      let asked = 0;
      await publicGivingPage(db, 'grace', [], {
        ...READY,
        wired: { direct: false, collect: false },
        accountCheck: async () => {
          asked += 1;
          return true;
        },
      });
      assert.equal(asked, 0);
    },
  );

  await t.test(
    'a collect organisation takes gifts only once giving_collect is on',
    async () => {
      const { org } = await setUp();
      await q(
        `UPDATE giving_organisations SET giving_route = 'collect' WHERE id = $1`,
        [org.id],
      );
      await seedOrganisationBank(database.pool, org.id);
      const off = await publicGivingPage(db, 'grace', [], {
        ...READY,
        collectOn: false,
      });
      assert.equal(off.organisation.takingGifts, false);
      const on = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(on.organisation.takingGifts, true);
      // A direct organisation ignores the collect switch.
      await q(
        `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
        [org.id],
      );
      const direct = await publicGivingPage(db, 'grace', [], {
        ...READY,
        collectOn: false,
      });
      assert.equal(direct.organisation.takingGifts, true);
    },
  );

  await t.test(
    "a You collect organisation without a checked bank isn't taking gifts",
    async () => {
      const { org } = await setUp();
      await q(
        `UPDATE giving_organisations SET giving_route = 'collect' WHERE id = $1`,
        [org.id],
      );
      const taking = async () =>
        (await publicGivingPage(db, 'grace', [], READY)).organisation
          .takingGifts;
      // No bank at all.
      assert.equal(await taking(), false);
      // A bank under review (the partner called it usable; TipMe is still checking its name).
      await seedOrganisationBank(database.pool, org.id, {
        nameCheck: 'review',
      });
      assert.equal(await taking(), false);
      // A bank that was never checked.
      await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
        org.id,
      ]);
      await seedOrganisationBank(database.pool, org.id, { nameCheck: null });
      assert.equal(await taking(), false);
      // A matched bank, and one staff approved.
      for (const nameCheck of ['matched', 'approved']) {
        await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
          org.id,
        ]);
        await seedOrganisationBank(database.pool, org.id, { nameCheck });
        assert.equal(await taking(), true, nameCheck);
      }
      // A direct organisation never needs this bank.
      await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
        org.id,
      ]);
      await q(
        `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
        [org.id],
      );
      assert.equal(await taking(), true);
    },
  );

  await t.test(
    'a You collect organisation reads account_not_ready without a checked bank',
    async () => {
      const { org } = await setUp();
      await q(
        `UPDATE giving_organisations SET giving_route = 'collect' WHERE id = $1`,
        [org.id],
      );
      const ask = () =>
        routeAccountReady(db, {
          organisationId: org.id,
          route: 'collect',
          provider: 'mock',
        });
      assert.equal(await ask(), false);
      const readiness = await givingReadinessFor(db, {
        organisationId: org.id,
        verified: true,
        route: 'collect',
        readiness: READY,
      });
      assert.deepEqual(readiness, {
        takingGifts: false,
        reason: 'account_not_ready',
      });
      await seedOrganisationBank(database.pool, org.id);
      assert.equal(await ask(), true);
    },
  );

  await t.test(
    'a destination the partner refused, a replaced one or another provider’s is no bank',
    async () => {
      const { org } = await setUp();
      const ask = () =>
        routeAccountReady(db, {
          organisationId: org.id,
          route: 'collect',
          provider: 'mock',
        });
      await seedOrganisationBank(database.pool, org.id, {
        status: 'rejected',
      });
      assert.equal(await ask(), false, 'rejected');
      await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
        org.id,
      ]);
      await seedOrganisationBank(database.pool, org.id, {
        status: 'pending_review',
      });
      assert.equal(await ask(), false, 'pending_review');
      await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
        org.id,
      ]);
      await seedOrganisationBank(database.pool, org.id, { provider: 'bachs' });
      assert.equal(await ask(), false, 'another provider');
      await q(
        `UPDATE payout_destinations SET provider = 'mock', replaced_at = now() WHERE organisation_id = $1`,
        [org.id],
      );
      assert.equal(await ask(), false, 'replaced');
    },
  );

  await t.test(
    'an open bank-name review stops a matched bank taking gifts',
    async () => {
      const { org } = await setUp();
      const ref = await seedOrganisationBank(database.pool, org.id);
      const ask = () =>
        routeAccountReady(db, {
          organisationId: org.id,
          route: 'collect',
          provider: 'mock',
        });
      assert.equal(await ask(), true);
      await db.transaction((tx) =>
        openOrganisationBankNameReviewIn(tx, {
          organisationId: org.id,
          destinationRef: ref,
          registeredName: 'Grace Assembly Ltd',
          bankAccountName: 'GRACE ASSEMBLY LEKKI',
          sealing: mailSealing(Buffer.alloc(32, 7)),
          now: new Date(),
        }),
      );
      // Opening a review also marks the bank `review`; put it back to isolate the open review.
      await q(
        `UPDATE payout_destinations SET name_check = 'matched' WHERE organisation_id = $1`,
        [org.id],
      );
      assert.equal(await ask(), false);
    },
  );

  await t.test(
    'on a partner with accounts the receive-only account must be active with manual payouts',
    async () => {
      const { org } = await setUp();
      const ask = () =>
        routeAccountReady(db, {
          organisationId: org.id,
          route: 'collect',
          provider: 'bachs',
        });
      const account = await seedOrganisationAccount(database.pool, org.id, {
        receiveOnly: true,
        provider: 'bachs',
        status: 'CREATING',
      });
      await seedOrganisationBank(database.pool, org.id, {
        provider: 'bachs',
        paymentAccountId: account,
      });
      assert.equal(await ask(), false, 'not active');
      await q(`UPDATE payment_accounts SET status = 'ACTIVE' WHERE id = $1`, [
        account,
      ]);
      await q(
        `UPDATE payment_accounts SET manual_payouts_at = NULL WHERE id = $1`,
        [account],
      );
      assert.equal(await ask(), false, 'payouts not manual');
      await q(
        `UPDATE payment_accounts SET manual_payouts_at = now() WHERE id = $1`,
        [account],
      );
      assert.equal(await ask(), true);
      // A merchant account does not stand in for the receive-only one.
      await q(`DELETE FROM payout_destinations WHERE organisation_id = $1`, [
        org.id,
      ]);
      await q(`DELETE FROM payment_accounts WHERE id = $1`, [account]);
      await seedOrganisationAccount(database.pool, org.id, {
        provider: 'bachs',
      });
      await seedOrganisationBank(database.pool, org.id, { provider: 'bachs' });
      assert.equal(await ask(), false, 'merchant only');
    },
  );

  await t.test(
    'the receive-only account is read in one environment, never a guess between two',
    async () => {
      const { org } = await setUp();
      const ask = (provider, environment) =>
        collectAccountReady(db, {
          organisationId: org.id,
          provider,
          ...(environment ? { environment } : {}),
        });
      // A live account that is ready, with its checked bank.
      const live = await seedOrganisationAccount(database.pool, org.id, {
        receiveOnly: true,
        provider: 'bachs',
        environment: 'live',
      });
      await seedOrganisationBank(database.pool, org.id, {
        provider: 'bachs',
        paymentAccountId: live,
      });
      assert.equal(await ask('bachs'), true, 'one account: its environment');
      // A sandbox account still being made.
      await seedOrganisationAccount(database.pool, org.id, {
        receiveOnly: true,
        provider: 'bachs',
        environment: 'sandbox',
        status: 'CREATING',
      });
      assert.equal(await ask('bachs-live'), true, 'live, by its name');
      assert.equal(await ask('bachs', 'live'), true, 'live, told');
      assert.equal(await ask('bachs-sandbox'), false, 'sandbox, by its name');
      assert.equal(await ask('bachs', 'sandbox'), false, 'sandbox, told');
      // Two environments and none named: not ready, rather than whichever row comes first.
      assert.equal(await ask('bachs'), false, 'undecidable');
    },
  );

  await t.test(
    'pending and suspended organisations take no gifts',
    async () => {
      await setUp({ status: 'pending' });
      const pending = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(pending.organisation.verified, false);
      assert.equal(pending.organisation.takingGifts, false);
      assert.equal(pending.organisation.logoPath, null);
      assert.equal(pending.organisation.coverPath, null);
      await setUp({ status: 'suspended' });
      const suspended = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(suspended.organisation.takingGifts, false);
      await setUp();
      const open = await publicGivingPage(db, 'grace', [], READY);
      assert.equal(open.organisation.verified, true);
      assert.equal(open.organisation.takingGifts, true);
    },
  );

  await t.test('images only once verified (G-R14)', async () => {
    const { org, verify } = await setUp({ status: 'pending' });
    await q(
      `UPDATE giving_organisations SET logo_path = '/v1/giving-images/x/logo/1.webp', cover_path = '/v1/giving-images/x/cover/1.webp' WHERE id = $1`,
      [org.id],
    );
    const before = await publicGivingPage(db, 'grace', [], READY);
    assert.equal(before.organisation.logoPath, null);
    assert.equal(before.organisation.coverPath, null);
    await verify();
    const after = await publicGivingPage(db, 'grace', [], READY);
    assert.equal(
      after.organisation.logoPath,
      '/v1/giving-images/x/logo/1.webp',
    );
    assert.equal(
      after.organisation.coverPath,
      '/v1/giving-images/x/cover/1.webp',
    );
  });

  await t.test('an unknown organisation is null', async () => {
    await setUp();
    assert.equal(await publicGivingPage(db, 'nobody-here', [], READY), null);
    assert.equal(
      await publicGivingPage(db, 'nobody-here', ['a', 'b'], READY),
      null,
    );
  });

  await t.test('settings: minimum, maximum, quick picks, look', async () => {
    const { org } = await setUp();
    const page = await publicGivingPage(db, 'grace', [], READY);
    assert.equal(page.minMinor, '200000');
    assert.equal(page.maxMinor, null);
    assert.equal(page.askName, false);
    assert.equal(page.asksPurpose, false);
    assert.equal(page.quickPicksMinor.length, 3);
    assert.deepEqual(page.organisation.look, {
      style: 'classic',
      accent: null,
    });
    await q(
      `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, set_by, reason)
       VALUES (gen_random_uuid(), 14, 500000000, ARRAY['registration_certificate'], now() - interval '1 minute', $1, 'test fixture')`,
      [ADA.userId],
    );
    await q(
      `UPDATE giving_organisations SET ask_name = true, other_asks_purpose = true WHERE id = $1`,
      [org.id],
    );
    const next = await publicGivingPage(db, 'grace', [], READY);
    assert.equal(next.askName, true);
    assert.equal(next.asksPurpose, true);
    assert.equal(next.maxMinor, '500000000');
  });

  await t.test(
    'the look is the stored one on Pro, Classic on Free or after a lapse (spec §7.1)',
    async () => {
      const { org } = await setUp();
      await q(
        `UPDATE giving_organisations SET studio_style = 'journal', studio_accent = 'blue' WHERE id = $1`,
        [org.id],
      );
      const pro = await publicGivingPage(db, 'grace', [], READY);
      assert.deepEqual(pro.organisation.look, {
        style: 'journal',
        accent: 'blue',
      });
      await q(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
        org.id,
      ]);
      const lapsed = await publicGivingPage(db, 'grace', [], READY);
      assert.deepEqual(lapsed.organisation.look, {
        style: 'classic',
        accent: null,
      });
    },
  );

  await t.test(
    'a branch and category code whose branch is gone keeps the organisation-wide category',
    async () => {
      const { org, category, branch } = await setUp();
      const ikeja = await branch('ikeja');
      await category('youth', { branchId: ikeja.id });
      // Closed branch: the organisation-wide Tithe still resolves; the branch-only one doesn't.
      await closeGivingBranch(db, ADA.userId, org.id, ikeja.id);
      const kept = await publicGivingPage(
        db,
        'grace',
        ['ikeja', 'tithe'],
        READY,
      );
      assert.equal(kept.branch, null);
      assert.equal(kept.category.slug, 'tithe');
      assert.equal(kept.canonicalPath, '/give/grace/tithe');
      const gone = await publicGivingPage(
        db,
        'grace',
        ['ikeja', 'youth'],
        READY,
      );
      assert.equal(gone.category, null);
      assert.equal(gone.canonicalPath, '/give/grace');
      // Branches not in force (a lapse) behave the same.
      await q(`UPDATE giving_organisations SET plan = 'free' WHERE id = $1`, [
        org.id,
      ]);
      const lapsed = await publicGivingPage(
        db,
        'grace',
        ['ikeja', 'tithe'],
        READY,
      );
      assert.equal(lapsed.category.slug, 'tithe');
      assert.equal(lapsed.canonicalPath, '/give/grace/tithe');
    },
  );

  await t.test('the answer holds no contact, admin or gift data', async () => {
    const { branch } = await setUp();
    await branch('ikeja');
    const page = await publicGivingPage(
      db,
      'grace',
      ['ikeja', 'offering'],
      READY,
    );
    assert.deepEqual(Object.keys(page).sort(), [
      'askName',
      'asksPurpose',
      'branch',
      'branches',
      'canonicalPath',
      'categories',
      'category',
      'maxMinor',
      'minMinor',
      'organisation',
      'quickPicksMinor',
    ]);
    assert.deepEqual(
      Object.keys(page.organisation).sort(),
      [
        'coverPath',
        'look',
        'logoPath',
        'name',
        'slug',
        'takingGifts',
        'verified',
      ].sort(),
    );
    assert.deepEqual(Object.keys(page.branch).sort(), ['city', 'name', 'slug']);
    assert.deepEqual(Object.keys(page.category).sort(), [
      'icon',
      'name',
      'slug',
    ]);
    const text = JSON.stringify(page);
    for (const secret of [
      'contact@example.com',
      'Example Contact',
      'ada@example.com',
    ])
      assert.ok(!text.includes(secret), secret);
  });
});

test("a direct organisation without a ready account isn't taking gifts", async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const ownerId = await seedUser(database.pool);
  const direct = await seedOrganisation(database.pool, {
    ownerId,
    slug: 'direct-none',
    merchantAccount: false,
  });
  const page = await publicGivingPage(database.db, 'direct-none', [], READY);
  assert.equal(page.organisation.takingGifts, false);
  const verdict = await givingReadinessFor(database.db, {
    organisationId: direct.organisationId,
    verified: true,
    route: 'direct',
    readiness: READY,
  });
  assert.equal(verdict.reason, 'account_not_ready');
  assert.equal(
    await routeAccountReady(database.db, {
      organisationId: direct.organisationId,
      route: 'direct',
      provider: 'mock',
    }),
    false,
  );
  const withAccount = await seedOrganisation(database.pool, {
    ownerId,
    slug: 'direct-ready',
  });
  const ready = await publicGivingPage(database.db, 'direct-ready', [], READY);
  assert.equal(ready.organisation.takingGifts, true);
  // You collect asks slice 3's own check (a checked bank), not a merchant account.
  const collect = await seedOrganisation(database.pool, {
    ownerId,
    slug: 'collect-none',
    route: 'collect',
    merchantAccount: false,
  });
  const collectReady = () =>
    routeAccountReady(database.db, {
      organisationId: collect.organisationId,
      route: 'collect',
      provider: 'mock',
    });
  assert.equal(await collectReady(), false);
  await seedOrganisationBank(database.pool, collect.organisationId);
  assert.equal(await collectReady(), true);
  void withAccount;
});
