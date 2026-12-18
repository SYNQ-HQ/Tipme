import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  mailSealing,
  referralSummaryDay,
  sendReferralSummaries,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';
import { referralWorld } from './referral-fixtures.mjs';

// Referral notifications, Task 6 (spec 2026-12-10 §5): the daily summary, one email a day at most,
// for the previous Lagos day. Lagos is UTC+1, so that day runs 23:00Z to 23:00Z.

const sealing = mailSealing(Buffer.alloc(32, 7));
const RUN = new Date('2026-12-10T00:30:00Z');
const DAY = '2026-12-09';
const IN_DAY = new Date('2026-12-09T10:00:00Z');
const BEFORE = new Date('2026-12-05T10:00:00Z');

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  const staff = await w.user();
  const referrer = () => w.user();
  /** A referral with its stage times; `joined` is the sign-up time. */
  const refer = async (
    referrerId,
    {
      joined = IN_DAY,
      live = null,
      firstTip = null,
      qualified = null,
      handle,
    } = {},
  ) => {
    const referred = await w.user();
    if (handle) await w.profile(referred, { handle });
    const id = await w.referral(referrerId, referred, { createdAt: joined });
    await w.query(
      `UPDATE referral_attributions SET page_live_at = $2, qualified_at = $3, first_tip_at = $4
        WHERE id = $1`,
      [id, live, qualified, firstTip],
    );
    return { id, referred };
  };
  const brm = (userId, { startsOn = '2026-12-01', endsOn = null } = {}) =>
    w.query(
      `INSERT INTO referral_brms (id, user_id, display_name, starts_on, ends_on, created_by)
       VALUES ($1, $2, 'Funke Adeyemi', $3, $4, $5)`,
      [randomUUID(), userId, startsOn, endsOn, staff],
    );
  const run = (now = RUN) =>
    sendReferralSummaries(database.db, sealing, { now });
  const summaries = async () =>
    (await queuedMail(database.db, sealing, { limit: 200 })).filter(
      (m) => m.type === 'referral_summary',
    );
  return { database, w, referrer, refer, brm, run, summaries };
}

test('the covered day is the previous Lagos day', () => {
  assert.deepEqual(referralSummaryDay(RUN), {
    day: '2026-12-09',
    from: new Date('2026-12-08T23:00:00Z'),
    to: new Date('2026-12-09T23:00:00Z'),
  });
});

test('an event at 23:30 UTC belongs to the next Lagos day', async (t) => {
  const { referrer, refer, run, summaries } = await setup(t);
  const ada = await referrer();
  await refer(ada, { joined: new Date('2026-12-09T23:30:00Z') });
  assert.equal((await run()).queued, 0);
  const later = await run(new Date('2026-12-11T00:30:00Z'));
  assert.equal(later.queued, 1);
  assert.equal((await summaries())[0].data.day, '2026-12-10');
});

test('one email per referrer with activity, with that day’s counts and totals; a quiet referrer gets none', async (t) => {
  const { referrer, refer, run, summaries } = await setup(t);
  const ada = await referrer();
  const quiet = await referrer();
  for (let i = 0; i < 3; i += 1) await refer(ada);
  await refer(ada, { joined: BEFORE, live: IN_DAY });
  await refer(ada, { joined: BEFORE });
  await refer(ada, { joined: BEFORE });
  await refer(quiet, { joined: BEFORE });
  // Moves after the covered day count in neither the day nor the totals.
  await refer(ada, {
    joined: BEFORE,
    live: new Date('2026-12-09T23:10:00Z'),
  });
  const result = await run();
  assert.deepEqual(result, { referrers: 1, queued: 1, failed: 0 });
  const mails = await summaries();
  assert.equal(mails.length, 1);
  assert.equal(mails[0].userId, ada);
  assert.equal(mails[0].data.day, DAY);
  assert.deepEqual(mails[0].data.today, {
    signedUp: 3,
    pageLive: 1,
    firstTip: 0,
    qualified: 0,
  });
  assert.deepEqual(mails[0].data.totals, {
    signedUp: 7,
    pageLive: 1,
    firstTip: 0,
    qualified: 0,
  });
  assert.equal('people' in mails[0].data, false);
});

test('a first tip that day sends the summary and is counted, and named for a BRM', async (t) => {
  const { referrer, refer, brm, run, summaries } = await setup(t);
  const ada = await referrer();
  await refer(ada, { joined: BEFORE, live: BEFORE, firstTip: IN_DAY });
  await refer(ada, { joined: BEFORE, live: BEFORE, firstTip: BEFORE });
  const funke = await referrer();
  await brm(funke);
  await refer(funke, {
    joined: BEFORE,
    live: BEFORE,
    firstTip: IN_DAY,
    handle: 'kemi',
  });
  assert.deepEqual(await run(), { referrers: 2, queued: 2, failed: 0 });
  const mails = await summaries();
  const of = (userId) => mails.find((m) => m.userId === userId).data;
  assert.equal(of(ada).today.firstTip, 1);
  assert.equal(of(ada).totals.firstTip, 2);
  assert.equal('people' in of(ada), false);
  assert.deepEqual(of(funke).people, [
    { name: 'kemi', kind: 'person', stages: ['first_tip'] },
  ]);
});

test('run twice, still one email', async (t) => {
  const { referrer, refer, run, summaries } = await setup(t);
  const ada = await referrer();
  await refer(ada);
  assert.equal((await run()).queued, 1);
  assert.equal((await run()).queued, 0);
  assert.equal((await summaries()).length, 1);
});

