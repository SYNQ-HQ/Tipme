import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import {
  advanceReferralStages,
  attachReferral,
  clearFlag,
  endBrm,
  excludeReferral,
  mailSealing,
  makeBrm,
  reassignReferral,
  welcomeWaitingBrms,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { NOW, daysAfter, referralWorld } from './referral-fixtures.mjs';

// Referral notifications, Task 4 (spec 2026-12-10 §5): telling a person they were made a BRM, or
// that the role ended. Told once; a BRM ended before being told hears nothing, ever.

const sealing = mailSealing(Buffer.alloc(32, 7));
const REASON = 'Checked with the person on a call today';
const TODAY = NOW.toISOString().slice(0, 10);
const FUTURE = '2026-12-20';
const PAST = '2026-12-01';

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const staff = await w.user();
  const email = (n = 'Funke Adeyemi') => ({ displayName: n, startsOn: TODAY });
  const person = async (name) => {
    const emailAddress = `p${Math.random().toString(36).slice(2)}@example.com`;
    const id = await w.user({ email: emailAddress });
    return { id, email: emailAddress, ...email(name) };
  };
  const make = (p, extra = {}) =>
    makeBrm(database.db, {
      actorId: staff,
      email: p.email,
      displayName: p.displayName,
      startsOn: p.startsOn,
      now: NOW,
      ...extra,
    });
  const notices = (userId, kind) =>
    w.rows(
      `SELECT title, body FROM notifications WHERE user_id = $1 AND kind = $2 ORDER BY created_at`,
      [userId, kind],
    );
  const mails = (type) =>
    w.rows(
      `SELECT type, dedupe_key, user_id FROM mail_messages WHERE type = $1 ORDER BY created_at`,
      [type],
    );
  const welcomed = async (userId) =>
    (
      await w.rows(
        `SELECT welcomed_at FROM referral_brms WHERE user_id = $1 ORDER BY created_at DESC`,
        [userId],
      )
    ).map((r) => r.welcomed_at);
  return {
    database,
    db: database.db,
    w,
    staff,
    person,
    make,
    notices,
    mails,
    welcomed,
  };
}

test('makeBrm with notify tells the BRM at once: one notice, one email, welcomed_at set', async (t) => {
  const { db, person, make, notices, mails, welcomed } = await setup(t);
  const p = await person('Funke Adeyemi');
  const made = await make(p, { notify: { sealing } });
  assert.ok(made.brmId);
  const told = await notices(made.userId, 'referral_brm_made');
  assert.equal(told.length, 1);
  assert.equal(told[0].title, REFERRAL_NOTICE_COPY.brmMadeTitle);
  const sent = await mails('referral_brm_made');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dedupe_key, `referral_brm_made.${made.brmId}`);
  assert.ok((await welcomed(made.userId))[0]);
  // The link is in the mail data, sealed; the code exists.
  assert.ok(made.code);
  void db;
});

test('makeBrm without notify tells nobody and leaves welcomed_at empty', async (t) => {
  const { person, make, notices, mails, welcomed } = await setup(t);
  const made = await make(await person('Ada'));
  assert.equal((await notices(made.userId, 'referral_brm_made')).length, 0);
  assert.equal((await mails('referral_brm_made')).length, 0);
  assert.equal((await welcomed(made.userId))[0], null);
});

test('welcomeWaitingBrms tells each open, untold BRM once; a second run tells nobody', async (t) => {
  const { db, w, staff, person, make, mails } = await setup(t);
  const a = await make(await person('Ada One'));
  const b = await make(await person('Bola Two'));
  const told = await make(await person('Chi Three'), { notify: { sealing } });
  const gone = await make(await person('Dayo Four'));
  await endBrm(db, {
    actorId: staff,
    userId: gone.userId,
    endsOn: TODAY,
    reason: REASON,
    sealing,
    now: NOW,
  });
  assert.equal((await mails('referral_brm_made')).length, 1);
  assert.deepEqual(await welcomeWaitingBrms(db, sealing, { now: NOW }), {
    welcomed: 2,
  });
  assert.deepEqual(await welcomeWaitingBrms(db, sealing, { now: NOW }), {
    welcomed: 0,
  });
  assert.equal((await mails('referral_brm_made')).length, 3);
  const rows = await w.rows(
    `SELECT user_id FROM notifications WHERE kind = 'referral_brm_made'`,
  );
  assert.deepEqual(
    rows.map((r) => r.user_id).sort(),
    [a.userId, b.userId, told.userId].sort(),
  );
});

