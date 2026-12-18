import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advanceReferralStages,
  clearFlag,
  purgeExpiredDeviceMarks,
  setReferralSettings,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { DAY, NOW, daysAfter, referralWorld } from './referral-fixtures.mjs';

// Referral links, Task 4 (spec 2026-12-08 §6, §7): stages move once, never back; the qualifying rule
// follows collect-trust (SUCCEEDED, no non-FAILED refund, no dispute). Times are pinned.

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
  const profileId = await w.profile(referred);
  const id = await w.referral(referrer, referred, { createdAt: SIGNED_UP });
  const advance = (extra = {}) =>
    advanceReferralStages(database.db, { now: WHEN, ...extra });
  return { database, w, referrer, referred, profileId, id, advance };
}

test('page live is the page first_published_at, only once', async (t) => {
  const { w, referred, id, advance, database } = await setup(t);
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  });
  assert.equal((await w.attribution(id)).page_live_at, null);

  await w.query(
    `UPDATE profiles SET first_published_at = $2 WHERE user_id = $1`,
    [referred, later(3)],
  );
  assert.equal((await advance()).pageLive, 1);
  assert.equal(
    (await w.attribution(id)).page_live_at.toISOString(),
    later(3).toISOString(),
  );

  // First time wins: a later change to the source or a repeat run leaves it.
  await w.query(
    `UPDATE profiles SET first_published_at = $2 WHERE user_id = $1`,
    [referred, later(9)],
  );
  assert.equal((await advance()).pageLive, 0);
  assert.equal(
    (await w.attribution(id)).page_live_at.toISOString(),
    later(3).toISOString(),
  );
  void database;
});

test('page live is the earliest of the page and an owned verified business', async (t) => {
  const { w, referred, id, advance } = await setup(t);
  await w.query(
    `UPDATE profiles SET first_published_at = $2 WHERE user_id = $1`,
    [referred, later(10)],
  );
  await w.business(referred, { verifiedAt: later(4) });
  await advance();
  assert.equal(
    (await w.attribution(id)).page_live_at.toISOString(),
    later(4).toISOString(),
  );
});

test('page live from a verified business alone; a suspended one was verified; pending is not', async (t) => {
  const { w, referrer, id, advance } = await setup(t);
  const owner = await w.user();
  const own = await w.referral(referrer, owner, { createdAt: SIGNED_UP });
  await w.business(owner, { status: 'pending' });
  await advance();
  assert.equal((await w.attribution(own)).page_live_at, null);
  await w.business(owner, { status: 'suspended', verifiedAt: later(2) });
  await advance();
  // A later suspension does not undo it: verified_at is what counts.
  assert.equal(
    (await w.attribution(own)).page_live_at.toISOString(),
    later(2).toISOString(),
  );
  void id;
});

test('an owner who was removed, and a location manager, make no page live', async (t) => {
  const { w, referrer, advance } = await setup(t);
  const removed = await w.user();
  const manager = await w.user();
  const founder = await w.user();
  const a = await w.referral(referrer, removed, { createdAt: SIGNED_UP });
  const b = await w.referral(referrer, manager, { createdAt: SIGNED_UP });
  const { businessId, locationId } = await w.business(founder);
  await w.manage(businessId, removed, { removed: true });
  await w.manage(businessId, manager, { role: 'location_manager', locationId });
  await advance();
  assert.equal((await w.attribution(a)).page_live_at, null);
  assert.equal((await w.attribution(b)).page_live_at, null);
});

test('one tip of 2,000 naira is not enough; 1,000 + 999.99 is not enough; 1,000 + 1,000 is', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 200000 });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);

  const second = await setup(t);
  await second.w.tip({ profileId: second.profileId }, later(1), {
    gross: 100000,
  });
  await second.w.tip({ profileId: second.profileId }, later(2), {
    gross: 99999,
  });
  assert.equal((await second.advance()).qualified, 0);

  const third = await setup(t);
  await third.w.tip({ profileId: third.profileId }, later(1), {
    gross: 100000,
  });
  const secondTipAt = later(2, 3);
  await third.w.tip({ profileId: third.profileId }, secondTipAt, {
    gross: 100000,
  });
  assert.equal((await third.advance()).qualified, 1);
  assert.equal(
    (await third.w.attribution(third.id)).qualified_at.toISOString(),
    secondTipAt.toISOString(),
  );
});

