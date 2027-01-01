import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  approveBusinessName,
  askBusinessName,
  businessBankBlock,
  businessNameState,
  cancelBusinessName,
  mailSealing,
  opsBusinessDetail,
  publicBusiness,
  refuseBusinessName,
  resolveIssue,
  setBusinessBank,
} from '../../dist/index.js';
import { seedBusiness, seedManager } from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Business Pro's new names (ADR-0030): staff check each one before customers see it, three a year.

const STAFF = '00000000-0000-7000-8000-00000000f00d';
const sealing = mailSealing(Buffer.alloc(32, 7));
const REASON = 'Checked the sign outside and its CAC name.';
const code = (wanted) => (error) => error.code === wanted;

async function fresh(t, { plan = 'pro', ...business } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (sql, params) =>
    database.pool.query(sql, params).then(({ rows }) => rows);
  const [owner, second] = (
    await q('SELECT user_id AS id FROM profiles ORDER BY handle LIMIT 2')
  ).map(({ id }) => id);
  const [manager, stranger] = [randomUUID(), randomUUID()];
  await q('INSERT INTO users (id) VALUES ($1), ($2)', [manager, stranger]);
  await q(
    `UPDATE users SET email = 'owner-' || right(id::text, 4) || '@example.com', email_verified_at = now()
      WHERE id = ANY($1)`,
    [[owner, second, manager]],
  );
  const { businessId, slug, locations } = await seedBusiness(database, {
    owner,
    name: 'Mama Put',
    ...business,
  });
  await seedManager(database, { businessId, userId: second });
  await seedManager(database, {
    businessId,
    userId: manager,
    locationId: locations[0].id,
  });
  const setPlan = (next) =>
    q('UPDATE businesses SET plan = $2 WHERE id = $1', [businessId, next]);
  await setPlan(plan);
  const { db } = database;
  const ask = (name, { userId = owner, now = new Date() } = {}) =>
    askBusinessName(db, { userId, businessId, name, now });
  const approve = (changeId, now = new Date()) =>
    db.transaction((tx) =>
      approveBusinessName(tx, {
        businessId,
        changeId,
        staffUserId: STAFF,
        reason: REASON,
        now,
        sealing,
      }),
    );
  const refuse = (changeId, now = new Date()) =>
    refuseBusinessName(db, {
      businessId,
      changeId,
      refusal: 'other_business',
      staffUserId: STAFF,
      reason: REASON,
      now,
      sealing,
    });
  return {
    db,
    pool: database.pool,
    q,
    businessId,
    slug,
    owner,
    second,
    manager,
    stranger,
    setPlan,
    ask,
    approve,
    refuse,
    state: (now = new Date()) => businessNameState(db, businessId, now),
    shown: async () => (await publicBusiness(db, slug)).business.name,
    openIssues: () =>
      q(
        `SELECT id, subject FROM issues WHERE kind = 'business_rename' AND status = 'open'`,
      ),
  };
}

test('a new name waits for staff, and customers see the old one until then', async (t) => {
  const s = await fresh(t);
  assert.deepEqual(await s.state(), {
    left: 3,
    nextOn: null,
    waiting: null,
    refused: null,
    bankChecked: false,
  });
  const { waiting, left } = await s.ask('Mama Put Kitchen');
  assert.equal(waiting.name, 'Mama Put Kitchen');
  assert.equal(left, 3);
  assert.equal(await s.shown(), 'Mama Put');
  const [issue, ...more] = await s.openIssues();
  assert.deepEqual(more, []);
  assert.equal(issue.subject.businessId, s.businessId);
  assert.equal(issue.subject.userId, s.owner);
  // Ids only: the name is read from the business.
  assert.doesNotMatch(JSON.stringify(issue.subject), /Mama/);
  // One at a time, whoever asks.
  await assert.rejects(
    s.ask('Mama Put Grill', { userId: s.second }),
    code('BUSINESS_NAME_WAITING'),
  );
  // Closing the issue by hand would leave the name waiting with nobody told.
  await assert.rejects(
    resolveIssue(s.db, {
      issueId: issue.id,
      staffUserId: STAFF,
      reason: REASON,
    }),
    (error) => error.detail === 'use_business_name_decide',
  );

  // Another owner can take it back. Doing it twice changes nothing.
  for (const userId of [s.second, s.owner])
    assert.equal(
      (
        await cancelBusinessName(s.db, {
          userId,
          businessId: s.businessId,
          changeId: waiting.id,
        })
      ).waiting,
      null,
    );
  assert.deepEqual(await s.openIssues(), []);
  assert.equal((await s.state()).left, 3);
  await assert.rejects(s.approve(waiting.id), code('INVALID_INPUT'));
  assert.deepEqual(
    (
      await s.q(
        `SELECT action FROM audit_events WHERE subject_id = $1 ORDER BY seq`,
        [s.businessId],
      )
    ).map(({ action }) => action),
    ['business.name_asked', 'business.name_cancelled'],
  );
});