test('a BRM ended before being told hears nothing, ever', async (t) => {
  const { db, staff, person, make, notices, mails } = await setup(t);
  const made = await make(await person('Eze'));
  await endBrm(db, {
    actorId: staff,
    userId: made.userId,
    endsOn: TODAY,
    reason: REASON,
    sealing,
    now: NOW,
  });
  assert.deepEqual(await welcomeWaitingBrms(db, sealing, { now: NOW }), {
    welcomed: 0,
  });
  for (const kind of ['referral_brm_made', 'referral_brm_ended'])
    assert.equal((await notices(made.userId, kind)).length, 0, kind);
  assert.equal((await mails('referral_brm_made')).length, 0);
  assert.equal((await mails('referral_brm_ended')).length, 0);
});

test('endBrm tells a welcomed BRM once, in the app and by email', async (t) => {
  const { db, staff, person, make, notices, mails } = await setup(t);
  const now = await make(await person('Funmi'), { notify: { sealing } });
  await endBrm(db, {
    actorId: staff,
    userId: now.userId,
    endsOn: TODAY,
    reason: REASON,
    sealing,
    now: NOW,
  });
  const ended = await notices(now.userId, 'referral_brm_ended');
  assert.equal(ended.length, 1);
  assert.equal(ended[0].title, 'Your BRM role has ended');
  assert.equal(ended[0].body, REFERRAL_NOTICE_COPY.brmEndedBody);
  const sent = await mails('referral_brm_ended');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dedupe_key, `referral_brm_ended.${now.brmId}`);

  const later = await make(await person('Gbenga'), { notify: { sealing } });
  await endBrm(db, {
    actorId: staff,
    userId: later.userId,
    endsOn: FUTURE,
    reason: REASON,
    sealing,
    now: NOW,
  });
  const [future] = await notices(later.userId, 'referral_brm_ended');
  assert.match(future.title, /ends on/);
  assert.match(future.title, /20 December 2026/);
});

test('an ended notice that cannot be written never undoes the end, and warns once as its own event with no personal data', async (t) => {
  const { db, w, staff, person, make, notices } = await setup(t);
  const grace = await person('Grace Nwosu');
  const brm = await make(grace, { notify: { sealing } });
  await w.query(
    `ALTER TABLE notifications ADD CONSTRAINT t_block CHECK (kind <> 'referral_brm_ended') NOT VALID`,
  );
  const warned = [];
  const warn = console.warn;
  console.warn = (line) => warned.push(String(line));
  try {
    await endBrm(db, {
      actorId: staff,
      userId: brm.userId,
      endsOn: TODAY,
      reason: REASON,
      sealing,
      now: NOW,
    });
  } finally {
    console.warn = warn;
    await w.query(`ALTER TABLE notifications DROP CONSTRAINT t_block`);
  }
  const [row] = await w.rows(
    `SELECT ends_on FROM referral_brms WHERE id = $1`,
    [brm.brmId],
  );
  assert.ok(row.ends_on, 'the end still holds');
  assert.equal((await notices(brm.userId, 'referral_brm_ended')).length, 0);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /referral\.ended_notice_failed/);
  for (const personal of [brm.userId, brm.brmId, grace.email, 'Grace'])
    assert.ok(
      !warned[0].includes(personal),
      'the warn line has no personal data',
    );
});

