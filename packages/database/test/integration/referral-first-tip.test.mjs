import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import {
  advanceReferralStages,
  advanceReferralsFor,
  brmExportRows,
  myReferrals,
  opsBrmSummaries,
  opsReferralRows,
  verifyBusiness,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { DAY, referralWorld } from './referral-fixtures.mjs';

// Referrals "First tip" (owner, 18 Dec 2026): a stage between page live and qualified, set by the
// first tip that counts under the qualifying rule; and the instant path that moves one referral's
// stages when a tip completes, a page goes live, a business is verified, or a refund or dispute
// lands. Stages never go back; the daily run is the safety net and tells nobody twice.

const SIGNED_UP = new Date('2026-09-01T09:00:00Z');
const later = (days, hours = 0) =>
  new Date(SIGNED_UP.getTime() + days * DAY + hours * 3_600_000);
const WHEN = new Date('2026-12-08T10:00:00Z');

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const referrer = await w.user();
  const referred = await w.user();
  const profileId = await w.profile(referred, { handle: 'kemi' });
  const id = await w.referral(referrer, referred, { createdAt: SIGNED_UP });
  const advance = (extra = {}) =>
    advanceReferralStages(database.db, { now: WHEN, ...extra });
  const firstTipAt = async (attribution = id) =>
    (await w.attribution(attribution)).first_tip_at?.toISOString() ?? null;
  const notices = (userId, kind = 'referral_first_tip') =>
    w.rows(
      `SELECT title, body FROM notifications WHERE user_id = $1 AND kind = $2`,
      [userId, kind],
    );
  return {
    database,
    w,
    referrer,
    referred,
    profileId,
    id,
    advance,
    firstTipAt,
    notices,
  };
}

test('first tip is the completed_at of the first tip that counts, set once', async (t) => {
  const { w, profileId, advance, firstTipAt } = await setup(t);
  assert.equal((await advance()).firstTip, 0);
  assert.equal(await firstTipAt(), null);

  await w.tip({ profileId }, later(3), { gross: 50000 });
  await w.tip({ profileId }, later(5), { gross: 50000 });
  const moved = await advance();
  assert.equal(moved.firstTip, 1);
  assert.equal(moved.qualified, 0);
  assert.equal(await firstTipAt(), later(3).toISOString());

  // Set once: a repeat run moves nothing.
  assert.equal((await advance()).firstTip, 0);
  assert.equal(await firstTipAt(), later(3).toISOString());
});

test('a USD, refunded, disputed, failed or pre-sign-up tip never sets first tip', async (t) => {
  const { w, referrer, profileId, advance, firstTipAt } = await setup(t);
  await w.tip({ profileId }, later(-1));
  await w.tip({ profileId }, later(1), { currency: 'USD' });
  await w.tip({ profileId }, later(2), { status: 'FAILED' });
  const refunded = await w.tip({ profileId }, later(3));
  await w.refund(refunded, { by: referrer, createdAt: later(4) });
  const disputed = await w.tip({ profileId }, later(5));
  await w.dispute(disputed, { status: 'won', createdAt: later(6) });
  // A failed refund doesn't stop a tip counting.
  const counted = await w.tip({ profileId }, later(7));
  await w.refund(counted, {
    by: referrer,
    status: 'FAILED',
    createdAt: later(8),
  });
  // After the window (90 days) a tip doesn't count either.
  await w.tip({ profileId }, later(95));

  await advance();
  assert.equal(await firstTipAt(), later(7).toISOString());
});

test('nothing counted: no first tip, and a tip after the window does not set it', async (t) => {
  const { w, profileId, advance, firstTipAt } = await setup(t);
  await w.tip({ profileId }, later(91));
  await advance();
  assert.equal(await firstTipAt(), null);
});

test('a refund after first tip leaves the stage alone', async (t) => {
  const { w, referrer, profileId, advance, firstTipAt } = await setup(t);
  const tip = await w.tip({ profileId }, later(2));
  await advance();
  await w.refund(tip, { by: referrer, createdAt: later(3) });
  await w.dispute(tip, { createdAt: later(3) });
  assert.equal((await advance()).firstTip, 0);
  assert.equal(await firstTipAt(), later(2).toISOString());
});

