import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  businessFreeLimits,
  buyBusinessPro,
  closeLocation,
  confirmProCheckout,
  createPaymentIntent,
  createQuote,
  currentProPrice,
  DEMO_PROFILES,
  endPaidMonth,
  expireDuePeriods,
  leaveBusiness,
  mailSealing,
  myWork,
  publicBusiness,
  publicLocation,
  publicStaffTipPage,
  removeMember,
  reportBusiness,
  saveFreeLimitChoice,
  searchBusinessPeople,
  sendBusinessProReminders,
  startShift,
  sweepBusinessFreeLimits,
} from '../../dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedManager,
  seedMember,
} from './business-fixtures.mjs';
import { proClockAfter, useDatabase } from './helpers.mjs';

// Business Free's limits once Business Pro has ended (owner, 24 Dec 2026), behind the
// business_free_limits switch: 3 staff at 1 place take tips, everyone stays on the team.
const sealing = mailSealing(Buffer.alloc(32, 9));
const ADA_USER = DEMO_PROFILES[0].userId;
const TOBI_USER = DEMO_PROFILES[1].userId;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PRICE = 500000n;
const ON = { freeLimitsOn: true };
const plus = (date, ms) => new Date(new Date(date).getTime() + ms);
const refused = (promise, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.code, code, error.stack);
    return true;
  });

/** Five staff at the older place (a to e, by when they joined) and one at the newer one (z). */
async function setup(t) {
  const db = await useDatabase(t);
  await db.fresh();
  const price = await currentProPrice(db.db, plus(new Date(), DAY), 'business');
  const NOW = proClockAfter(price.effectiveFrom);
  const q = (text, values = []) =>
    db.pool.query(text, values).then((result) => result.rows);
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA_USER],
  );
  const biz = await seedBusiness(db, {
    locations: [
      { slug: 'vi', name: 'Victoria Island' },
      { slug: 'lekki', name: 'Lekki' },
    ],
  });
  const [vi, lekki] = biz.locations.map((l) => l.id);
  await q(
    `UPDATE business_locations SET created_at = $2::timestamptz WHERE id = $1`,
    [vi, plus(NOW, -90 * DAY)],
  );
  const person = async (name) => {
    const userId = randomUUID();
    const profileId = randomUUID();
    await q(
      `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
      [userId, `${name}@example.com`],
    );
    await q(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, status, page_state, visibility)
       VALUES ($1, $2, $3, $3, $3, 'active', 'live', 'public')`,
      [profileId, userId, name],
    );
    return { userId, profileId, handle: name };
  };
  const team = {};
  const join = async (name, locationId, joinedDaysAgo, who) => {
    const known = who ?? (await person(`staff_${name}`));
    const { memberId } = await seedMember(db, {
      locationId,
      profileId: known.profileId,
      shownName: `Staff ${name.toUpperCase()}`,
      now: plus(NOW, -joinedDaysAgo * DAY),
    });
    team[name] = { ...known, memberId };
    return team[name];
  };
  for (const [i, name] of ['a', 'b', 'c', 'd', 'e'].entries())
    await join(name, vi, 50 - i);
  await join('z', lekki, 60);
  /** Business Pro ended; `startsIn` days from now the limit starts (negative: it has). */
  const lapse = (startsIn = null) =>
    q(
      `UPDATE businesses SET plan = 'free', pro_lapsed_at = $2, free_limit_starts_at = $3 WHERE id = $1`,
      [
        biz.businessId,
        plus(NOW, -20 * DAY),
        startsIn === null ? null : plus(NOW, startsIn * DAY),
      ],
    );
  const business = async () =>
    (await q('SELECT * FROM businesses WHERE id = $1', [biz.businessId]))[0];
  const mails = async (type) =>
    (
      await q(
        `SELECT user_id FROM mail_messages WHERE type = $1 ORDER BY created_at`,
        [type],
      )
    ).map((row) => row.user_id);
  const shifts = () =>
    q(
      `SELECT member_id, ended_at, ended_by FROM business_shifts ORDER BY started_at`,
    );
  const read = (now = NOW, viewer = {}) =>
    businessFreeLimits(db.db, biz.businessId, viewer, now);
  const ids = (...names) => names.map((name) => team[name].memberId);
  const choose = (locationId, names, now = NOW, userId = ADA_USER) =>
    saveFreeLimitChoice(
      db.db,
      userId,
      biz.businessId,
      { locationId, memberIds: ids(...names) },
      now,
    );
  const sweep = (now = NOW, on = true) =>
    sweepBusinessFreeLimits(db.db, { on, now, sealing });
  const tip = async (name, now = NOW, options = ON, more = {}) => {
    const quote =
      more.quote ??
      (await createQuote(db.db, {
        handle: team[name].handle,
        tipMinor: 200000n,
        currency: 'NGN',
        now,
        ...options,
        ...(options.sharesOn ? { businessMemberId: team[name].memberId } : {}),
      }));
    return {
      quote,
      intent: await createPaymentIntent(db.db, {
        quoteId: quote.quoteId,
        idempotencyKey: more.key ?? randomUUID(),
        businessMemberId: team[name].memberId,
        now,
        ...options,
      }),
    };
  };
  const partner = {
    async initializePlatformCheckout(input) {
      return {
        providerReference: `platform:cs_${input.purchaseId}`,
        checkoutUrl: `https://checkout.example/cs_${input.purchaseId}`,
        expiresAt: plus(NOW, 30 * 60_000),
      };
    },
  };
  /** A paid month of Business Pro, really bought. */
  const month = async (now = NOW) => {
    const bought = await buyBusinessPro(db.db, {
      businessId: biz.businessId,
      userId: ADA_USER,
      expectedAmountMinor: PRICE,
      idempotencyKey: randomUUID(),
      provider: partner,
      providerName: 'bachs',
      successUrl: 'https://usetipme.xyz/back',
      cancelUrl: 'https://usetipme.xyz/back',
      now,
    });
    await confirmProCheckout(db.db, {
      purchaseId: bought.purchaseId,
      verified: {
        status: 'succeeded',
        amountMinor: PRICE,
        currency: 'NGN',
        feeMinor: 10000n,
        method: 'NGN_CARD',
      },
      now,
      sealing,
    });
    return (
      await q('SELECT * FROM pro_periods WHERE purchase_id = $1', [
        bought.purchaseId,
      ])
    )[0];
  };
  return {
    db,
    q,
    NOW,
    biz,
    vi,
    lekki,
    team,
    join,
    person,
    lapse,
    business,
    mails,
    shifts,
    read,
    ids,
    choose,
    sweep,
    tip,
    month,
  };
}
const sorted = (list) => [...list].sort();