test('a start date after today is worded in the welcome; today’s is not', async (t) => {
  const { person, make, notices } = await setup(t);
  const soon = await person('Hauwa');
  soon.startsOn = FUTURE;
  const a = await make(soon, { notify: { sealing } });
  const [later] = await notices(a.userId, 'referral_brm_made');
  assert.equal(
    later.body,
    REFERRAL_NOTICE_COPY.brmMadeBody('20 December 2026'),
  );
  const b = await make(await person('Ife'), { notify: { sealing } });
  const [today] = await notices(b.userId, 'referral_brm_made');
  assert.equal(today.body, REFERRAL_NOTICE_COPY.brmMadeBody(null));
  const past = await person('Jide');
  past.startsOn = PAST;
  const c = await make(past, { notify: { sealing } });
  const [old] = await notices(c.userId, 'referral_brm_made');
  assert.equal(old.body, REFERRAL_NOTICE_COPY.brmMadeBody(null));
});

test('making a BRM again after an end is a new welcome', async (t) => {
  const { db, staff, person, make, notices, mails } = await setup(t);
  const p = await person('Kemi');
  const first = await make(p, { notify: { sealing } });
  await endBrm(db, {
    actorId: staff,
    userId: first.userId,
    endsOn: TODAY,
    reason: REASON,
    sealing,
    now: NOW,
  });
  const again = await make(p, { notify: { sealing } });
  assert.notEqual(again.brmId, first.brmId);
  assert.equal((await notices(first.userId, 'referral_brm_made')).length, 2);
  assert.equal((await mails('referral_brm_made')).length, 2);
});