test('a business tip counts only from when the person joined as an owner', async (t) => {
  const { w, referrer, advance, firstTipAt } = await setup(t);
  const founder = await w.user();
  const coOwner = await w.user();
  const own = await w.referral(referrer, coOwner, { createdAt: SIGNED_UP });
  const { businessId, locationId } = await w.business(founder, {
    verifiedAt: later(1),
  });
  await w.manage(businessId, coOwner, { joinedAt: later(10) });
  await w.tip({ teamLocationId: locationId }, later(4));
  await advance();
  assert.equal(await firstTipAt(own), null);

  const staffer = await w.user();
  const staffProfile = await w.profile(staffer);
  await w.tip({ profileId: staffProfile }, later(12), { locationId });
  await advance();
  assert.equal(await firstTipAt(own), later(12).toISOString());
});

test('a location manager, or a removed owner, gets no first tip from the business', async (t) => {
  const { w, referrer, advance, firstTipAt } = await setup(t);
  const founder = await w.user();
  const manager = await w.user();
  const removed = await w.user();
  const a = await w.referral(referrer, manager, { createdAt: SIGNED_UP });
  const b = await w.referral(referrer, removed, { createdAt: SIGNED_UP });
  const { businessId, locationId } = await w.business(founder);
  await w.manage(businessId, manager, { role: 'location_manager', locationId });
  await w.manage(businessId, removed, { removed: true });
  await w.tip({ teamLocationId: locationId }, later(2));
  await advance();
  assert.equal(await firstTipAt(a), null);
  assert.equal(await firstTipAt(b), null);
});

test('qualifying in the same run sets first tip too, never after qualified', async (t) => {
  const { w, profileId, advance, firstTipAt, id } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  const moved = await advance();
  assert.equal(moved.firstTip, 1);
  assert.equal(moved.qualified, 1);
  assert.equal(await firstTipAt(), later(1).toISOString());
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(2).toISOString(),
  );
});

/**
 * Stands in for a tip committing between the first-tip and qualified statements: while it is on,
 * the first-tip statement misses every row, so the qualified statement is the one to fill first tip.
 */
async function missFirstTipStatement(w, run) {
  await w.query(`CREATE OR REPLACE FUNCTION rft_miss_first_tip() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.first_tip_at IS NULL AND NEW.first_tip_at IS NOT NULL AND NEW.qualified_at IS NULL
      THEN RETURN NULL; END IF;
      RETURN NEW;
    END $$`);
  await w.query(`CREATE TRIGGER rft_miss_first_tip BEFORE UPDATE ON referral_attributions
    FOR EACH ROW EXECUTE FUNCTION rft_miss_first_tip()`);
  try {
    return await run();
  } finally {
    await w.query(
      `DROP TRIGGER IF EXISTS rft_miss_first_tip ON referral_attributions`,
    );
    await w.query(`DROP FUNCTION IF EXISTS rft_miss_first_tip()`);
  }
}

test('qualified filling first tip tells the first tip too, exactly once', async (t) => {
  const { w, referrer, profileId, advance, firstTipAt, notices } =
    await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  const moved = await missFirstTipStatement(w, () =>
    advance({ notices: true }),
  );
  assert.equal(moved.firstTip, 1);
  assert.equal(moved.qualified, 1);
  assert.equal(moved.noticed, 2);
  assert.equal(await firstTipAt(), later(1).toISOString());
  assert.equal((await notices(referrer)).length, 1);
  assert.equal((await notices(referrer, 'referral_qualified')).length, 1);
  // The daily run after it tells nobody again.
  assert.equal((await advance({ notices: true })).noticed, 0);
  assert.equal((await notices(referrer)).length, 1);
});