// ---- Who, and when ----

test('nobody is paused on Business Pro, on a business always on Free, before the start or with the switch off', async (t) => {
  const s = await setup(t);
  // Always Free: over the limits, and none of its owners' business.
  assert.equal(await s.read(), null);
  await s.sweep();
  assert.equal((await s.business()).free_limit_starts_at, null);
  assert.deepEqual(await s.mails('business_free_limit_starting'), []);
  await refused(s.choose(s.vi, ['a']), 'FREE_LIMITS_NOT_NEEDED');
  await s.tip('e');
  // Ended, but starting only tomorrow.
  await s.lapse(1);
  await s.tip('e');
  assert.equal((await s.read()).applies, false);
  // Started: with the switch off everything goes on as today.
  await s.lapse(-1);
  await s.tip('e', s.NOW, {});
  await startShift(
    s.db.db,
    { userId: s.team.e.userId, as: 'self' },
    s.team.e.memberId,
    s.NOW,
  );
  const page = await publicLocation(s.db.db, s.biz.slug, 'lekki', {}, s.NOW);
  assert.equal(page.people.length, 1);
  assert.equal('notTakingTips' in page, false);
  const [work] = await myWork(s.db.db, s.team.e.userId, s.NOW);
  assert.equal('tipsPaused' in work, false);
});

test('without a choice the three who joined first at the oldest place with staff keep tips', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  const limits = await s.read();
  assert.equal(limits.applies, true);
  assert.equal(limits.chosen, false);
  assert.equal(limits.locationId, s.vi);
  assert.deepEqual(limits.memberIds, s.ids('a', 'b', 'c'));
  assert.deepEqual(limits.pausedMemberIds, sorted(s.ids('d', 'e', 'z')));
  assert.deepEqual(limits.pausedLocationIds, [s.lekki]);
  assert.deepEqual([limits.staffLimit, limits.locationLimit], [3, 1]);
  for (const name of ['a', 'b', 'c']) await s.tip(name);
  for (const name of ['d', 'e', 'z'])
    await refused(s.tip(name), 'TIPS_PAUSED_HERE');
  // A location manager sees only their own location's people.
  const theirs = await s.read(s.NOW, { locationId: s.lekki });
  assert.deepEqual(theirs.memberIds, []);
  assert.deepEqual(theirs.pausedMemberIds, s.ids('z'));
  assert.deepEqual(theirs.pausedLocationIds, [s.lekki]);
});

// ---- Checkout ----

test('a refused tip writes nothing; one already started replays; the person’s own page still takes tips', async (t) => {
  const s = await setup(t);
  await s.lapse(1);
  const key = randomUUID();
  const { quote, intent } = await s.tip('e', s.NOW, ON, { key });
  await s.lapse(-1);
  // The same request again: the tip that exists, never a refusal.
  const again = await s.tip('e', s.NOW, ON, { key, quote });
  assert.equal(again.intent.intentId, intent.intentId);
  assert.equal(again.intent.replayed, true);
  const before = await s.db.count('tips');
  await refused(s.tip('e'), 'TIPS_PAUSED_HERE');
  assert.equal(await s.db.count('tips'), before);
  assert.equal(await s.db.count('payment_intents'), before);
  // Their own page names no business.
  const own = await createQuote(s.db.db, {
    handle: s.team.e.handle,
    tipMinor: 200000n,
    currency: 'NGN',
    now: s.NOW,
  });
  const made = await createPaymentIntent(s.db.db, {
    quoteId: own.quoteId,
    idempotencyKey: randomUUID(),
    now: s.NOW,
    ...ON,
  });
  assert.equal(made.replayed, false);
});

