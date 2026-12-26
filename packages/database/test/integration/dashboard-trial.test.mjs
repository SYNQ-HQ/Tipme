import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  addDashboardPreviewEmail,
  addDashboardTrialPerson,
  dashboardPreviewFor,
  dashboardTrialFor,
  listDashboardTrial,
  moveDashboardTrialPerson,
  removeDashboardTrialPerson,
  setDashboardTrialChoice,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// The side-by-side trial of the redesigned dashboard (25 Dec 2026): each person is in the `new` or
// the `old` group, by their verified account email. Its own table, never the poster's preview list.

const STAFF = DEMO_PROFILES[0].userId;
const PERSON = DEMO_PROFILES[1].userId;
const EMAIL = 'trial.person@example.com';
const REASON = 'Agreed to join the dashboard trial';
const NOBODY = { group: null, useNew: false, entryId: null };

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const rows = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  await rows(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [PERSON, 'Trial.Person@Example.com'],
  );
  const { db } = database;
  const add = (group, email = EMAIL) =>
    addDashboardTrialPerson(db, {
      staffId: STAFF,
      email,
      group,
      reason: REASON,
    });
  const audit = () =>
    rows(
      `SELECT action, permission, subject_type, subject_id, reason FROM audit_events
       WHERE action LIKE 'dashboard_trial.%' ORDER BY created_at, id`,
    );
  return { ...database, rows, add, audit };
}

test('staff add an email to a group: lower case, masked on the screen, audited without the address', async (t) => {
  const { db, rows, add, audit } = await fresh(t);
  const added = await add('new', '  Trial.Person@EXAMPLE.com ');
  assert.equal(added.ok, true);
  const list = await listDashboardTrial(db);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, added.id);
  assert.equal(list[0].email, 't•••@example.com');
  assert.equal(list[0].group, 'new');
  assert.equal(list[0].addedBy, STAFF);
  assert.equal(list[0].reason, REASON);
  const [stored] = await rows(`SELECT email FROM dashboard_trial_people`);
  assert.equal(stored.email, EMAIL);
  const records = await audit();
  assert.equal(records.length, 1);
  assert.equal(records[0].action, 'dashboard_trial.added');
  assert.equal(records[0].permission, 'switches.manage');
  assert.equal(records[0].subject_type, 'dashboard_trial_person');
  assert.equal(records[0].subject_id, added.id);
  assert.match(records[0].reason, /"to":"new"/);
  assert.ok(!JSON.stringify(records).toLowerCase().includes('trial.person'));
});

test('not an address, already in either group, or a short reason: refused', async (t) => {
  const { db, add } = await fresh(t);
  assert.deepEqual(await add('new', 'not an email'), {
    ok: false,
    reason: 'invalid_email',
  });
  await add('old');
  // One person is in one group: listing them in the other is a move, not a second entry.
  assert.deepEqual(await add('new', EMAIL.toUpperCase()), {
    ok: false,
    reason: 'already_listed',
  });
  assert.equal((await listDashboardTrial(db)).length, 1);
  await assert.rejects(
    addDashboardTrialPerson(db, {
      staffId: STAFF,
      email: 'b@example.com',
      group: 'new',
      reason: 'short',
    }),
    { code: 'INVALID_INPUT' },
  );
});

test('the new group starts on the new dashboard and may go back and return; the old group has no choice', async (t) => {
  const { db, add } = await fresh(t);
  const choose = (useNew) =>
    setDashboardTrialChoice(db, { userId: PERSON, useNew });
  assert.deepEqual(await dashboardTrialFor(db, PERSON), NOBODY);
  assert.equal(await choose(true), false, 'not in the trial');

  const { id } = await add('new');
  const now = (useNew) => ({ group: 'new', useNew, entryId: id });
  assert.deepEqual(await dashboardTrialFor(db, PERSON), now(true));
  assert.equal(await choose(false), true);
  assert.deepEqual(await dashboardTrialFor(db, PERSON), now(false));
  assert.equal(await choose(true), true);
  assert.deepEqual(await dashboardTrialFor(db, PERSON), now(true));

  const moved = await moveDashboardTrialPerson(db, {
    staffId: STAFF,
    id,
    group: 'old',
    reason: REASON,
  });
  assert.deepEqual(await dashboardTrialFor(db, PERSON), {
    group: 'old',
    useNew: false,
    entryId: moved.id,
  });
  assert.equal(await choose(true), false);
});

test('a move is a new entry: both kept, audited, and the choice starts again', async (t) => {
  const { db, rows, add, audit } = await fresh(t);
  const { id } = await add('new');
  await setDashboardTrialChoice(db, { userId: PERSON, useNew: false });
  const move = (from, group) =>
    moveDashboardTrialPerson(db, {
      staffId: STAFF,
      id: from,
      group,
      reason: 'Moving everyone over after a week',
    });
  assert.deepEqual(await move(id, 'new'), { ok: false, reason: 'same_group' });
  const toOld = await move(id, 'old');
  assert.equal(toOld.ok, true);
  assert.notEqual(toOld.id, id, 'a ticket for the old entry stops working');
  // The same press again finds the first entry gone.
  assert.deepEqual(await move(id, 'old'), { ok: false, reason: 'not_found' });
  const back = await move(toOld.id, 'new');
  assert.deepEqual(await dashboardTrialFor(db, PERSON), {
    group: 'new',
    useNew: true,
    entryId: back.id,
  });
  const list = await listDashboardTrial(db);
  assert.deepEqual(
    list.map((p) => [p.id, p.group]),
    [[back.id, 'new']],
  );
  const kept = await rows(
    `SELECT group_name FROM dashboard_trial_people WHERE removed_at IS NOT NULL ORDER BY added_at`,
  );
  assert.deepEqual(kept, [{ group_name: 'new' }, { group_name: 'old' }]);
  const moves = (await audit()).filter(
    (a) => a.action === 'dashboard_trial.moved',
  );
  assert.deepEqual(
    moves.map((a) => a.subject_id),
    [toOld.id, back.id],
  );
  assert.match(moves[0].reason, /"from":"new","to":"old"/);
  assert.ok(!JSON.stringify(moves).toLowerCase().includes('trial.person'));
});