test('runs racing on the qualified fill give one first-tip and one qualified notice', async (t) => {
  const { database, w, referrer, referred, profileId, firstTipAt, notices } =
    await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  const results = await missFirstTipStatement(w, () =>
    Promise.all(
      [1, 2, 3, 4].map(() =>
        advanceReferralStages(database.db, {
          now: WHEN,
          referredUserId: referred,
          notices: true,
        }),
      ),
    ),
  );
  const sum = (key) => results.reduce((n, r) => n + r[key], 0);
  assert.equal(sum('firstTip'), 1);
  assert.equal(sum('qualified'), 1);
  assert.equal(sum('noticed'), 2);
  assert.equal(await firstTipAt(), later(1).toISOString());
  assert.equal((await notices(referrer)).length, 1);
  assert.equal((await notices(referrer, 'referral_qualified')).length, 1);
});

test('a business verified a second time queues a second referral check', async (t) => {
  const { database, w } = await setup(t);
  const owner = await w.user();
  const staff = await w.user();
  const { businessId } = await w.business(owner, { status: 'pending' });
  const verify = (now) =>
    database.db.transaction((tx) =>
      verifyBusiness(tx, {
        businessId,
        staffUserId: staff,
        reason: 'Checked the business on a call today',
        now,
      }),
    );
  await verify(later(1));
  await w.query(
    `UPDATE businesses SET status = 'pending', verified_at = NULL, verified_by = NULL WHERE id = $1`,
    [businessId],
  );
  await verify(later(2));
  assert.equal(
    (
      await w.rows(
        `SELECT 1 FROM outbox_events WHERE event_type = 'referral.check' AND payload->>'businessId' = $1`,
        [businessId],
      )
    ).length,
    2,
  );
});