// ---- The choice ----

test('the owner’s choice is used, freely changed until the start, then once every 30 days', async (t) => {
  const s = await setup(t);
  await s.lapse(2);
  await s.choose(s.vi, ['c', 'd', 'e']);
  await s.choose(s.lekki, ['z']);
  await s.choose(s.vi, ['c', 'd', 'e']);
  const started = plus(s.NOW, 3 * DAY);
  let limits = await s.read(started);
  assert.equal(limits.chosen, true);
  assert.equal(limits.canChange, true);
  assert.deepEqual(limits.memberIds, s.ids('c', 'd', 'e'));
  // Saving the same again uses nothing.
  assert.equal((await s.choose(s.vi, ['e', 'd', 'c'], started)).changed, false);
  await s.choose(s.vi, ['a', 'd', 'e'], started);
  limits = await s.read(started);
  assert.equal(limits.canChange, false);
  assert.equal(limits.canChangeFrom, plus(started, 30 * DAY).toISOString());
  await assert.rejects(
    s.choose(s.vi, ['b', 'd', 'e'], plus(started, 29 * DAY)),
    (error) =>
      error.code === 'FREE_CHOICE_WAIT' &&
      error.detail === plus(started, 30 * DAY).toISOString(),
  );
  await s.choose(s.vi, ['b', 'd', 'e'], plus(started, 30 * DAY));
  const audits = await s.q(
    `SELECT staff_user_id, subject_id FROM audit_events WHERE action = 'business.free_choice_saved'`,
  );
  assert.equal(audits.length, 5);
  assert.equal(audits[0].staff_user_id, ADA_USER);
  assert.equal(audits[0].subject_id, s.biz.businessId);
});

test('a seat someone left, or a closed place, is filled at once without using the change', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  await s.choose(s.vi, ['a', 'b', 'c']); // as it already was: nothing used
  await s.choose(s.vi, ['b', 'c', 'd']); // the change
  await leaveBusiness(s.db.db, s.team.b.userId, s.team.b.memberId, s.NOW);
  let limits = await s.read();
  assert.equal(limits.emptySeats, 1);
  assert.equal(limits.canChange, false);
  // Not filled by itself, and nobody else moves with it.
  assert.deepEqual(limits.memberIds, s.ids('c', 'd'));
  await refused(s.choose(s.vi, ['c', 'a', 'e']), 'FREE_CHOICE_WAIT');
  await s.choose(s.vi, ['c', 'd', 'e']);
  await removeMember(
    s.db.db,
    ADA_USER,
    s.biz.businessId,
    s.team.e.memberId,
    s.NOW,
  );
  await s.choose(s.vi, ['c', 'd', 'a']);
  // A third place, so closing the chosen one still leaves the business over.
  await s.q(
    `INSERT INTO business_locations (id, business_id, slug, name, address) VALUES ($1, $2, 'ikoyi', 'Ikoyi', '5 Bourdillon')`,
    [randomUUID(), s.biz.businessId],
  );
  await closeLocation(s.db.db, ADA_USER, s.biz.businessId, s.vi, s.NOW);
  limits = await s.read();
  assert.equal(limits.chosen, false);
  assert.equal(limits.canChange, true);
  // Somebody still takes tips before the owner chooses again.
  assert.deepEqual(limits.memberIds, s.ids('z'));
  await s.choose(s.lekki, ['z']);
});

test('everyone chosen has left and the place has no staff: the owner chooses again at once', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  await s.choose(s.lekki, ['z']); // the change
  const { z } = s.team;
  await leaveBusiness(s.db.db, z.userId, z.memberId, s.NOW);
  const limits = await s.read();
  assert.equal(limits.overLimit, true);
  assert.equal(limits.canChange, true);
  assert.equal(limits.canChangeFrom, null);
  await s.choose(s.vi, ['c', 'd', 'e']);
  // It filled the seats, so the change already used still counts.
  assert.equal((await s.read()).canChange, false);
  await refused(s.choose(s.vi, ['a', 'b', 'c']), 'FREE_CHOICE_WAIT');
});