test('only an owner of a verified business on Business Pro asks, for another name', async (t) => {
  const s = await fresh(t);
  await assert.rejects(
    s.ask('Mama Put Kitchen', { userId: s.manager }),
    code('OWNER_REQUIRED'),
  );
  await assert.rejects(
    s.ask('Mama Put Kitchen', { userId: s.stranger }),
    code('NOT_A_MANAGER'),
  );
  await assert.rejects(s.ask('Mama Put'), code('INVALID_INPUT'));
  await s.setPlan('free');
  await assert.rejects(
    s.ask('Mama Put Kitchen'),
    code('BUSINESS_PRO_REQUIRED'),
  );
  await s.setPlan('pro');
  await s.q(
    `UPDATE businesses SET status = 'pending', verified_at = NULL, verified_by = NULL WHERE id = $1`,
    [s.businessId],
  );
  await assert.rejects(
    s.ask('Mama Put Kitchen'),
    code('BUSINESS_NOT_VERIFIED'),
  );
  assert.deepEqual(await s.openIssues(), []);
});

test('approved: the name changes, the address doesn’t, and every owner is told', async (t) => {
  const s = await fresh(t);
  const other = await seedBusiness(s, {
    owner: s.stranger,
    name: 'MAMA-PUT kitchen',
  });
  const { waiting } = await s.ask('Mama Put Kitchen');
  const staffSee = (await opsBusinessDetail(s.db, s.businessId)).nameChange;
  assert.equal(staffSee.name, 'Mama Put Kitchen');
  // Another business already called this is beside it, however it is written.
  assert.deepEqual(staffSee.sameName, [
    { id: other.businessId, name: 'MAMA-PUT kitchen', slug: other.slug },
  ]);

  // A plan that ends while it waits doesn't lose it.
  await s.setPlan('free');
  assert.deepEqual(await s.approve(waiting.id), { slug: s.slug });
  assert.equal(await s.shown(), 'Mama Put Kitchen');
  assert.deepEqual(await s.openIssues(), []);
  const { left, waiting: none } = await s.state();
  assert.equal(left, 2);
  assert.equal(none, null);
  assert.equal((await opsBusinessDetail(s.db, s.businessId)).nameChange, null);

  const told = await s.q(
    `SELECT user_id, title, body FROM notifications WHERE kind = 'business_name_approved'`,
  );
  assert.deepEqual(
    told.map((row) => row.user_id).sort(),
    [s.owner, s.second].sort(),
  );
  assert.equal(told[0].title, 'Your business is now called Mama Put Kitchen');
  assert.doesNotMatch(told[0].body, /bank/);
  assert.equal(
    (
      await s.q(
        `SELECT 1 FROM mail_messages WHERE type = 'business_name_decided'`,
      )
    ).length,
    2,
  );
  // Decided once.
  await assert.rejects(s.approve(waiting.id), code('INVALID_INPUT'));
  const [audit] = await s.q(
    `SELECT permission, reason FROM audit_events WHERE action = 'business.name_changed'`,
  );
  assert.equal(audit.permission, 'businesses.manage');
  assert.match(audit.reason, /Checked the sign outside/);
});