test('a BRM on that day gets names, at most 20 then more; an ordinary referrer gets none; a BRM whose period ended the day before gets none', async (t) => {
  const { referrer, refer, brm, run, summaries } = await setup(t);
  const funke = await referrer();
  const ended = await referrer();
  const ordinary = await referrer();
  await brm(funke);
  await brm(ended, { startsOn: '2026-11-01', endsOn: '2026-12-08' });
  for (let i = 0; i < 23; i += 1)
    await refer(funke, {
      joined: new Date(IN_DAY.getTime() + i * 1000),
      live: i === 0 ? IN_DAY : null,
      handle: i === 0 ? 'ada_okafor' : undefined,
    });
  await refer(ended, { handle: 'tobi_adeyemi' });
  await refer(ordinary, { handle: 'grace_nwosu' });
  await run();
  const byUser = new Map((await summaries()).map((m) => [m.userId, m.data]));
  const forBrm = byUser.get(funke);
  assert.equal(forBrm.people.length, 20);
  assert.equal(forBrm.more, 3);
  assert.deepEqual(forBrm.people[0], {
    name: 'ada_okafor',
    kind: 'person',
    stages: ['signed_up', 'page_live'],
  });
  assert.deepEqual(forBrm.people[1], {
    name: null,
    kind: 'person',
    stages: ['signed_up'],
  });
  assert.equal('people' in byUser.get(ended), false);
  assert.equal('people' in byUser.get(ordinary), false);
  assert.equal('more' in byUser.get(ordinary), false);
  assert.ok(!JSON.stringify(byUser.get(ordinary)).includes('grace_nwosu'));
});

test('a referral excluded before the run is not counted or named', async (t) => {
  const { w, referrer, refer, brm, run, summaries } = await setup(t);
  const funke = await referrer();
  await brm(funke);
  await refer(funke, { handle: 'ada_okafor' });
  const gone = await refer(funke, { handle: 'tobi_adeyemi' });
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2 WHERE id = $1`,
    [gone.id, IN_DAY],
  );
  const solo = await referrer();
  const only = await refer(solo);
  await w.query(
    `UPDATE referral_attributions SET excluded_at = $2 WHERE id = $1`,
    [only.id, RUN],
  );
  const result = await run();
  assert.equal(result.queued, 1);
  const [mail] = await summaries();
  assert.equal(mail.userId, funke);
  assert.equal(mail.data.today.signedUp, 1);
  assert.equal(mail.data.totals.signedUp, 1);
  assert.deepEqual(
    mail.data.people.map((p) => p.name),
    ['ada_okafor'],
  );
});

test('no email without a verified address, or with the summary switched off; the in-app notices stay', async (t) => {
  const { w, referrer, refer, run, summaries } = await setup(t);
  const unverified = await w.user({ verified: false });
  const off = await referrer();
  await refer(unverified);
  await refer(off);
  await w.query(
    `INSERT INTO mail_preferences (user_id, referral_summary) VALUES ($1, false)`,
    [off],
  );
  await w.query(
    `INSERT INTO notifications (id, user_id, kind, title, body, created_at)
     VALUES ($1, $2, 'referral_signed_up', 'Someone signed up', 'x', $3)`,
    [randomUUID(), off, IN_DAY],
  );
  const result = await run();
  assert.equal(result.queued, 0);
  assert.equal(result.failed, 0);
  assert.equal((await summaries()).length, 0);
  const [{ n }] = await w.rows(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1`,
    [off],
  );
  assert.equal(n, 1);
});

test('a missed day is not sent later', async (t) => {
  const { referrer, refer, run } = await setup(t);
  const ada = await referrer();
  await refer(ada);
  const late = await run(new Date('2026-12-11T01:00:00Z'));
  assert.equal(late.queued, 0);
});

test('the summary lapses at the end of the Lagos day after the covered day, so a held outbox never sends a stale day', async (t) => {
  const { w, referrer, refer, run } = await setup(t);
  const ada = await referrer();
  await refer(ada);
  assert.equal((await run()).queued, 1);
  const [row] = await w.rows(
    `SELECT expires_at FROM mail_messages WHERE type = 'referral_summary' AND user_id = $1`,
    [ada],
  );
  // The covered day ends 2026-12-09T23:00Z; one Lagos day later is 2026-12-10T23:00Z.
  assert.deepEqual(row.expires_at, new Date('2026-12-10T23:00:00Z'));
});

test('one referrer whose summary fails does not stop the run: failed is counted, the other is queued, the log has no personal data (R12)', async (t) => {
  const { w, referrer, refer, run, summaries } = await setup(t);
  const bad = await referrer();
  const good = await referrer();
  await refer(bad, { handle: 'tobi_adeyemi' });
  await refer(good);
  // The queue refuses one referrer's mail only.
  await w.query(
    `ALTER TABLE mail_messages ADD CONSTRAINT t_block CHECK (user_id IS DISTINCT FROM '${bad}'::uuid) NOT VALID`,
  );
  const warned = [];
  const warn = console.warn;
  console.warn = (line) => warned.push(String(line));
  let result;
  try {
    result = await run();
  } finally {
    console.warn = warn;
    await w.query(`ALTER TABLE mail_messages DROP CONSTRAINT t_block`);
  }
  assert.deepEqual(result, { referrers: 2, queued: 1, failed: 1 });
  const mails = await summaries();
  assert.deepEqual(
    mails.map((m) => m.userId),
    [good],
  );
  assert.equal(warned.length, 1);
  assert.match(warned[0], /referral\.summary_failed/);
  for (const personal of [bad, good, 'tobi_adeyemi', '@'])
    assert.ok(
      !warned[0].includes(personal),
      'the warn line has no personal data',
    );
});