test('only an owner may choose, and only an open place, staff there, and no more than the limit', async (t) => {
  const s = await setup(t);
  await s.lapse(3);
  await seedManager(s.db, {
    businessId: s.biz.businessId,
    userId: TOBI_USER,
    locationId: s.vi,
  });
  await refused(s.choose(s.vi, ['a'], s.NOW, TOBI_USER), 'OWNER_REQUIRED');
  await refused(s.choose(s.vi, ['a'], s.NOW, s.team.a.userId), 'NOT_A_MANAGER');
  await refused(s.choose(s.vi, ['a', 'b', 'c', 'd']), 'BUSINESS_STAFF_LIMIT');
  await refused(s.choose(s.vi, ['a', 'z']), 'FREE_CHOICE_INVALID');
  await refused(s.choose(s.vi, []), 'FREE_CHOICE_INVALID');
  await refused(s.choose(randomUUID(), ['a']), 'FREE_CHOICE_INVALID');
  const other = await seedBusiness(s.db, { owner: TOBI_USER });
  await refused(s.choose(other.locations[0].id, []), 'FREE_CHOICE_INVALID');
  // An owner on the team takes no seat, so can't be put in one.
  const boss = await s.join('boss', s.vi, 1, {
    userId: ADA_USER,
    profileId: DEMO_PROFILES[0].id,
    handle: 'ada',
  });
  await refused(s.choose(s.vi, ['a', 'boss']), 'FREE_CHOICE_INVALID');
  await s.lapse(-1);
  await s.choose(s.vi, ['c', 'd', 'e']);
  await s.tip('boss');
  assert.ok(!(await s.read()).pausedMemberIds.includes(boss.memberId));
  await leaveBusiness(s.db.db, s.team.c.userId, s.team.c.memberId, s.NOW);
  await refused(s.choose(s.vi, ['c', 'd', 'e']), 'FREE_CHOICE_INVALID');
});

test('two owners choosing at once after the start: one change lands, the other waits', async (t) => {
  const s = await setup(t);
  await seedManager(s.db, { businessId: s.biz.businessId, userId: TOBI_USER });
  await s.lapse(-1);
  const answers = await Promise.allSettled([
    s.choose(s.vi, ['a', 'b', 'd']),
    s.choose(s.vi, ['a', 'b', 'e'], s.NOW, TOBI_USER),
  ]);
  assert.equal(answers.filter((a) => a.status === 'fulfilled').length, 1);
  assert.equal(
    answers.find((a) => a.status === 'rejected').reason.code,
    'FREE_CHOICE_WAIT',
  );
});

test('choosing, leaving, removing, closing, sweeping and renewing at once never deadlock', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  await seedAgreement(s.db, { memberId: s.team.b.memberId });
  const at = { userId: s.team.a.userId, as: 'self' };
  const answers = await Promise.allSettled([
    s.choose(s.vi, ['a', 'b', 'd']),
    leaveBusiness(s.db.db, s.team.d.userId, s.team.d.memberId, s.NOW),
    removeMember(s.db.db, ADA_USER, s.biz.businessId, s.team.b.memberId, s.NOW),
    startShift(s.db.db, at, s.team.a.memberId, s.NOW, ON),
    closeLocation(s.db.db, ADA_USER, s.biz.businessId, s.lekki, s.NOW),
    s.sweep(),
    s.month(),
    s.tip('b', s.NOW, { sharesOn: true }),
    reportBusiness(s.db.db, s.team.d.userId, s.team.d.memberId, {
      reason: 'pressure',
    }),
  ]);
  // Too late to choose, tip there with the share, or report: they had just left. 23514 is the
  // database refusing a share whose agreement ended while the tip was being made.
  const late = ['FREE_CHOICE_INVALID', 'QUOTE_EXPIRED', 'NO_MEMBERSHIP'];
  for (const { reason } of answers.filter((a) => a.status === 'rejected'))
    assert.ok(
      late.includes(reason.code) || reason.sqlState === '23514',
      reason,
    );
  // Renewed: whoever is still there takes tips.
  assert.equal((await s.business()).plan, 'pro');
  assert.equal((await s.read()).applies, false);
  await s.tip('e');
});

/**
 * Another transaction holding the business's row at `strength`: `waiting(n)` resolves once n backends
 * wait on a lock (it fails after 5 s); `release` ends it.
 */
