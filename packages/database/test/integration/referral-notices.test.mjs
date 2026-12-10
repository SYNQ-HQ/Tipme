import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import {
  endBrm,
  mailSealing,
  makeBrm,
  welcomeWaitingBrms,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';
import { NOW, referralWorld } from './referral-fixtures.mjs';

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