test('a welcome committing while endBrm waits is still followed by the ended notice', async (t) => {
  const { database, db, staff, person, make, notices, mails } = await setup(t);
  const made = await make(await person('Lola'));
  // A welcome claim in flight: holds the row, not yet committed.
  const client = await database.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE referral_brms SET welcomed_at = $1 WHERE id = $2`,
      [NOW, made.brmId],
    );
    const ending = endBrm(db, {
      actorId: staff,
      userId: made.userId,
      endsOn: TODAY,
      reason: REASON,
      sealing,
      now: NOW,
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await client.query('COMMIT');
    await ending;
  } finally {
    client.release();
  }
  assert.equal((await notices(made.userId, 'referral_brm_ended')).length, 1);
  assert.equal((await mails('referral_brm_ended')).length, 1);
});

// Task 5 (spec 2026-12-10 §5): in-app notices for a sign-up through a link and for a referral's
// page going live or qualifying. Ordinary referrers never see a name; BRMs see a handle or business.

const OUT = {
  cookieCode: null,
  deviceHash: null,
  typedCode: null,
  browserHash: null,
};

async function stageSetup(t) {
  const s = await setup(t);
  const attach = (userId, cookieCode) =>
    s.db.transaction((tx) =>
      attachReferral(tx, {
        userId,
        referral: { ...OUT, cookieCode },
        now: NOW,
      }),
    );
  const advance = (extra = {}) =>
    advanceReferralStages(s.db, { now: NOW, ...extra });
  const count = async () =>
    Number(
      (await s.w.rows(`SELECT count(*)::int AS n FROM notifications`))[0].n,
    );
  const brm = async (name, startsOn = TODAY) => {
    const p = await s.person(name);
    return s.make({ ...p, startsOn });
  };
  /** A referred person whose page went live a day ago, referred by `referrer`. */
  const live = async (referrer, handle) => {
    const referred = await s.w.user();
    await s.w.profile(referred, { handle, publishedAt: daysAfter(NOW, -1) });
    const id = await s.w.referral(referrer, referred, {
      createdAt: daysAfter(NOW, -3),
    });
    return { referred, id };
  };
  return { ...s, attach, advance, count, brm, live };
}

test('a sign-up through a link gives the referrer one signed-up notice with no name, BRM or not', async (t) => {
  const { w, db, staff, make, person, attach, notices } = await stageSetup(t);
  void db;
  void staff;
  const ordinary = await w.user();
  await w.code(ordinary, 'ADA2345');
  const brm = await make(await person('Funke Adeyemi'));
  for (const [referrer, code] of [
    [ordinary, 'ADA2345'],
    [brm.userId, brm.code],
  ]) {
    const referred = await w.user();
    assert.equal(await attach(referred, code), 'attached');
    const [note] = await notices(referrer, 'referral_signed_up');
    assert.equal(note.title, REFERRAL_NOTICE_COPY.signedUpTitle);
    assert.equal(note.body, REFERRAL_NOTICE_COPY.signedUpBody);
    const [row] = await w.rows(
      `SELECT n.referral_attribution_id, a.user_id FROM notifications n
         JOIN referral_attributions a ON a.id = n.referral_attribution_id
        WHERE n.user_id = $1 AND n.kind = 'referral_signed_up'`,
      [referrer],
    );
    assert.equal(row.user_id, referred);
  }
});

test("a notice that can't be written leaves the referral attached", async (t) => {
  const { w, attach, notices } = await stageSetup(t);
  const referrer = await w.user();
  await w.code(referrer, 'BOLA234');
  const referred = await w.user();
  await w.query(
    `ALTER TABLE notifications ADD CONSTRAINT t_block CHECK (kind <> 'referral_signed_up') NOT VALID`,
  );
  const warned = [];
  const warn = console.warn;
  console.warn = (line) => warned.push(String(line));
  try {
    assert.equal(await attach(referred, 'BOLA234'), 'attached');
  } finally {
    console.warn = warn;
    await w.query(`ALTER TABLE notifications DROP CONSTRAINT t_block`);
  }
  assert.equal(warned.length, 1);
  assert.match(warned[0], /referral\.notice_failed/);
  assert.equal(
    (
      await w.rows(`SELECT 1 FROM referral_attributions WHERE user_id = $1`, [
        referred,
      ])
    ).length,
    1,
  );
  assert.equal((await notices(referrer, 'referral_signed_up')).length, 0);
});

test('a stage notice that cannot be written never undoes the stage move, and warns once with no personal data', async (t) => {
  const { w, advance, notices, live } = await stageSetup(t);
  const referrer = await w.user();
  const { referred, id } = await live(referrer, 'tobi_adeyemi');
  await w.query(
    `ALTER TABLE notifications ADD CONSTRAINT t_block CHECK (kind <> 'referral_page_live') NOT VALID`,
  );
  const warned = [];
  const warn = console.warn;
  console.warn = (line) => warned.push(String(line));
  let result;
  try {
    result = await advance({ notices: true });
  } finally {
    console.warn = warn;
    await w.query(`ALTER TABLE notifications DROP CONSTRAINT t_block`);
  }
  assert.equal(result.pageLive, 1);
  assert.equal(result.noticed, 0);
  const [row] = await w.rows(
    `SELECT page_live_at FROM referral_attributions WHERE id = $1`,
    [id],
  );
  assert.ok(row.page_live_at, 'the stage move still holds');
  assert.equal((await notices(referrer, 'referral_page_live')).length, 0);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /referral\.notice_failed/);
  for (const personal of [referrer, referred, id, 'tobi_adeyemi'])
    assert.ok(
      !warned[0].includes(personal),
      'the warn line has no personal data',
    );
});

test('a stage move with notices on tells the referrer once; run again, nothing new', async (t) => {
  const { w, advance, notices, live } = await stageSetup(t);
  const referrer = await w.user();
  await live(referrer, 'tobi_adeyemi');
  const first = await advance({ notices: true });
  assert.deepEqual(first, {
    pageLive: 1,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 1,
  });
  const told = await notices(referrer, 'referral_page_live');
  assert.equal(told.length, 1);
  assert.equal(told[0].title, 'Someone you referred is live on TipMe');
  assert.equal(told[0].body, REFERRAL_NOTICE_COPY.pageLiveBody);
  assert.deepEqual(await advance({ notices: true }), {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  });
  assert.equal((await notices(referrer, 'referral_page_live')).length, 1);
});

test("a BRM's notice names the handle or business; an ordinary referrer's says Someone you referred", async (t) => {
  const { w, advance, notices, live, brm } = await stageSetup(t);
  const ada = await brm('Funke Adeyemi');
  await live(ada.userId, 'ada_okafor');
  // A business owner: page live from its verification, qualified from two team tips.
  const grace = await w.user();
  await w.referral(ada.userId, grace, { createdAt: daysAfter(NOW, -3) });
  const { locationId } = await w.business(grace, {
    name: 'Grace Bakes',
    verifiedAt: daysAfter(NOW, -2),
  });
  await w.tip({ teamLocationId: locationId }, daysAfter(NOW, -2), {
    gross: 100000,
  });
  await w.tip({ teamLocationId: locationId }, daysAfter(NOW, -1), {
    gross: 100000,
  });
  // A BRM whose period starts tomorrow is not covering today: no name.
  const tomorrow = await brm('Chi Obi', '2026-12-09');
  await live(tomorrow.userId, 'dayo_eze');
  const plain = await w.user();
  await live(plain, 'eze_bello');
  await advance({ notices: true });
  const titles = async (user, kind) =>
    (await notices(user, kind)).map((n) => n.title).sort();
  assert.deepEqual(await titles(ada.userId, 'referral_page_live'), [
    '@ada_okafor is live on TipMe',
    'Grace Bakes is live on TipMe',
  ]);
  assert.deepEqual(await titles(ada.userId, 'referral_qualified'), [
    'Grace Bakes reached qualified',
  ]);
  // Qualified in the same run: the first tip is told too, never with an amount.
  assert.deepEqual(await titles(ada.userId, 'referral_first_tip'), [
    'Grace Bakes got their first tip',
  ]);
  for (const user of [tomorrow.userId, plain])
    assert.deepEqual(await titles(user, 'referral_page_live'), [
      'Someone you referred is live on TipMe',
    ]);
});

test('with notices off, stages still move and nobody is told', async (t) => {
  const { w, advance, count, live, id } = await stageSetup(t).then(
    async (s) => ({
      ...s,
      ...(await s.live(await s.w.user(), 'tobi_adeyemi')),
    }),
  );
  const before = await count();
  assert.deepEqual(await advance(), {
    pageLive: 1,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  });
  assert.notEqual((await w.attribution(id)).page_live_at, null);
  assert.equal(await count(), before);
  void live;
});

test('an excluded referral gets no stage notice; flags, clearing, excluding and reassigning write no notification', async (t) => {
  const { w, db, staff, advance, count, live } = await stageSetup(t);
  const referrer = await w.user();
  const { id } = await live(referrer, 'tobi_adeyemi');
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2, excluded_reason = 'test' WHERE id = $1`,
    [id, NOW],
  );
  assert.equal((await advance({ notices: true })).noticed, 0);
  assert.equal(await count(), 0);

  // Staff actions and flag raising write nothing into the bell.
  const other = await w.user();
  const { id: second } = await live(await w.user(), 'grace_nwosu');
  await w.query(
    `INSERT INTO referral_flags (id, attribution_id, kind) VALUES (gen_random_uuid(), $1, 'burst')`,
    [second],
  );
  const [flag] = await w.rows(
    `SELECT id FROM referral_flags WHERE attribution_id = $1`,
    [second],
  );
  const before = await count();
  await clearFlag(db, {
    actorId: staff,
    flagId: flag.id,
    reason: 'Checked with the person today',
  });
  await w.code(other, 'OTHER23');
  await db.transaction((tx) =>
    reassignReferral(tx, {
      attributionId: second,
      toCode: 'OTHER23',
      reason: 'Checked with the person today',
      actorId: staff,
      now: NOW,
    }),
  );
  await db.transaction((tx) =>
    excludeReferral(tx, {
      attributionId: second,
      reason: 'Checked with the person today',
      actorId: staff,
      now: NOW,
    }),
  );
  assert.equal(await count(), before);
});

test('no referral notice carries an email, an amount or a flag word', async (t) => {
  const { w, advance, attach, live, brm, notices } = await stageSetup(t);
  const ada = await brm('Funke Adeyemi');
  await live(ada.userId, 'ada_okafor');
  const referred = await w.user();
  await attach(referred, ada.code);
  await advance({ notices: true });
  const all = await w.rows(
    `SELECT title, body FROM notifications WHERE kind LIKE 'referral_%'`,
  );
  assert.equal(all.length, 2);
  for (const n of all)
    assert.doesNotMatch(
      `${n.title} ${n.body}`,
      /\S+@\S+\.\S+|₦|\d{3,}|same_bank|burst|flag/i,
    );
  void notices;
});