async function holding(s, strength) {
  const client = await s.db.pool.connect();
  await client.query('BEGIN');
  await client.query(`SELECT 1 FROM businesses WHERE id = $1 ${strength}`, [
    s.biz.businessId,
  ]);
  return {
    async waiting(count) {
      for (let tries = 0; tries < 250; tries++) {
        const [{ n }] = await s.q(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail(`expected ${count} lock waiter(s), never saw them`);
    },
    async release() {
      await client.query('ROLLBACK');
      client.release();
    },
  };
}

// Each refers to the membership and to its business. Asked for in that order, the other way round from
// someone leaving or being removed, they meet when queued behind another change to the business.
const MEMBER_FIRST = [
  [
    'a shared tip',
    (s) => s.tip('b', s.NOW, { sharesOn: true }),
    'QUOTE_EXPIRED',
  ],
  [
    'a report about the business',
    (s) =>
      reportBusiness(s.db.db, s.team.b.userId, s.team.b.memberId, {
        reason: 'pressure',
      }),
    'NO_MEMBERSHIP',
  ],
];
/** Done, or told plainly that the person has just left: never a deadlock or a database refusal. */
const doneOrLate = (acted, late) => {
  if (acted.status === 'rejected')
    assert.equal(acted.reason.code, late, acted.reason);
};
for (const [what, act, late] of MEMBER_FIRST)
  test(`${what} and the removal of that person at once never deadlock`, async (t) => {
    const s = await setup(t);
    await seedAgreement(s.db, { memberId: s.team.b.memberId });
    const other = await holding(s, 'FOR UPDATE');
    const removing = removeMember(
      s.db.db,
      ADA_USER,
      s.biz.businessId,
      s.team.b.memberId,
      s.NOW,
    );
    removing.catch(() => {});
    await other.waiting(1);
    const acting = act(s);
    acting.catch(() => {});
    await other.waiting(2);
    await other.release();
    const [removed, acted] = await Promise.allSettled([removing, acting]);
    assert.equal(removed.status, 'fulfilled', removed.reason);
    doneOrLate(acted, late);
    const [gone] = await s.q(
      `SELECT left_at FROM business_members WHERE id = $1`,
      [s.team.b.memberId],
    );
    assert.ok(gone.left_at);
  });

// The same two with a third change, one that locks the business outright (closing a place), waiting
// between them: whoever asks for the business after it queues behind it, however weak the lock.
for (const [what, act, late] of MEMBER_FIRST)
  test(`${what}, a removal and a closing place at once never deadlock`, async (t) => {
    const s = await setup(t);
    await seedAgreement(s.db, { memberId: s.team.b.memberId });
    const other = await holding(s, 'FOR UPDATE');
    const { businessId } = s.biz;
    const queued = [];
    for (const run of [
      () =>
        removeMember(s.db.db, ADA_USER, businessId, s.team.b.memberId, s.NOW),
      () => closeLocation(s.db.db, ADA_USER, businessId, s.lekki, s.NOW),
      () => act(s),
    ]) {
      const one = run();
      one.catch(() => {});
      queued.push(one);
      await other.waiting(queued.length);
    }
    await other.release();
    const [removed, closed, acted] = await Promise.allSettled(queued);
    assert.equal(removed.status, 'fulfilled', removed.reason);
    assert.equal(closed.status, 'fulfilled', closed.reason);
    doneOrLate(acted, late);
  });

test('a choice, a start of shift, a leaver and the sweep each wait for any other change to the business', async (t) => {
  // FOR UPDATE is every other lockBusiness (a payment, a closing place); the weaker one is their own.
  for (const strength of ['FOR UPDATE', 'FOR NO KEY UPDATE']) {
    const s = await setup(t);
    await s.lapse(-1);
    const other = await holding(s, strength);
    const waiting = [
      () => s.choose(s.vi, ['a', 'b', 'd']),
      () =>
        startShift(
          s.db.db,
          { userId: s.team.a.userId, as: 'self' },
          s.team.a.memberId,
          s.NOW,
          ON,
        ),
      () => leaveBusiness(s.db.db, s.team.e.userId, s.team.e.memberId, s.NOW),
      () => s.sweep(),
    ].map((run) => run());
    for (const one of waiting) one.catch(() => {});
    await other.waiting(waiting.length);
    await other.release();
    await Promise.all(waiting);
  }
});

test('a payment waits for a choice being saved', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  const other = await holding(s, 'FOR NO KEY UPDATE');
  const paying = s.month();
  paying.catch(() => {});
  await other.waiting(1);
  await other.release();
  await paying;
  assert.equal((await s.business()).plan, 'pro');
});

// ---- Notice, start, end ----

test('already ended when switched on: owners are told once, 7 days before, then it starts', async (t) => {
  const s = await setup(t);
  await s.lapse();
  assert.deepEqual((await s.sweep()).changed, [
    { businessId: s.biz.businessId, slug: s.biz.slug },
  ]);
  await s.sweep(plus(s.NOW, HOUR));
  assert.deepEqual(await s.mails('business_free_limit_starting'), [ADA_USER]);
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    plus(s.NOW, 7 * DAY).getTime(),
  );
  const [bell] = await s.q(
    `SELECT kind, body FROM notifications WHERE business_id = $1`,
    [s.biz.businessId],
  );
  assert.equal(bell.kind, 'business_pro_ended');
  assert.match(bell.body, /not everyone can take tips there\. Choose who can/);
  assert.deepEqual(await s.mails('business_tips_paused'), []);
  await s.tip('e', plus(s.NOW, 7 * DAY - HOUR));
  await refused(s.tip('e', plus(s.NOW, 7 * DAY)), 'TIPS_PAUSED_HERE');
});