test('qualified_at is the tip where both thresholds were first met, not the last tip', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 50000 });
  await w.tip({ profileId }, later(2), { gross: 50000 });
  // The third tip makes the total, the fourth only adds to it.
  await w.tip({ profileId }, later(3), { gross: 100000 });
  await w.tip({ profileId }, later(4), { gross: 100000 });
  await advance();
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(3).toISOString(),
  );
});

test('a tip in another currency counts toward neither the number nor the total', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 150000 });
  await w.tip({ profileId }, later(2), { gross: 100000, currency: 'USD' });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);

  await w.tip({ profileId }, later(3), { gross: 60000 });
  assert.equal((await advance()).qualified, 1);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(3).toISOString(),
  );
});

test('failed, cancelled and draft tips do not count', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000, status: 'FAILED' });
  await w.tip({ profileId }, later(3), { gross: 100000, status: 'CANCELLED' });
  await advance();
  assert.equal((await w.attribution(id)).qualified_at, null);
});

test('a refunded or disputed tip does not count; a failed refund does not matter', async (t) => {
  for (const [label, mark, qualifies] of [
    [
      'PAID refund',
      (w, tip, by) => w.refund(tip, { status: 'PAID', by }),
      false,
    ],
    [
      'REQUESTED refund',
      (w, tip, by) => w.refund(tip, { status: 'REQUESTED', by }),
      false,
    ],
    [
      'UNKNOWN refund',
      (w, tip, by) => w.refund(tip, { status: 'UNKNOWN', by }),
      false,
    ],
    [
      'FAILED refund',
      (w, tip, by) => w.refund(tip, { status: 'FAILED', by }),
      true,
    ],
    ['open dispute', (w, tip) => w.dispute(tip, { status: 'open' }), false],
    ['won dispute', (w, tip) => w.dispute(tip, { status: 'won' }), false],
  ]) {
    const { w, profileId, id, advance, referrer } = await setup(t);
    const first = await w.tip({ profileId }, later(1), { gross: 100000 });
    await w.tip({ profileId }, later(2), { gross: 100000 });
    await mark(w, first, referrer);
    await advance();
    assert.equal(
      (await w.attribution(id)).qualified_at !== null,
      qualifies,
      label,
    );
  }
});

test('a tip on day 90 counts, a tip on day 91 does not', async (t) => {
  const on90 = await setup(t);
  await on90.w.tip({ profileId: on90.profileId }, later(1), { gross: 100000 });
  await on90.w.tip({ profileId: on90.profileId }, later(90), { gross: 100000 });
  await on90.advance();
  assert.equal(
    (await on90.w.attribution(on90.id)).qualified_at.toISOString(),
    later(90).toISOString(),
  );

  const on91 = await setup(t);
  await on91.w.tip({ profileId: on91.profileId }, later(1), { gross: 100000 });
  await on91.w.tip({ profileId: on91.profileId }, later(91), { gross: 100000 });
  await on91.advance();
  assert.equal((await on91.w.attribution(on91.id)).qualified_at, null);
});

test('a tip from before sign-up or after now does not count', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  await w.tip({ profileId }, later(-1), { gross: 100000 });
  await w.tip({ profileId }, daysAfter(WHEN, 1), { gross: 100000 });
  await w.tip({ profileId }, later(5), { gross: 100000 });
  await advance();
  assert.equal((await w.attribution(id)).qualified_at, null);
});

