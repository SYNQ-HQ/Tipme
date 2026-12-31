import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addDashboardTrialPerson,
  deleteAccount,
  mailSealing,
  markTrialCardShown,
  moveDashboardTrialPerson,
  removeDashboardTrialPerson,
  saveTrialAnswer,
  setDashboardTrialChoice,
  skipTrialCard,
  trialCardDue,
  trialAppAsks,
  trialCardFor,
  trialFeedback,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// The dashboard trial's two cards (owner, 25 Dec 2026): who is asked and when, one answer per person
// per card, what staff read, and that a person's words go with their account.

const STAFF = DEMO_PROFILES[0].userId;
const PERSON = DEMO_PROFILES[1].userId;
const EMAIL = 'trial.person@example.com';
const REASON = 'Agreed to join the dashboard trial';
const at = (text) => new Date(text);
// 09:00 in Lagos.
const DAY1 = at('2026-12-28T08:00:00Z');
const DAY2 = at('2026-12-29T08:00:00Z');
const three = (more = {}) => ({
  card: 'three',
  dashboard: 'new',
  ease: 'okay',
  hard: ['add_bank'],
  comment: 'Show me where to add my bank.',
  ...more,
});
const easier = (more = {}) => ({
  card: 'easier',
  dashboard: 'new',
  easier: 'new',
  comment: null,
  ...more,
});

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  await rows(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [PERSON, EMAIL],
  );
  const { db } = database;
  const join = async (group, now = DAY1, email = EMAIL) =>
    (
      await addDashboardTrialPerson(db, {
        staffId: STAFF,
        email,
        group,
        reason: REASON,
        now,
      })
    ).id;
  const card = (now) => trialCardFor(db, { userId: PERSON, now });
  const save = (answer, now = DAY2) =>
    saveTrialAnswer(db, { userId: PERSON, answer, now });
  const answers = () => rows(`SELECT * FROM dashboard_trial_answers`);
  return { ...database, rows, join, card, save, answers };
}

test('one card at a time: the three questions until they are done with, then a week of the new dashboard', () => {
  const due = (group, first, now, putAway = []) =>
    trialCardDue({
      group,
      firstUsedAt: first && at(first),
      putAway,
      now: at(now),
    });
  const FIRST = '2026-12-28T08:00:00Z';
  assert.equal(due('old', null, '2027-01-20T08:00:00Z'), null);
  assert.equal(due('old', FIRST, '2026-12-28T22:59:00Z'), null);
  // 23:00 UTC is midnight in Lagos.
  assert.equal(due('old', FIRST, '2026-12-28T23:00:00Z'), 'three');
  assert.equal(due('new', FIRST, '2026-12-29T08:00:00Z'), 'three');
  // Weeks on and still not answered or put away: it is still the three questions, never the last one.
  assert.equal(due('new', FIRST, '2027-01-25T08:00:00Z'), 'three');
  assert.equal(due('new', FIRST, '2026-12-29T08:00:00Z', ['three']), null);
  assert.equal(due('new', FIRST, '2027-01-04T07:59:00Z', ['three']), null);
  assert.equal(due('new', FIRST, '2027-01-04T08:00:00Z', ['three']), 'easier');
  assert.equal(
    due('new', FIRST, '2027-01-04T08:00:00Z', ['three', 'easier']),
    null,
  );
  // Never the old group's.
  assert.equal(due('old', FIRST, '2027-02-04T08:00:00Z', ['three']), null);
});

test('someone outside the trial is never asked, and nothing is written about them', async (t) => {
  const { db, rows, card, save, answers } = await fresh(t);
  assert.equal(await card(DAY1), null);
  assert.equal(await card(DAY2), null);
  assert.equal(await save(three()), false);
  assert.equal(
    await skipTrialCard(db, { userId: PERSON, card: 'three' }),
    false,
  );
  assert.deepEqual(await answers(), []);
  assert.deepEqual(await rows(`SELECT id FROM dashboard_trial_people`), []);
});