test('when it starts: open shifts of paused people end, and each hears once; renewed, each hears once and all take tips', async (t) => {
  const s = await setup(t);
  await s.lapse(1);
  const on = (name, now = s.NOW, opts = ON) =>
    startShift(
      s.db.db,
      { userId: s.team[name].userId, as: 'self' },
      s.team[name].memberId,
      now,
      opts,
    );
  await on('a');
  await on('e');
  const started = plus(s.NOW, DAY + HOUR);
  await s.sweep(started);
  await s.sweep(plus(started, HOUR));
  const [first, second] = await s.shifts();
  assert.equal(first.ended_at, null);
  assert.equal(second.member_id, s.team.e.memberId);
  assert.equal(second.ended_at.getTime(), started.getTime());
  assert.deepEqual(
    sorted(await s.mails('business_tips_paused')),
    sorted(['d', 'e', 'z'].map((name) => s.team[name].userId)),
  );
  await refused(on('e', started), 'TIPS_PAUSED_HERE');
  const [work] = await myWork(s.db.db, s.team.e.userId, started, ON);
  assert.equal(work.tipsPaused, true);
  assert.equal(work.onShift, false);
  assert.equal(
    'tipsPaused' in (await myWork(s.db.db, s.team.a.userId, started, ON))[0],
    false,
  );

  await s.choose(s.vi, ['a', 'b', 'e'], started);
  await s.month(plus(started, 2 * HOUR));
  // At once, before any sweep.
  await s.tip('d', plus(started, 2 * HOUR));
  await on('e', plus(started, 2 * HOUR));
  await s.sweep(plus(started, 3 * HOUR));
  await s.sweep(plus(started, 4 * HOUR));
  assert.deepEqual(
    sorted(await s.mails('business_tips_resumed')),
    sorted(['d', 'e', 'z'].map((name) => s.team[name].userId)),
  );
  // The choice waits for next time.
  assert.deepEqual((await s.read()).memberIds, s.ids('a', 'b', 'e'));
  assert.equal((await s.business()).free_limit_starts_at, null);
});

test('staff who will be paused hear 3 days before, once, with the date; when it starts they hear it has', async (t) => {
  const s = await setup(t);
  await s.lapse(4);
  await s.sweep();
  assert.deepEqual(await s.mails('business_tips_pausing'), []);
  const warned = plus(s.NOW, DAY);
  await s.sweep(warned);
  await s.sweep(plus(warned, HOUR));
  const paused = sorted(['d', 'e', 'z'].map((name) => s.team[name].userId));
  assert.deepEqual(sorted(await s.mails('business_tips_pausing')), paused);
  // Still taking tips until then.
  await s.tip('e', plus(warned, HOUR));
  assert.deepEqual(await s.mails('business_tips_paused'), []);
  const started = plus(s.NOW, 4 * DAY);
  await s.sweep(started);
  await s.sweep(plus(started, HOUR));
  assert.deepEqual(sorted(await s.mails('business_tips_paused')), paused);
  assert.equal((await s.mails('business_tips_pausing')).length, 3);
  assert.deepEqual(await s.mails('business_tips_not_pausing'), []);
});

test('the owner picks others after the warning: an hour later both sides hear, once', async (t) => {
  const s = await setup(t);
  await s.lapse(3);
  await s.sweep();
  const at = plus(s.NOW, HOUR);
  await s.choose(s.vi, ['a', 'b', 'd'], at);
  await s.sweep(plus(at, HOUR / 2));
  assert.deepEqual(await s.mails('business_tips_not_pausing'), []);
  assert.equal((await s.mails('business_tips_pausing')).length, 3);
  await s.sweep(plus(at, HOUR));
  await s.sweep(plus(at, 2 * HOUR));
  assert.deepEqual(await s.mails('business_tips_not_pausing'), [
    s.team.d.userId,
  ]);
  const pausing = await s.mails('business_tips_pausing');
  assert.equal(pausing.length, 4);
  assert.equal(pausing.filter((id) => id === s.team.c.userId).length, 1);
});

test('a choice made in the last hour still ends with everyone told the truth', async (t) => {
  const s = await setup(t);
  await s.lapse(3);
  await s.sweep();
  const started = plus(s.NOW, 3 * DAY);
  await s.choose(s.vi, ['a', 'b', 'd'], plus(started, -HOUR / 2));
  await s.sweep(plus(started, -HOUR / 4));
  await s.sweep(started);
  assert.deepEqual(
    sorted(await s.mails('business_tips_paused')),
    sorted(['c', 'e', 'z'].map((name) => s.team[name].userId)),
  );
  assert.deepEqual(await s.mails('business_tips_not_pausing'), [
    s.team.d.userId,
  ]);
});

test('an owner on the team gets the owners’ notice, not the staff warning', async (t) => {
  const s = await setup(t);
  await s.join('owner', s.lekki, 40, {
    userId: ADA_USER,
    profileId: DEMO_PROFILES[0].id,
    handle: DEMO_PROFILES[0].handle,
  });
  await s.lapse(2);
  await s.sweep();
  const told = await s.mails('business_tips_pausing');
  assert.equal(told.length, 3);
  assert.equal(told.includes(ADA_USER), false);
});