test('after qualifying, a dispute or refund leaves the stage and raises one flag for staff', async (t) => {
  const { w, profileId, id, advance, database, referrer } = await setup(t);
  const first = await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  const qualifiedAt = later(2);
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 1,
    qualified: 1,
    flagged: 0,
    noticed: 0,
  });

  await w.dispute(first, { createdAt: later(20) });
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 1,
    noticed: 0,
  });
  const row = await w.attribution(id);
  assert.equal(row.qualified_at.toISOString(), qualifiedAt.toISOString());
  assert.deepEqual(
    (await w.flags(id)).map((f) => f.kind),
    ['refunded_after_qualify'],
  );

  // Raised once per referral: a repeat, a second refund, and a cleared flag raise nothing new.
  await w.refund(first, { status: 'PAID', createdAt: later(21), by: referrer });
  assert.equal((await advance()).flagged, 0);
  const [flag] = await w.rows(
    `SELECT id FROM referral_flags WHERE attribution_id = $1`,
    [id],
  );
  await clearFlag(database.db, {
    actorId: referrer,
    flagId: flag.id,
    reason: 'Checked the dispute with support',
  });
  assert.equal((await advance()).flagged, 0);
  assert.equal((await w.flags(id)).length, 1);
  void profileId;
});

test('a refund that came before the stage does not raise the after-qualify flag', async (t) => {
  const { w, profileId, id, advance, referrer } = await setup(t);
  const refunded = await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.refund(refunded, {
    status: 'PAID',
    createdAt: later(1, 2),
    by: referrer,
  });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  await w.tip({ profileId }, later(3), { gross: 100000 });
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 1,
    qualified: 1,
    flagged: 0,
    noticed: 0,
  });
  assert.deepEqual(await w.flags(id), []);
});

test('changed settings apply only to referrals that have not qualified yet', async (t) => {
  const { w, profileId, id, advance, database, referrer } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  await advance();
  const qualifiedAt = (await w.attribution(id)).qualified_at.toISOString();

  await setReferralSettings(database.db, {
    actorId: referrer,
    settings: { minTips: 3, minTotalMinor: 200000, windowDays: 90 },
    reason: 'Raising the bar for the next intake',
  });
  // The old row keeps its stage; a newer sign-up with the same two tips does not qualify.
  const newcomer = await w.user();
  const newProfile = await w.profile(newcomer);
  const newId = await w.referral(referrer, newcomer, { createdAt: SIGNED_UP });
  await w.tip({ profileId: newProfile }, later(1), { gross: 100000 });
  await w.tip({ profileId: newProfile }, later(2), { gross: 100000 });
  assert.equal((await advance()).qualified, 0);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    qualifiedAt,
  );
  assert.equal((await w.attribution(newId)).qualified_at, null);

  await w.tip({ profileId: newProfile }, later(3), { gross: 100000 });
  assert.equal((await advance()).qualified, 1);
  assert.equal(
    (await w.attribution(newId)).qualified_at.toISOString(),
    later(3).toISOString(),
  );
});

test('the window setting shortens or lengthens what counts', async (t) => {
  const { w, profileId, id, advance, database, referrer } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(20), { gross: 100000 });
  await setReferralSettings(database.db, {
    actorId: referrer,
    settings: { minTips: 2, minTotalMinor: 200000, windowDays: 10 },
    reason: 'A ten day window for this intake',
  });
  await advance();
  assert.equal((await w.attribution(id)).qualified_at, null);
  await setReferralSettings(database.db, {
    actorId: referrer,
    settings: { minTips: 2, minTotalMinor: 200000, windowDays: 30 },
    reason: 'Back to a thirty day window',
  });
  await advance();
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(20).toISOString(),
  );
});

