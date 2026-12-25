import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addDashboardTrialPerson,
  deleteAccount,
  mailSealing,
  moveDashboardTrialPerson,
  removeDashboardTrialPerson,
  saveTrialAnswer,
  skipTrialCard,
  trialCardDue,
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

test('the first day is never asked about, whichever group; the day is Lagos’s', () => {
  const due = (group, first, now, putAway = []) =>
    trialCardDue({
      group,
      addedAt: DAY1,
      firstUsedAt: first && at(first),
      putAway,
      now: at(now),
    });
  assert.equal(due('old', null, '2027-01-20T08:00:00Z'), null);
  assert.equal(
    due('old', '2026-12-28T08:00:00Z', '2026-12-28T22:59:00Z'),
    null,
  );
  // 23:00 UTC is midnight in Lagos.
  assert.equal(
    due('old', '2026-12-28T08:00:00Z', '2026-12-28T23:00:00Z'),
    'three',
  );
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2026-12-29T08:00:00Z'),
    'three',
  );
  // A week in the new group: the last question, in the first card's place. Never for the old group.
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2027-01-04T07:59:00Z'),
    'three',
  );
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2027-01-04T08:00:00Z'),
    'easier',
  );
  assert.equal(
    due('old', '2026-12-28T08:00:00Z', '2027-02-04T08:00:00Z'),
    'three',
  );
  // First opened after that week: they still get a day with it.
  assert.equal(
    due('new', '2027-01-06T08:00:00Z', '2027-01-06T12:00:00Z'),
    null,
  );
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2026-12-29T08:00:00Z', ['three']),
    null,
  );
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2027-01-04T08:00:00Z', ['three']),
    'easier',
  );
  assert.equal(
    due('new', '2026-12-28T08:00:00Z', '2027-01-04T08:00:00Z', ['easier']),
    null,
  );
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
  assert.equal(row.answered, false);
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
  assert.equal((await answers())[0].answered, true);
});

test('an answer takes the place of a "Not now" from another device', async (t) => {
  const { db, join, save, answers } = await fresh(t);
  await join('new');
  await skipTrialCard(db, { userId: PERSON, card: 'three' });
  await save(three());
  const list = await answers();
  assert.equal(list.length, 1);
  assert.equal(list[0].answered, true);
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

test('a move starts the days again: seven in the new group before the last question', async (t) => {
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
  assert.equal(await card(at('2027-01-04T09:00:00Z')), null);
  assert.equal(await card(at('2027-01-10T09:00:00Z')), null);
  assert.equal(await card(at('2027-01-11T08:00:00Z')), 'easier');
});

test('staff read counts per dashboard, the result out of everyone listed, and masked comments', async (t) => {
  const { db, rows, join, save } = await fresh(t);
  const other = randomUUID();
  await rows(
    `INSERT INTO users (id, email, email_verified_at) VALUES ($1, 'other@example.org', now())`,
    [other],
  );
  await join('old', DAY1, 'other@example.org');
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
  const read = await trialFeedback(db);
  const [forNew, forOld] = read.dashboards;
  assert.equal(forNew.dashboard, 'new');
  assert.deepEqual(forNew.ease, { easy: 0, okay: 1, hard: 0 });
  assert.equal(forNew.hard.add_bank, 1);
  assert.equal(forNew.hard.withdraw, 1);
  assert.equal(forNew.hard.nothing, 0);
  assert.deepEqual(forOld.ease, { easy: 1, okay: 0, hard: 0 });
  assert.equal(forOld.hard.nothing, 1);
  assert.deepEqual(read.easier, {
    new: 0,
    old: 0,
    same: 1,
    notAnswered: 2,
    people: 3,
  });
  assert.deepEqual(
    read.comments.map((c) => [c.email, c.card, c.comment]),
    [
      ['t•••@example.com', 'easier', 'Both are fine'],
      ['t•••@example.com', 'three', 'Show me where to add my bank.'],
    ],
  );
  // Taken off the list at the end: what they said still counts.
  await removeDashboardTrialPerson(db, { staffId: STAFF, id, reason: REASON });
  assert.deepEqual((await trialFeedback(db)).easier, {
    new: 0,
    old: 0,
    same: 1,
    notAnswered: 2,
    people: 3,
  });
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