test('not renewed: staff are warned as the days to pay begin, and renewing in them says tips carry on', async (t) => {
  const s = await setup(t);
  const period = await s.month();
  await sendBusinessProReminders(s.db.db, {
    now: plus(period.ends_at, -6 * DAY),
    sealing,
    autoRenewOn: true,
    ...ON,
  });
  await s.sweep(plus(period.ends_at, -HOUR));
  assert.deepEqual(await s.mails('business_tips_pausing'), []);
  const grace = plus(period.ends_at, HOUR);
  await s.sweep(grace);
  assert.equal((await s.mails('business_tips_pausing')).length, 3);
  // The days to pay are over but Pro has not been moved on yet: nobody is told it is off.
  await s.sweep(plus(period.grace_ends_at, 1000));
  assert.deepEqual(await s.mails('business_tips_not_pausing'), []);
  await s.month(plus(grace, HOUR));
  await s.sweep(plus(grace, 2 * HOUR));
  await s.sweep(plus(grace, 3 * HOUR));
  assert.equal((await s.mails('business_tips_not_pausing')).length, 3);
  assert.deepEqual(await s.mails('business_tips_paused'), []);
});

test('switched off after the warning: staff hear their tips carry on, once', async (t) => {
  const s = await setup(t);
  await s.lapse(2);
  await s.sweep();
  await s.sweep(plus(s.NOW, HOUR), false);
  await s.sweep(plus(s.NOW, 2 * HOUR), false);
  assert.equal((await s.mails('business_tips_not_pausing')).length, 3);
  assert.deepEqual(await s.mails('business_tips_resumed'), []);
});

test('moving people ends the shift of whoever is paused by it', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  await startShift(
    s.db.db,
    { userId: s.team.a.userId, as: 'self' },
    s.team.a.memberId,
    s.NOW,
    ON,
  );
  await s.choose(s.vi, ['c', 'd', 'e'], plus(s.NOW, HOUR));
  assert.equal(
    (await s.shifts())[0].ended_at.getTime(),
    plus(s.NOW, HOUR).getTime(),
  );
});

test('the reminder gives the date, and it starts when the grace days end', async (t) => {
  const s = await setup(t);
  const period = await s.month();
  const at = plus(period.ends_at, -6 * DAY);
  const remind = (now) =>
    sendBusinessProReminders(s.db.db, {
      now,
      sealing,
      autoRenewOn: true,
      ...ON,
    });
  assert.deepEqual(await remind(at), { queued: 1 });
  assert.deepEqual(await remind(plus(at, HOUR)), { queued: 0 });
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    period.grace_ends_at.getTime(),
  );
  // Still on Pro, grace included.
  await s.tip('e', plus(period.grace_ends_at, -HOUR));
  const end = plus(period.grace_ends_at, 1000);
  await expireDuePeriods(s.db.db, { now: end, sealing, ...ON });
  await refused(s.tip('e', end), 'TIPS_PAUSED_HERE');
  await s.tip('a', end);
  assert.deepEqual(await s.mails('business_pro_ended'), [ADA_USER]);
  await s.sweep(end);
  assert.deepEqual(await s.mails('business_free_limit_starting'), []);
});

test('a reminder sent in the old words promises nothing: the limit waits 7 days after Business Pro ends', async (t) => {
  const s = await setup(t);
  const period = await s.month();
  const at = plus(period.ends_at, -6 * DAY);
  const remind = (more) =>
    sendBusinessProReminders(s.db.db, {
      now: at,
      sealing,
      autoRenewOn: true,
      ...more,
    });
  assert.deepEqual(await remind({}), { queued: 1 });
  assert.deepEqual(await remind(ON), { queued: 0 });
  assert.equal((await s.business()).free_limit_starts_at, null);
  const end = plus(period.grace_ends_at, 1000);
  await expireDuePeriods(s.db.db, { now: end, sealing, ...ON });
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    plus(end, 7 * DAY).getTime(),
  );
  const [bell] = await s.q(
    `SELECT body FROM notifications WHERE kind = 'business_pro_ended'`,
  );
  assert.match(bell.body, /not everyone can take tips there/);
  await s.tip('e', plus(end, 6 * DAY));
});

test('paying for another month forgets the date told; a refund that ends Pro gives new notice', async (t) => {
  const s = await setup(t);
  const period = await s.month();
  await sendBusinessProReminders(s.db.db, {
    now: plus(period.ends_at, -6 * DAY),
    sealing,
    autoRenewOn: true,
    ...ON,
  });
  assert.ok((await s.business()).free_limit_starts_at);
  const next = await s.month(plus(period.ends_at, -5 * DAY));
  assert.equal((await s.business()).free_limit_starts_at, null);
  // Both months refunded: Pro ends with no mail of its own.
  const at = plus(period.ends_at, -4 * DAY);
  for (const { purchase_id } of [next, period])
    await s.db.db.transaction((tx) =>
      endPaidMonth(
        tx,
        { id: purchase_id, profileId: null, businessId: s.biz.businessId },
        at,
      ),
    );
  assert.equal((await s.business()).plan, 'free');
  await s.tip('e', at);
  await s.sweep(at);
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    plus(at, 7 * DAY).getTime(),
  );
});