test('refused: the owners read why, it costs no change, and they can try another', async (t) => {
  const s = await fresh(t);
  const now = new Date();
  const { waiting } = await s.ask('Mama Put Hilton', { now });
  await s.refuse(waiting.id, now);
  assert.equal(await s.shown(), 'Mama Put');
  assert.deepEqual(await s.openIssues(), []);
  const after = await s.state(now);
  assert.equal(after.left, 3);
  assert.deepEqual(after.refused, {
    name: 'Mama Put Hilton',
    refusal: 'other_business',
  });
  const told = await s.q(
    `SELECT title, body FROM notifications WHERE kind = 'business_name_refused'`,
  );
  assert.equal(told.length, 2);
  assert.match(told[0].body, /^It looks like another business’s name\./);
  // Staff's own words stay in the audit log.
  assert.doesNotMatch(told[0].body, /CAC/);
  // Said for 30 days, or until the next one is sent.
  const later = new Date(now.getTime() + 31 * 86_400_000);
  assert.equal((await s.state(later)).refused, null);
  assert.equal((await s.ask('Mama Put Grill')).refused, null);
  await assert.rejects(s.refuse(waiting.id), code('INVALID_INPUT'));
});

test('three in any 12 months, then the day the next one opens', async (t) => {
  const s = await fresh(t);
  const day = (text) => new Date(`${text}T09:00:00Z`);
  for (const [name, at] of [
    ['One', '2026-05-14'],
    ['Two', '2026-08-01'],
    ['Three', '2026-12-20'],
  ]) {
    const { waiting } = await s.ask(name, { now: day(at) });
    await s.approve(waiting.id, day(at));
  }
  const now = day('2027-01-02');
  const used = await s.state(now);
  assert.equal(used.left, 0);
  assert.equal(used.nextOn, '2027-05-13T23:00:00.000Z');
  await assert.rejects(s.ask('Four', { now }), code('BUSINESS_NAME_LIMIT'));
  assert.equal(
    (await s.ask('Four', { now: day('2027-05-14') })).waiting.name,
    'Four',
  );
});

test('two owners asking at the same moment: one waits', async (t) => {
  const s = await fresh(t);
  const answers = await Promise.allSettled([
    s.ask('Mama Put Kitchen'),
    s.ask('Mama Put Grill', { userId: s.second }),
  ]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [
    'fulfilled',
    'rejected',
  ]);
  assert.equal((await s.openIssues()).length, 1);
});

test('a bank checked against the old name is added again, and the owners are told so', async (t) => {
  const s = await fresh(t);
  await setBusinessBank(s.db, {
    businessId: s.businessId,
    userId: s.owner,
    provider: 'mock',
    destinationRef: 'dest_one',
    bankCode: '058',
    bankName: 'GTBank',
    last4: '1234',
    status: 'usable',
    bankAccountName: 'MAMA PUT',
    changeId: randomUUID(),
    sealing,
  });
  assert.equal((await s.state()).bankChecked, true);
  const block = () =>
    businessBankBlock(s.db, {
      businessId: s.businessId,
      provider: 'mock',
      now: new Date(),
    });
  const change = async (name) => {
    const { waiting } = await s.ask(name);
    await s.approve(waiting.id);
    return s.q(
      `SELECT body FROM notifications WHERE title = $1 AND user_id = $2`,
      [`Your business is now called ${name}`, s.owner],
    );
  };
  // The same words, so the same bank stands.
  assert.doesNotMatch((await change('MAMA PUT'))[0].body, /bank/);
  assert.equal(await block(), null);
  // The money rule is today's: a renamed business's bank is checked again before money leaves.
  assert.match(
    (await change('Iya Basira'))[0].body,
    /Add your bank account again before you withdraw/,
  );
  assert.equal((await block()).reason, 'name_changed');
});