test('an excluded referral never advances: no stage, no flag', async (t) => {
  const { w, profileId, id, advance, referrer, referred } = await setup(t);
  await w.query(
    `UPDATE profiles SET first_published_at = $2 WHERE user_id = $1`,
    [referred, later(1)],
  );
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  await w.bank(profileId, 'hash-shared');
  await w.bank(await w.profile(referrer), 'hash-shared');
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2, excluded_reason = 'checked' WHERE id = $1`,
    [id, later(5)],
  );
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  });
  const row = await w.attribution(id);
  assert.equal(row.page_live_at, null);
  assert.equal(row.qualified_at, null);
  assert.deepEqual(await w.flags(id), []);
});

test('a team tip at an owned business location counts, and so does a tip made at one', async (t) => {
  const { w, referred, id, advance } = await setup(t);
  const { locationId } = await w.business(referred);
  await w.tip({ teamLocationId: locationId }, later(1), { gross: 100000 });
  await w.tip({ teamLocationId: locationId }, later(2), { gross: 100000 });
  await advance();
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(2).toISOString(),
  );

  const other = await setup(t);
  const { locationId: spot } = await other.w.business(other.referred);
  const staffer = await other.w.user();
  const staffProfile = await other.w.profile(staffer);
  await other.w.tip({ profileId: staffProfile }, later(1), {
    gross: 100000,
    locationId: spot,
  });
  await other.w.tip({ profileId: staffProfile }, later(2), {
    gross: 100000,
    locationId: spot,
  });
  await other.advance();
  assert.equal(
    (await other.w.attribution(other.id)).qualified_at.toISOString(),
    later(2).toISOString(),
  );
});

test('a tip in another currency at an owned business location counts toward neither the number nor the total', async (t) => {
  const { w, referred, id, advance } = await setup(t);
  const { locationId } = await w.business(referred);
  const staffer = await w.user();
  const staffProfile = await w.profile(staffer);
  // One naira tip, then a large dollar tip made at the location and another for its team: were the
  // naira filter missing they would be a second and third tip and far past the total.
  await w.tip({ teamLocationId: locationId }, later(1), { gross: 100000 });
  await w.tip({ profileId: staffProfile }, later(2), {
    gross: 5000000,
    locationId,
    currency: 'USD',
  });
  await w.tip({ teamLocationId: locationId }, later(3), {
    gross: 5000000,
    currency: 'USD',
  });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);
});

test('a team tip at a business they no longer own, or only manage, does not count', async (t) => {
  const { w, referred, id, advance } = await setup(t);
  const founder = await w.user();
  const { businessId, locationId } = await w.business(founder);
  await w.manage(businessId, referred, {
    role: 'location_manager',
    locationId,
  });
  await w.tip({ teamLocationId: locationId }, later(1), { gross: 100000 });
  await w.tip({ teamLocationId: locationId }, later(2), { gross: 100000 });
  const gone = await w.business(referred);
  await w.query(
    `UPDATE business_managers SET removed_at = $2 WHERE business_id = $1`,
    [gone.businessId, later(0, 1)],
  );
  await w.tip({ teamLocationId: gone.locationId }, later(3), { gross: 100000 });
  await advance();
  assert.equal((await w.attribution(id)).qualified_at, null);
});

test('one tip matched by both their page and their business location counts once', async (t) => {
  const { w, referred, profileId, id, advance } = await setup(t);
  const { locationId } = await w.business(referred);
  // One 2,000 naira tip to their own page, made at their own location: two ways to own it.
  await w.tip({ profileId }, later(1), { gross: 200000, locationId });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);
  // A second tip, again matched twice, is what makes two.
  const second = await w.tip({ profileId }, later(2), {
    gross: 1000,
    locationId,
  });
  assert.equal((await advance()).qualified, 1);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(2).toISOString(),
  );
  void second;
});

test('a shared bank account raises same_bank once, through pages and businesses, on either side', async (t) => {
  const { w, referrer, referred, profileId, id, advance } = await setup(t);
  assert.equal((await advance()).flagged, 0);
  const referrerProfile = await w.profile(referrer);
  await w.bank(profileId, 'hash-a');
  await w.bank(referrerProfile, 'hash-b');
  assert.equal((await advance()).flagged, 0);

  await w.bank(referrerProfile, 'hash-a', { provider: 'other' });
  assert.equal((await advance()).flagged, 1);
  assert.deepEqual(
    (await w.flags(id)).map((f) => f.kind),
    ['same_bank'],
  );
  assert.equal((await advance()).flagged, 0);

  // Through a business the referred account owns, against the referrer's page.
  const businessSide = await setup(t);
  const { businessId } = await businessSide.w.business(businessSide.referred);
  const refPage = await businessSide.w.profile(businessSide.referrer);
  await businessSide.w.bank(businessId, 'hash-z', { business: true });
  await businessSide.w.bank(refPage, 'hash-z');
  assert.equal((await businessSide.advance()).flagged, 1);

  // A destination with no hash (not collect) matches nothing.
  const none = await setup(t);
  await none.w.bank(none.profileId, null);
  await none.w.bank(await none.w.profile(none.referrer), null);
  assert.equal((await none.advance()).flagged, 0);
  void referred;
});

test('advancing one referrer leaves other referrers alone', async (t) => {
  const { w, referrer, referred, id, advance } = await setup(t);
  const otherReferrer = await w.user();
  const otherReferred = await w.user();
  const otherId = await w.referral(otherReferrer, otherReferred, {
    createdAt: SIGNED_UP,
  });
  await w.query(
    `UPDATE profiles SET first_published_at = $1 WHERE user_id = $2`,
    [later(1), referred],
  );
  await w.profile(otherReferred, { publishedAt: later(1) });
  assert.equal((await advance({ referrerUserId: referrer })).pageLive, 1);
  assert.notEqual((await w.attribution(id)).page_live_at, null);
  assert.equal((await w.attribution(otherId)).page_live_at, null);
  assert.equal((await advance()).pageLive, 1);
});

test('purge deletes marks past expires_at in batches, keeps live ones, and a repeat deletes none', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const owner = await w.user();
  const codeId = await w.code(owner, 'PURGE22');
  const insert = (expires, n) =>
    w.query(
      `INSERT INTO referral_device_marks (id, device_hash, code_id, first_seen_at, expires_at)
       SELECT gen_random_uuid(), 'hash-' || g, $1, $2, $3 FROM generate_series(1, $4) g`,
      [codeId, daysAfter(NOW, -40), expires, n],
    );
  await insert(daysAfter(NOW, -1), 1500);
  await insert(NOW, 3);
  await insert(daysAfter(NOW, 1), 4);
  assert.deepEqual(await purgeExpiredDeviceMarks(database.db, { now: NOW }), {
    deleted: 1503,
  });
  assert.equal(await database.count('referral_device_marks'), 4);
  assert.deepEqual(await purgeExpiredDeviceMarks(database.db, { now: NOW }), {
    deleted: 0,
  });
  assert.equal(await database.count('referral_device_marks'), 4);
});

test('after qualifying, a refund alone raises refunded_after_qualify; a failed refund does not', async (t) => {
  for (const [status, raised] of [
    ['PAID', true],
    ['REQUESTED', true],
    ['FAILED', false],
  ]) {
    const { w, profileId, id, advance, referrer } = await setup(t);
    const first = await w.tip({ profileId }, later(1), { gross: 100000 });
    await w.tip({ profileId }, later(2), { gross: 100000 });
    assert.equal((await advance()).qualified, 1);
    await w.refund(first, { status, createdAt: later(20), by: referrer });
    assert.equal((await advance()).flagged, raised ? 1 : 0, status);
    assert.deepEqual(
      (await w.flags(id)).map((f) => f.kind),
      raised ? ['refunded_after_qualify'] : [],
      status,
    );
    assert.notEqual((await w.attribution(id)).qualified_at, null);
  }
});

test('a tip after now does not count, even inside the window', async (t) => {
  const { w, referrer, advance } = await setup(t);
  const user = await w.user();
  const page = await w.profile(user);
  const id = await w.referral(referrer, user, {
    createdAt: daysAfter(WHEN, -10),
  });
  await w.tip({ profileId: page }, daysAfter(WHEN, -5), { gross: 100000 });
  const future = daysAfter(WHEN, 1);
  await w.tip({ profileId: page }, future, { gross: 100000 });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);
  // Once now has passed that tip, it counts, and qualified_at is its completed_at.
  assert.equal((await advance({ now: daysAfter(WHEN, 2) })).qualified, 1);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    future.toISOString(),
  );
});

test('the money floor comes from the settings', async (t) => {
  const { w, profileId, id, advance, database, referrer } = await setup(t);
  await setReferralSettings(database.db, {
    actorId: referrer,
    settings: { minTips: 2, minTotalMinor: 500000, windowDays: 90 },
    reason: 'A higher money floor for the intake',
  });
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  assert.equal((await advance()).qualified, 0);
  await w.tip({ profileId }, later(3), { gross: 300000 });
  assert.equal((await advance()).qualified, 1);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    later(3).toISOString(),
  );
});

test('a referral that already qualified is not re-evaluated when the settings change', async (t) => {
  const { w, profileId, id, advance, database, referrer } = await setup(t);
  await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  await w.tip({ profileId }, later(3), { gross: 100000 });
  await advance();
  const qualifiedAt = later(2).toISOString();
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    qualifiedAt,
  );
  // A stricter rule that its three tips still meet would move qualified_at to the third tip.
  await setReferralSettings(database.db, {
    actorId: referrer,
    settings: { minTips: 3, minTotalMinor: 200000, windowDays: 90 },
    reason: 'A stricter rule for the next intake',
  });
  assert.equal((await advance()).qualified, 0);
  assert.equal(
    (await w.attribution(id)).qualified_at.toISOString(),
    qualifiedAt,
  );
});

test('tips at the location of a business they used to own do not count', async (t) => {
  const { w, referred, id, advance } = await setup(t);
  const gone = await w.business(referred);
  await w.query(
    `UPDATE business_managers SET removed_at = $2 WHERE business_id = $1`,
    [gone.businessId, later(0, 1)],
  );
  await w.tip({ teamLocationId: gone.locationId }, later(1), { gross: 100000 });
  await w.tip({ teamLocationId: gone.locationId }, later(2), { gross: 100000 });
  const staffer = await w.profile(await w.user());
  await w.tip({ profileId: staffer }, later(3), {
    gross: 100000,
    locationId: gone.locationId,
  });
  await w.tip({ profileId: staffer }, later(4), {
    gross: 100000,
    locationId: gone.locationId,
  });
  assert.equal((await advance()).qualified, 0);
  assert.equal((await w.attribution(id)).qualified_at, null);
});

test('same_bank counts a business only for its open owners, on either side', async (t) => {
  // The referred account only manages a location, or no longer owns the business.
  for (const how of ['location_manager', 'removed_owner']) {
    const { w, referrer, referred, advance } = await setup(t);
    const founder = await w.user();
    const { businessId, locationId } = await w.business(founder);
    await w.manage(
      businessId,
      referred,
      how === 'location_manager'
        ? { role: 'location_manager', locationId }
        : { removed: true },
    );
    await w.bank(businessId, 'hash-biz', { business: true });
    await w.bank(await w.profile(referrer), 'hash-biz');
    assert.equal((await advance()).flagged, 0, how);
  }
  // Same on the referrer's side.
  for (const how of ['location_manager', 'removed_owner']) {
    const { w, referrer, referred, profileId, advance } = await setup(t);
    const founder = await w.user();
    const { businessId, locationId } = await w.business(founder);
    await w.manage(
      businessId,
      referrer,
      how === 'location_manager'
        ? { role: 'location_manager', locationId }
        : { removed: true },
    );
    await w.bank(businessId, 'hash-biz', { business: true });
    await w.bank(profileId, 'hash-biz');
    assert.equal((await advance()).flagged, 0, `referrer ${how}`);
    void referred;
  }
});

test('a dispute before qualifying, or a refunded tip after it, raises no after-qualify flag', async (t) => {
  const early = await setup(t);
  const disputed = await early.w.tip({ profileId: early.profileId }, later(1), {
    gross: 100000,
  });
  await early.w.dispute(disputed, { createdAt: later(1, 2) });
  await early.w.tip({ profileId: early.profileId }, later(2), {
    gross: 100000,
  });
  await early.w.tip({ profileId: early.profileId }, later(3), {
    gross: 100000,
  });
  assert.deepEqual(await early.advance(), {
    pageLive: 0,
    firstTip: 1,
    qualified: 1,
    flagged: 0,
    noticed: 0,
  });
  assert.deepEqual(await early.w.flags(early.id), []);

  // A tip completed after the stage was reached never counted, so its refund is no news.
  const late = await setup(t);
  await late.w.tip({ profileId: late.profileId }, later(1), { gross: 100000 });
  await late.w.tip({ profileId: late.profileId }, later(2), { gross: 100000 });
  const after = await late.w.tip({ profileId: late.profileId }, later(5), {
    gross: 100000,
  });
  await late.advance();
  await late.w.refund(after, {
    status: 'PAID',
    createdAt: later(6),
    by: late.referrer,
  });
  await late.w.dispute(after, { createdAt: later(7) });
  assert.equal((await late.advance()).flagged, 0);
  assert.deepEqual(await late.w.flags(late.id), []);
});

test('an excluded referral gets no after-qualify flag', async (t) => {
  const { w, profileId, id, advance } = await setup(t);
  const first = await w.tip({ profileId }, later(1), { gross: 100000 });
  await w.tip({ profileId }, later(2), { gross: 100000 });
  await advance();
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2, excluded_reason = 'checked' WHERE id = $1`,
    [id, later(3)],
  );
  await w.dispute(first, { createdAt: later(20) });
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  });
  assert.deepEqual(await w.flags(id), []);
});