test('Business Pro ends inside the limits: a date told before is forgotten', async (t) => {
  const s = await setup(t);
  const period = await s.month();
  await sendBusinessProReminders(s.db.db, {
    now: plus(period.ends_at, -6 * DAY),
    sealing,
    autoRenewOn: true,
    ...ON,
  });
  assert.ok((await s.business()).free_limit_starts_at);
  await s.q(`UPDATE business_locations SET closed_at = now() WHERE id = $1`, [
    s.lekki,
  ]);
  for (const { userId, memberId } of [s.team.d, s.team.e])
    await leaveBusiness(s.db.db, userId, memberId, s.NOW);
  const ended = plus(period.grace_ends_at, HOUR);
  await expireDuePeriods(s.db.db, { now: ended, sealing, ...ON });
  assert.equal((await s.business()).plan, 'free');
  assert.equal((await s.business()).free_limit_starts_at, null);
  // Over them again later: 7 days' notice, never the old date.
  await s.q(`UPDATE business_locations SET closed_at = NULL WHERE id = $1`, [
    s.lekki,
  ]);
  await s.tip('z', ended);
  await s.sweep(ended);
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    plus(ended, 7 * DAY).getTime(),
  );
});

test('inside the limits nobody is told, dated or paused', async (t) => {
  const s = await setup(t);
  await s.lapse();
  await s.q(`UPDATE business_locations SET closed_at = now() WHERE id = $1`, [
    s.lekki,
  ]);
  for (const name of ['d', 'e'])
    await leaveBusiness(
      s.db.db,
      s.team[name].userId,
      s.team[name].memberId,
      s.NOW,
    );
  assert.deepEqual((await s.sweep()).changed, []);
  assert.equal((await s.business()).free_limit_starts_at, null);
  await s.lapse(-1);
  assert.deepEqual((await s.read()).pausedMemberIds, []);
  await s.tip('c');
});

test('switched off, the dates are forgotten and those told of a pause hear it ended; on again gives notice again', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  await s.sweep();
  assert.equal((await s.mails('business_tips_paused')).length, 3);
  await s.sweep(plus(s.NOW, HOUR), false);
  await s.sweep(plus(s.NOW, 2 * HOUR), false);
  assert.equal((await s.mails('business_tips_resumed')).length, 3);
  assert.equal((await s.business()).free_limit_starts_at, null);
  const again = plus(s.NOW, DAY);
  await s.sweep(again);
  assert.equal(
    (await s.business()).free_limit_starts_at.getTime(),
    plus(again, 7 * DAY).getTime(),
  );
  await s.tip('e', again);
});

// ---- Public pages ----

test('paused people and places are left out of the lists, and their own codes say only that', async (t) => {
  const s = await setup(t);
  await s.lapse(-1);
  const { db } = s.db;
  const { slug } = s.biz;
  assert.deepEqual(
    (await publicBusiness(db, slug, ON, s.NOW)).locations.map((l) => l.slug),
    ['vi'],
  );
  const vi = await publicLocation(db, slug, 'vi', ON, s.NOW);
  assert.deepEqual(
    sorted(vi.people.map((p) => p.memberId)),
    sorted(s.ids('a', 'b', 'c')),
  );
  assert.equal('notTakingTips' in vi, false);
  assert.deepEqual(
    sorted(
      (await searchBusinessPeople(db, slug, 'Staff', ON, s.NOW)).map(
        (p) => p.memberId,
      ),
    ),
    sorted(s.ids('a', 'b', 'c')),
  );
  const lekki = await publicLocation(db, slug, 'lekki', ON, s.NOW);
  assert.deepEqual(lekki.people, []);
  assert.equal(lekki.notTakingTips, 'paused_here');
  for (const [place, name] of [
    ['vi', 'e'],
    ['lekki', 'z'],
  ]) {
    const page = await publicStaffTipPage(
      db,
      slug,
      place,
      s.team[name].handle,
      ON,
      s.NOW,
    );
    assert.equal(page.notTakingTips, 'paused_here');
    assert.equal(page.profile.acceptingTips, false);
    assert.doesNotMatch(JSON.stringify(page), /lapsed|business_pro|limit/i);
  }
  const open = await publicStaffTipPage(
    db,
    slug,
    'vi',
    s.team.a.handle,
    ON,
    s.NOW,
  );
  assert.equal('notTakingTips' in open, false);
  assert.equal(open.profile.acceptingTips, true);
});