test('the first load after joining is the first day; "Not now" puts the card away for good', async (t) => {
  const { db, join, card, answers } = await fresh(t);
  await join('old');
  assert.equal(await card(DAY1), null);
  assert.equal(await card(DAY1), null);
  assert.equal(await card(DAY2), 'three');
  assert.equal(
    await skipTrialCard(db, { userId: PERSON, card: 'three', now: DAY2 }),
    true,
  );
  assert.equal(await card(DAY2), null);
  assert.equal(await card(at('2027-02-28T08:00:00Z')), null);
  const [row] = await answers();
  assert.equal(row.state, 'put_away');
  assert.equal(row.dashboard, null);
  // The last question isn't the old group's to answer.
  assert.equal(
    await skipTrialCard(db, { userId: PERSON, card: 'easier', now: DAY2 }),
    false,
  );
});

test('one answer per card: sent again it replaces, and never makes two', async (t) => {
  const { db, join, card, save, answers } = await fresh(t);
  await join('new');
  await card(DAY1);
  await Promise.all([save(three()), save(three())]);
  assert.equal(await save(three({ ease: 'hard' })), true);
  const list = await answers();
  assert.equal(list.length, 1);
  assert.equal(list[0].ease, 'hard');
  assert.equal(list[0].dashboard, 'new');
  assert.equal(list[0].group_name, 'new');
  assert.equal(await card(DAY2), null);
  // "Not now" on another device afterwards doesn't lose it.
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  assert.equal((await answers())[0].state, 'answered');
});

test('an answer takes the place of a "Not now" from another device', async (t) => {
  const { db, join, save, answers } = await fresh(t);
  await join('new');
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  await save(three());
  const list = await answers();
  assert.equal(list.length, 1);
  assert.equal(list[0].state, 'answered');
});

test('the dashboard kept with an answer: what the page drew, but the old group only has the old one', async (t) => {
  const { db, join, save, answers } = await fresh(t);
  const id = await join('old');
  await save(three({ dashboard: 'new' }));
  assert.equal((await answers())[0].dashboard, 'old');
  // Moved over: an old page left open can't replace what they said in the old group.
  await moveDashboardTrialPerson(db, {
    staffId: STAFF,
    id,
    group: 'new',
    reason: REASON,
    now: DAY2,
  });
  await save(three({ ease: 'easy' }));
  assert.equal((await answers())[0].ease, 'okay');
  // Someone in the new group who went back answers about the old one.
  await save(easier({ dashboard: 'old' }));
  const last = (await answers()).find((row) => row.card === 'easier');
  assert.equal(last.dashboard, 'old');
  assert.equal(last.group_name, 'new');
});

test('the week runs from the first use of the new dashboard, not from being added or moved', async (t) => {
  const { db, join, card } = await fresh(t);
  const id = await join('old');
  await card(DAY1);
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  await moveDashboardTrialPerson(db, {
    staffId: STAFF,
    id,
    group: 'new',
    reason: REASON,
    now: at('2027-01-04T08:00:00Z'),
  });
  // Three days before they open it.
  assert.equal(await card(at('2027-01-07T08:00:00Z')), null);
  assert.equal(await card(at('2027-01-11T09:00:00Z')), null);
  assert.equal(await card(at('2027-01-14T07:59:00Z')), null);
  assert.equal(await card(at('2027-01-14T08:00:00Z')), 'easier');
});

test('someone in the new group who is on the old dashboard hasn’t started on the new one', async (t) => {
  const { db, join, card } = await fresh(t);
  await join('new');
  await setDashboardTrialChoice(db, { userId: PERSON, useNew: false });
  assert.equal(await card(DAY1), null);
  await setDashboardTrialChoice(db, { userId: PERSON, useNew: true });
  assert.equal(await card(DAY2), null, 'their first day is today');
  assert.equal(await card(at('2026-12-30T08:00:00Z')), 'three');
});