test('co-owners who join a business verified before them: page live and its tips count only from joining, with joined_business', async (t) => {
  // The final review's scenario: three referred accounts added as co-owners of one founder's busy
  // business, verified 200 days before they signed up, each joining on day 5.
  const { w, referrer, advance } = await setup(t);
  const founder = await w.user();
  const { businessId, locationId } = await w.business(founder, {
    verifiedAt: later(-200),
    joinedAt: later(-210),
  });
  const founderReferral = await w.referral(referrer, founder, {
    createdAt: later(-220),
  });
  const joiners = [];
  for (let i = 0; i < 3; i += 1) {
    const joiner = await w.user();
    joiners.push(await w.referral(referrer, joiner, { createdAt: SIGNED_UP }));
    await w.manage(businessId, joiner, { joinedAt: later(5) });
  }
  // Before they joined: two team tips and two tips made at the location. Enough, had they counted.
  const staffer = await w.profile(await w.user());
  await w.tip({ teamLocationId: locationId }, later(1), { gross: 100000 });
  await w.tip({ teamLocationId: locationId }, later(2), { gross: 100000 });
  await w.tip({ profileId: staffer }, later(3), { gross: 100000, locationId });
  await w.tip({ profileId: staffer }, later(4), { gross: 100000, locationId });
  const first = await advance();
  for (const id of joiners) {
    const row = await w.attribution(id);
    assert.equal(row.page_live_at.toISOString(), later(5).toISOString());
    assert.equal(row.qualified_at, null);
    assert.deepEqual(
      (await w.flags(id)).map((flag) => flag.kind),
      ['joined_business'],
    );
  }
  // The founder joined before the business was verified: page live at verification, no flag.
  assert.equal(
    (await w.attribution(founderReferral)).page_live_at.toISOString(),
    later(-200).toISOString(),
  );
  assert.deepEqual(await w.flags(founderReferral), []);
  assert.deepEqual(first, {
    pageLive: 4,
    firstTip: 0,
    qualified: 0,
    flagged: 3,
    noticed: 0,
  });

  // Tips after they joined count; the flag is raised once.
  await w.tip({ teamLocationId: locationId }, later(6), { gross: 100000 });
  await w.tip({ teamLocationId: locationId }, later(7), { gross: 100000 });
  assert.deepEqual(await advance(), {
    pageLive: 0,
    firstTip: 3,
    qualified: 3,
    flagged: 0,
    noticed: 0,
  });
  for (const id of joiners)
    assert.equal(
      (await w.attribution(id)).qualified_at.toISOString(),
      later(7).toISOString(),
    );
});