test('an excluded referral never reaches first tip', async (t) => {
  const { w, profileId, advance, firstTipAt, id } = await setup(t);
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2, excluded_reason = 'Test' WHERE id = $1`,
    [id, WHEN],
  );
  await w.tip({ profileId }, later(1));
  assert.equal((await advance()).firstTip, 0);
  assert.equal(await firstTipAt(), null);
});

test('the referredUserId scope moves that one referral and leaves the others', async (t) => {
  const { w, referrer, profileId, referred, advance, firstTipAt, id } =
    await setup(t);
  const other = await w.user();
  const otherProfile = await w.profile(other);
  const otherId = await w.referral(referrer, other, { createdAt: SIGNED_UP });
  await w.tip({ profileId }, later(1));
  await w.tip({ profileId: otherProfile }, later(1));
  const moved = await advance({ referredUserId: referred });
  assert.equal(moved.firstTip, 1);
  assert.equal(await firstTipAt(id), later(1).toISOString());
  assert.equal(await firstTipAt(otherId), null);
});

test('the first-tip notice: one per referral, named only for a BRM, never an amount', async (t) => {
  const { w, referrer, profileId, advance, notices } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 123400 });
  const moved = await advance({ notices: true });
  assert.equal(moved.noticed, 1);
  assert.deepEqual(await notices(referrer), [
    {
      title: REFERRAL_NOTICE_COPY.firstTipTitle(null),
      body: REFERRAL_NOTICE_COPY.firstTipBody,
    },
  ]);
  assert.equal(
    REFERRAL_NOTICE_COPY.firstTipTitle('@kemi'),
    '@kemi got their first tip',
  );
  const words = JSON.stringify(await notices(referrer));
  assert.doesNotMatch(words, /1,234|1234|₦|NGN/);
  // A repeat run tells nobody twice.
  assert.equal((await advance({ notices: true })).noticed, 0);
  assert.equal((await notices(referrer)).length, 1);
});

test('the first-tip notice names the person for a BRM covering today', async (t) => {
  const { w, referrer, profileId, advance, notices } = await setup(t);
  await w.query(
    `INSERT INTO referral_brms (id, user_id, display_name, starts_on, created_by)
     VALUES (gen_random_uuid(), $1, 'Funke Adeyemi', '2026-12-01', $1)`,
    [referrer],
  );
  await w.tip({ profileId }, later(1));
  await advance({ notices: true });
  assert.deepEqual(
    (await notices(referrer)).map((n) => n.title),
    ['@kemi got their first tip'],
  );
});

/* Where stages show */

test('every read shows first tip as a stage and a date, never an amount', async (t) => {
  const { database, w, referrer, profileId, advance } = await setup(t);
  await w.query(
    `INSERT INTO referral_brms (id, user_id, display_name, starts_on, created_by)
     VALUES (gen_random_uuid(), $1, 'Funke Adeyemi', '2026-09-01', $1)`,
    [referrer],
  );
  await w.query(`UPDATE profiles SET first_published_at = $2 WHERE id = $1`, [
    profileId,
    later(1),
  ]);
  await w.tip({ profileId }, later(2), { gross: 123400 });
  await advance();
  const db = database.db;

  const mine = await myReferrals(db, referrer, WHEN);
  assert.deepEqual(mine.counts, {
    signedUp: 1,
    pageLive: 1,
    firstTip: 1,
    qualified: 0,
  });
  assert.equal(mine.people[0].stage, 'first_tip');
  assert.equal(mine.people[0].firstTipAt, later(2).toISOString());

  const [ops] = await opsReferralRows(db, { referrerUserId: referrer });
  assert.equal(ops.stage, 'first_tip');
  assert.equal(ops.firstTipAt, later(2).toISOString());

  const [brm] = await opsBrmSummaries(db, {
    from: later(0),
    to: later(30),
  });
  assert.equal(brm.counts.firstTip, 1);

  const [row] = await brmExportRows(db, { userId: referrer });
  assert.equal(row.stage, 'first_tip');
  assert.equal(row.firstTipAt, later(2).toISOString());

  // The random referral code (and the link carrying it) can hold any digits: left out.
  for (const read of [mine, ops, brm, row])
    assert.doesNotMatch(
      JSON.stringify(read).replace(/"(code|link)":"[^"]*"/g, ''),
      /1234|gross|amount/i,
    );
});

/* The instant path */

test('a tip completing moves its page owner straight away, with one notice; the daily run adds none', async (t) => {
  const { database, w, referrer, profileId, firstTipAt, advance, notices } =
    await setup(t);
  const tipId = await w.tip({ profileId }, later(1));
  const moved = await advanceReferralsFor(
    database.db,
    { tipId },
    { now: WHEN, notices: true },
  );
  assert.equal(moved.firstTip, 1);
  assert.equal(moved.noticed, 1);
  assert.equal(await firstTipAt(), later(1).toISOString());
  assert.equal((await notices(referrer)).length, 1);

  // The 01:00 safety net later: nothing moves and nobody is told twice.
  const daily = await advance({ notices: true });
  assert.equal(daily.firstTip, 0);
  assert.equal(daily.noticed, 0);
  assert.equal((await notices(referrer)).length, 1);
});

test('a business tip moves every owner it belongs to, and nobody else', async (t) => {
  const { database, w, referrer, firstTipAt } = await setup(t);
  const owner1 = await w.user();
  const owner2 = await w.user();
  const bystander = await w.user();
  const a = await w.referral(referrer, owner1, { createdAt: SIGNED_UP });
  const b = await w.referral(referrer, owner2, { createdAt: SIGNED_UP });
  const c = await w.referral(referrer, bystander, { createdAt: SIGNED_UP });
  const bystanderProfile = await w.profile(bystander);
  await w.tip({ profileId: bystanderProfile }, later(1));
  const { businessId, locationId } = await w.business(owner1);
  await w.manage(businessId, owner2);
  const staffer = await w.user();
  const staffProfile = await w.profile(staffer);
  const tipId = await w.tip({ profileId: staffProfile }, later(2), {
    locationId,
  });
  const moved = await advanceReferralsFor(
    database.db,
    { tipId },
    { now: WHEN, notices: false },
  );
  assert.equal(moved.firstTip, 2);
  assert.equal(await firstTipAt(a), later(2).toISOString());
  assert.equal(await firstTipAt(b), later(2).toISOString());
  assert.equal(await firstTipAt(c), null);
});

test('a page published and a business verified move page live straight away', async (t) => {
  const { database, w, referrer, referred, profileId, id, notices } =
    await setup(t);
  await w.query(`UPDATE profiles SET first_published_at = $2 WHERE id = $1`, [
    profileId,
    later(2),
  ]);
  const page = await advanceReferralsFor(
    database.db,
    { profileId },
    { now: WHEN, notices: true },
  );
  assert.equal(page.pageLive, 1);
  assert.equal(
    (await w.attribution(id)).page_live_at.toISOString(),
    later(2).toISOString(),
  );
  assert.equal((await notices(referrer, 'referral_page_live')).length, 1);

  const owner = await w.user();
  const own = await w.referral(referrer, owner, { createdAt: SIGNED_UP });
  const { businessId } = await w.business(owner, { verifiedAt: later(4) });
  const business = await advanceReferralsFor(
    database.db,
    { businessId },
    { now: WHEN, notices: false },
  );
  assert.equal(business.pageLive, 1);
  assert.equal(
    (await w.attribution(own)).page_live_at.toISOString(),
    later(4).toISOString(),
  );
  void referred;
});

test('a refund landing raises the after-qualify flag at once, and never moves a stage back', async (t) => {
  const { database, w, referrer, profileId, id, firstTipAt } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  const second = await w.tip({ profileId }, later(2), { gross: 100000 });
  await advanceReferralsFor(
    database.db,
    { tipId: second },
    { now: WHEN, notices: false },
  );
  await w.refund(second, { by: referrer, createdAt: later(5) });
  const moved = await advanceReferralsFor(
    database.db,
    { tipId: second },
    { now: WHEN, notices: false },
  );
  assert.equal(moved.flagged, 1);
  const row = await w.attribution(id);
  assert.equal(row.qualified_at.toISOString(), later(2).toISOString());
  assert.equal(await firstTipAt(), later(1).toISOString());
  assert.deepEqual(
    (await w.flags(id)).map((f) => f.kind),
    ['refunded_after_qualify'],
  );
});

test('a tip, page or business with no referral behind it moves nothing', async (t) => {
  const { database, w } = await setup(t);
  const stranger = await w.user();
  const strangerProfile = await w.profile(stranger);
  const tipId = await w.tip({ profileId: strangerProfile }, later(1));
  const none = {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  };
  for (const scope of [
    { tipId },
    { profileId: strangerProfile },
    { businessId: (await w.business(stranger)).businessId },
    { tipId: '00000000-0000-4000-8000-000000000000' },
  ])
    assert.deepEqual(
      await advanceReferralsFor(database.db, scope, {
        now: WHEN,
        notices: true,
      }),
      none,
    );
});

test('two tips completing at once give one first-tip notice', async (t) => {
  const { database, w, referrer, profileId, firstTipAt, notices } =
    await setup(t);
  // Small tips, so the referral reaches first tip and not qualified.
  const one = await w.tip({ profileId }, later(1), { gross: 50000 });
  const two = await w.tip({ profileId }, later(1, 2), { gross: 50000 });
  const results = await Promise.all(
    [one, two, one, two].map((tipId) =>
      advanceReferralsFor(database.db, { tipId }, { now: WHEN, notices: true }),
    ),
  );
  assert.equal(
    results.reduce((n, r) => n + r.firstTip, 0),
    1,
  );
  assert.equal(
    results.reduce((n, r) => n + r.noticed, 0),
    1,
  );
  assert.equal((await notices(referrer)).length, 1);
  assert.equal(await firstTipAt(), later(1).toISOString());
});

/* The migration's backfill */

test('the backfill sets first tip from counting tips, and from qualified when none counts now', async (t) => {
  const { database, w, referrer, profileId, id, firstTipAt } = await setup(t);
  const sqlText = readFileSync(
    new URL('../../drizzle/0170_referral_first_tip.sql', import.meta.url),
    'utf8',
  );
  const backfill = sqlText
    .split('--> statement-breakpoint')
    .map((part) => part.trim())
    .find((part) => part.includes('UPDATE "referral_attributions"'));
  assert.ok(backfill, 'the migration has its backfill');

  // Kemi: one counting tip (and a USD one before it).
  await w.tip({ profileId }, later(1), { currency: 'USD' });
  await w.tip({ profileId }, later(3));

  // Tola qualified on two tips; both were refunded since: first tip is the qualified time.
  const tola = await w.user();
  const tolaProfile = await w.profile(tola);
  const tolaId = await w.referral(referrer, tola, { createdAt: SIGNED_UP });
  for (const day of [2, 4]) {
    const tip = await w.tip({ profileId: tolaProfile }, later(day));
    await w.refund(tip, { by: referrer, createdAt: later(6) });
  }
  await w.query(
    `UPDATE referral_attributions SET qualified_at = $2 WHERE id = $1`,
    [tolaId, later(4)],
  );

  // Bayo: a tip before sign-up only; Dami: excluded.
  const bayo = await w.user();
  const bayoProfile = await w.profile(bayo);
  const bayoId = await w.referral(referrer, bayo, { createdAt: SIGNED_UP });
  await w.tip({ profileId: bayoProfile }, later(-2));
  const dami = await w.user();
  const damiProfile = await w.profile(dami);
  const damiId = await w.referral(referrer, dami, { createdAt: SIGNED_UP });
  await w.tip({ profileId: damiProfile }, later(1));
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2, excluded_reason = 'Test' WHERE id = $1`,
    [damiId, WHEN],
  );

  // Business owners: Sade joined as a co-owner on day 10, so the day-4 team tip is not hers and
  // the day-11 one is; Femi's tip was made at his location (a member's page) on day 12; Lola was
  // removed and Wale only manages a location, so neither gets the business's tips.
  const founder = await w.user();
  const { businessId, locationId } = await w.business(founder, {
    verifiedAt: later(1),
  });
  const sade = await w.user();
  const sadeId = await w.referral(referrer, sade, { createdAt: SIGNED_UP });
  await w.manage(businessId, sade, { joinedAt: later(10) });
  await w.tip({ teamLocationId: locationId }, later(4));
  await w.tip({ teamLocationId: locationId }, later(11));
  const femi = await w.user();
  const femiId = await w.referral(referrer, femi, { createdAt: SIGNED_UP });
  const femiBusiness = await w.business(femi, { verifiedAt: later(1) });
  const staffer = await w.user();
  await w.tip({ profileId: await w.profile(staffer) }, later(12), {
    locationId: femiBusiness.locationId,
  });
  const lola = await w.user();
  const lolaId = await w.referral(referrer, lola, { createdAt: SIGNED_UP });
  await w.manage(businessId, lola, { removed: true });
  const wale = await w.user();
  const waleId = await w.referral(referrer, wale, { createdAt: SIGNED_UP });
  await w.manage(businessId, wale, { role: 'location_manager', locationId });

  // Tunde's only tip came after his 90-day window ended.
  const tunde = await w.user();
  const tundeProfile = await w.profile(tunde);
  const tundeId = await w.referral(referrer, tunde, { createdAt: SIGNED_UP });
  await w.tip({ profileId: tundeProfile }, later(91));

  await database.pool.query(backfill);
  assert.equal(await firstTipAt(sadeId), later(11).toISOString());
  assert.equal(await firstTipAt(femiId), later(12).toISOString());
  assert.equal(await firstTipAt(lolaId), null);
  assert.equal(await firstTipAt(waleId), null);
  assert.equal(await firstTipAt(tundeId), null);
  assert.equal(await firstTipAt(id), later(3).toISOString());
  assert.equal(await firstTipAt(tolaId), later(4).toISOString());
  assert.equal(await firstTipAt(bayoId), null);
  assert.equal(await firstTipAt(damiId), null);
  // The backfill tells nobody.
  assert.equal(
    (
      await w.rows(
        `SELECT 1 FROM notifications WHERE kind = 'referral_first_tip'`,
      )
    ).length,
    0,
  );
});