test('seen on Home is asked, once, and never undoes "Not now" or an answer', async (t) => {
  const { db, join, card, save, answers } = await fresh(t);
  const shown = (which = 'three') =>
    markTrialCardShown(db, { userId: PERSON, card: which, now: DAY2 });
  assert.equal(await shown(), false, 'not in the trial');
  await join('old');
  await card(DAY1);
  await Promise.all([shown(), shown()]);
  assert.deepEqual(
    (await answers()).map((row) => row.state),
    ['asked'],
  );
  assert.equal(await card(DAY2), 'three', 'asked is not put away');
  assert.equal(await shown('easier'), false, 'never the old group’s');
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  await shown();
  assert.equal((await answers())[0].state, 'put_away');
  await save(three());
  await shown();
  assert.equal((await answers())[0].state, 'answered');
});

test('staff read counts per dashboard, and who answered, who didn’t and who was never asked', async (t) => {
  const { db, rows, join, save } = await fresh(t);
  const someone = async (email) => {
    const id = randomUUID();
    await rows(
      `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
      [id, email],
    );
    return id;
  };
  const other = await someone('other@example.org');
  const later = await someone('later@example.org');
  await join('old', DAY1, 'other@example.org');
  await join('old', DAY1, 'later@example.org');
  await join('old', DAY1, 'nobody.yet@example.net');
  const id = await join('new');
  await save(three({ hard: ['add_bank', 'withdraw'] }));
  await save(
    easier({ easier: 'same', comment: 'Both are fine' }),
    at('2027-01-05T08:00:00Z'),
  );
  await saveTrialAnswer(db, {
    userId: other,
    answer: three({ ease: 'easy', hard: ['nothing'], comment: null }),
    now: DAY2,
  });
  await markTrialCardShown(db, { userId: later, card: 'three' });
  const read = await trialFeedback(db);
  const [forNew, forOld] = read.dashboards;
  assert.equal(forNew.dashboard, 'new');
  assert.deepEqual(forNew.ease, { easy: 0, okay: 1, hard: 0 });
  assert.equal(forNew.hard.add_bank, 1);
  assert.equal(forNew.hard.withdraw, 1);
  assert.equal(forNew.hard.nothing, 0);
  assert.deepEqual(forNew.group, {
    answered: 1,
    notAnswered: 0,
    notAsked: 0,
    people: 1,
  });
  assert.deepEqual(forOld.ease, { easy: 1, okay: 0, hard: 0 });
  assert.equal(forOld.hard.nothing, 1);
  assert.deepEqual(forOld.group, {
    answered: 1,
    notAnswered: 1,
    notAsked: 1,
    people: 3,
  });
  // The old group is never asked the last question, so it is never "not answered" there.
  const result = {
    new: 0,
    old: 0,
    same: 1,
    answered: 1,
    notAnswered: 0,
    notAsked: 3,
    people: 4,
  };
  assert.deepEqual(read.easier, result);
  assert.deepEqual(
    read.comments.map((c) => [c.email, c.card, c.comment]),
    [
      ['t•••@example.com', 'easier', 'Both are fine'],
      ['t•••@example.com', 'three', 'Show me where to add my bank.'],
    ],
  );
  // Taken off the list at the end: what they said still counts.
  await removeDashboardTrialPerson(db, { staffId: STAFF, id, reason: REASON });
  assert.deepEqual((await trialFeedback(db)).easier, result);
});

test('moved after answering: counted once, in the group they were asked in', async (t) => {
  const { db, join, save } = await fresh(t);
  const id = await join('old');
  await save(three());
  await moveDashboardTrialPerson(db, {
    staffId: STAFF,
    id,
    group: 'new',
    reason: REASON,
  });
  await skipTrialCard(db, { userId: PERSON, card: 'easier' });
  const read = await trialFeedback(db);
  const [forNew, forOld] = read.dashboards.map((one) => one.group);
  assert.deepEqual([forNew.people, forOld.people], [0, 1]);
  assert.equal(forOld.answered, 1);
  assert.equal(read.easier.notAnswered, 1, '"Not now" is asked');
  assert.equal(read.easier.people, 1);
});

test('the app asks the same three questions, from the day after it was first opened', async (t) => {
  const { db, rows, join, card, save, answers } = await fresh(t);
  const app = (now) => trialAppAsks(db, { userId: PERSON, now });
  assert.equal(await app(DAY1), false, 'not in the trial');
  assert.equal(await app(DAY2), false);
  await join('new');
  assert.equal(await app(DAY1), false, 'their first day with it');
  assert.equal(await app(DAY1), false);
  assert.equal(await app(DAY2), true);
  // The app is neither dashboard: opening it starts nothing on the website.
  const [entry] = await rows(
    `SELECT first_used_at, user_id FROM dashboard_trial_people`,
  );
  assert.deepEqual(entry, { first_used_at: null, user_id: PERSON });
  assert.equal(await card(DAY2), null, 'the website’s own first day');
  // Answered in the app, it is answered everywhere.
  assert.equal(await save(three({ dashboard: 'app' })), true);
  assert.equal(await app(DAY2), false);
  assert.equal(await card(at('2026-12-30T08:00:00Z')), null);
  assert.equal((await answers())[0].dashboard, 'app');
});

test('what the old group says in the app is about the app; put away on the website is put away in it', async (t) => {
  const { db, join, save, answers } = await fresh(t);
  await join('old');
  const app = (now) => trialAppAsks(db, { userId: PERSON, now });
  await app(DAY1);
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  assert.equal(await app(DAY2), false);
  await save(three({ dashboard: 'app', ease: 'hard' }));
  assert.equal((await answers())[0].dashboard, 'app');
  const read = await trialFeedback(db);
  assert.deepEqual(read.app.ease, { easy: 0, okay: 0, hard: 1 });
  assert.equal(read.app.hard.add_bank, 1);
  const [forNew, forOld] = read.dashboards;
  assert.deepEqual(read.dashboards.length, 2);
  assert.equal(
    forOld.ease.hard + forNew.ease.hard,
    0,
    'not either dashboard’s',
  );
  assert.equal(forOld.group.answered, 1, 'they have answered all the same');
  assert.equal(read.comments[0].dashboard, 'app');
});

test('closing the account takes the answers and the listed address with it', async (t) => {
  const { db, rows, join, save, answers } = await fresh(t);
  await join('new');
  await save(three());
  await deleteAccount(db, {
    userId: PERSON,
    sealing: mailSealing(Buffer.alloc(32, 7)),
  });
  assert.deepEqual(await answers(), []);
  assert.deepEqual(await rows(`SELECT id FROM dashboard_trial_people`), []);
});

test('an entry goes with its account even after the email changed, whether or not they ever answered', async (t) => {
  for (const linkedBy of ['adding', 'first load']) {
    const { db, rows, join, card } = await fresh(t);
    if (linkedBy === 'first load')
      await rows(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
        PERSON,
      ]);
    const id = await join('old');
    await rows(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [
      PERSON,
    ]);
    if (linkedBy === 'first load') await card(DAY1);
    // A move keeps whose it is.
    await moveDashboardTrialPerson(db, {
      staffId: STAFF,
      id,
      group: 'new',
      reason: REASON,
    });
    await rows(`UPDATE users SET email = 'moved@example.com' WHERE id = $1`, [
      PERSON,
    ]);
    await deleteAccount(db, {
      userId: PERSON,
      sealing: mailSealing(Buffer.alloc(32, 7)),
    });
    assert.deepEqual(
      await rows(`SELECT id FROM dashboard_trial_people`),
      [],
      linkedBy,
    );
  }
});

test('a former owner’s answers on an address never stop its new owner from closing', async (t) => {
  const { db, rows, join, save } = await fresh(t);
  await join('new');
  await save(three());
  await rows(`UPDATE users SET email = 'moved.on@example.com' WHERE id = $1`, [
    PERSON,
  ]);
  await rows(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [STAFF, EMAIL],
  );
  await deleteAccount(db, {
    userId: STAFF,
    sealing: mailSealing(Buffer.alloc(32, 7)),
  });
  assert.deepEqual(await rows(`SELECT id FROM dashboard_trial_people`), []);
});