test('two moves at once leave the person listed once', async (t) => {
  const { db, add } = await fresh(t);
  const { id } = await add('old');
  const both = await Promise.all(
    [1, 2].map(() =>
      moveDashboardTrialPerson(db, {
        staffId: STAFF,
        id,
        group: 'new',
        reason: REASON,
      }),
    ),
  );
  assert.equal(both.filter((r) => r.ok).length, 1);
  assert.equal((await listDashboardTrial(db)).length, 1);
});

test('removing ends it at once, keeps the row, is audited, and the address can be added again', async (t) => {
  const { db, rows, add, audit } = await fresh(t);
  const { id } = await add('new');
  const remove = (entry) =>
    removeDashboardTrialPerson(db, {
      staffId: STAFF,
      id: entry,
      reason: 'The trial is finished now',
    });
  assert.equal(await remove(id), true);
  assert.deepEqual(await listDashboardTrial(db), []);
  assert.deepEqual(await dashboardTrialFor(db, PERSON), NOBODY);
  const [kept] = await rows(
    `SELECT removed_by, remove_reason FROM dashboard_trial_people`,
  );
  assert.deepEqual(kept, {
    removed_by: STAFF,
    remove_reason: 'The trial is finished now',
  });
  assert.equal((await audit()).at(-1).action, 'dashboard_trial.removed');
  assert.equal(await remove(id), false, 'already removed');
  assert.equal(await remove('not-a-uuid'), false);
  assert.deepEqual(
    await moveDashboardTrialPerson(db, {
      staffId: STAFF,
      id: 'not-a-uuid',
      group: 'new',
      reason: REASON,
    }),
    { ok: false, reason: 'not_found' },
  );
  assert.equal((await add('old')).ok, true);
});

test('an unverified email is never matched', async (t) => {
  const { db, rows, add } = await fresh(t);
  await add('new');
  await rows(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    PERSON,
  ]);
  assert.deepEqual(await dashboardTrialFor(db, PERSON), NOBODY);
});

test('the trial and the poster’s preview list never read each other', async (t) => {
  const { db, add } = await fresh(t);
  await add('new');
  assert.equal((await dashboardPreviewFor(db, PERSON)).listed, false);
  const other = await fresh(t);
  await addDashboardPreviewEmail(other.db, {
    staffId: STAFF,
    email: EMAIL,
    reason: REASON,
  });
  assert.deepEqual(await dashboardTrialFor(other.db, PERSON), NOBODY);
});

// Migration 0185: what the table itself refuses.
test('the table refuses a third group, capitals, and one address in two live entries', async (t) => {
  const { rows } = await fresh(t);
  const insert = (email, group) =>
    rows(
      `INSERT INTO dashboard_trial_people (id, email, group_name, reason, added_by, added_at)
       VALUES (gen_random_uuid(), $1, $2, 'Written directly', $3, now()) RETURNING use_new, removed_at`,
      [email, group, STAFF],
    );
  assert.deepEqual(await insert('a@example.com', 'new'), [
    { use_new: true, removed_at: null },
  ]);
  await assert.rejects(insert('a@example.com', 'old'), { code: '23505' });
  await assert.rejects(insert('b@example.com', 'both'), { code: '23514' });
  await assert.rejects(insert('B@example.com', 'new'), { code: '23514' });
});

test('the list tells masked addresses apart: the page name, no account, and what each is choosing', async (t) => {
  const { db, rows, add } = await fresh(t);
  const list = async () =>
    Object.fromEntries(
      (await listDashboardTrial(db)).map((one) => [
        one.id,
        [one.email, one.account, one.handle, one.useNew],
      ]),
    );
  const [{ handle }] = await rows(
    `SELECT handle FROM profiles WHERE user_id = $1`,
    [PERSON],
  );
  const mine = await add('new');
  const nobody = await add('new', 'typo.person@example.com');
  const masked = 't•••@example.com';
  assert.deepEqual(await list(), {
    [mine.id]: [masked, true, handle, true],
    [nobody.id]: [masked, false, null, null],
  });
  await setDashboardTrialChoice(db, { userId: PERSON, useNew: false });
  assert.deepEqual((await list())[mine.id], [masked, true, handle, false]);
  // An address nobody has verified is no account: they would see nothing new.
  await rows(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    PERSON,
  ]);
  assert.deepEqual((await list())[mine.id], [masked, false, null, null]);
  assert.ok(!JSON.stringify(await listDashboardTrial(db)).includes('person@'));
});

test('the old group has no choice to show', async (t) => {
  const { db, add } = await fresh(t);
  await add('old');
  assert.equal((await listDashboardTrial(db))[0].useNew, null);
});
