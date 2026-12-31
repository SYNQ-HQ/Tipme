import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// The dashboard trial's two cards over the API (owner, 25 Dec 2026): which card a person is told of,
// what they send, what staff read, and that nobody outside the trial ever hears of it.

const REASON = 'Agreed to join the dashboard trial';
const LIST = '/v1/ops/switches/dashboard-trial/people';
const FEEDBACK = '/v1/ops/switches/dashboard-trial/feedback';
const ANSWERS = '/v1/me/dashboard-trial/answers';
const NOT_NOW = '/v1/me/dashboard-trial/not-now';
const SHOWN = '/v1/me/dashboard-trial/shown';
const SECRET_WORDS = 'my bank is 0123456789 quux';
const THREE = {
  card: 'three',
  dashboard: 'new',
  ease: 'hard',
  hard: ['add_bank', 'find_tip'],
  comment: SECRET_WORDS,
};
let database;
let stack;
let staff;
let phones = 0;
const phone = () =>
  `+23484${String(process.pid % 10_000).padStart(4, '0')}${String(++phones).padStart(4, '0')}`;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
  staff = await opsSignIn(stack.api, database.db, phone());
});
beforeEach(async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  await setSwitch(database.pool, 'dashboard_redesign', false);
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const call = (cookie, method, path, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Someone with a verified email, in a group when one is named, who joined `days` ago. */
async function person(first, group, days = 0) {
  const number = phone();
  const session = await signIn(stack.api, number);
  const email = `${first}-${randomUUID().slice(0, 8)}@${randomUUID().slice(0, 8)}.example.com`;
  const [{ id }] = await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE phone_e164 = $1 RETURNING id`,
    [number, email],
  );
  const who = { ...session, email, id };
  if (group) {
    const added = await call(staff.cookie, 'POST', LIST, {
      email,
      group,
      reason: REASON,
    });
    assert.equal(added.status, 200, await added.clone().text());
    if (days)
      await q(
        `UPDATE dashboard_trial_people
            SET added_at = now() - make_interval(days => $2),
                first_used_at = now() - make_interval(days => $2)
          WHERE email = $1`,
        [email, days],
      );
  }
  return who;
}
const told = async (who) =>
  (await (await call(who.cookie, 'GET', '/v1/me/dashboard-preview')).json())
    .data;
const feedback = async () =>
  (await (await call(staff.cookie, 'GET', FEEDBACK)).json()).data;

test('nobody outside the trial is told of a card, or can send or put one away', async () => {
  const who = await person('u');
  assert.ok(!('feedback' in (await told(who))));
  assert.equal((await call(who.cookie, 'POST', ANSWERS, THREE)).status, 404);
  assert.equal(
    (await call(who.cookie, 'POST', NOT_NOW, { card: 'three' })).status,
    404,
  );
  assert.equal(
    (await call(who.cookie, 'POST', SHOWN, { card: 'three' })).status,
    404,
  );
  for (const [path, body] of [
    [ANSWERS, THREE],
    [NOT_NOW, { card: 'three' }],
    [SHOWN, { card: 'three' }],
  ]) {
    const signedOut = await fetch(`${stack.api}${path}`, {
      method: 'POST',
      headers: browserHeaders(''),
      body: JSON.stringify(body),
    });
    assert.equal(signedOut.status, 401, path);
    const forged = await fetch(`${stack.api}${path}`, {
      method: 'POST',
      headers: { cookie: who.cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(forged.status, 403, `${path} without the CSRF header`);
  }
});

test('the phone app asks the listed only, from the day after it was first opened, and staff read it apart', async () => {
  const APP = '/v1/me/dashboard-trial/app';
  const app = async (who) => {
    const answer = await call(who.cookie, 'GET', APP);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'private, no-store');
    return (await answer.json()).data;
  };
  assert.equal((await fetch(`${stack.api}${APP}`)).status, 401);
  assert.deepEqual(await app(await person('out')), { ask: false });
  const who = await person('app', 'old');
  assert.deepEqual(await app(who), { ask: false });
  await q(
    `UPDATE dashboard_trial_people
        SET first_app_at = now() - make_interval(days => 2) WHERE email = $1`,
    [who.email],
  );
  assert.deepEqual(await app(who), { ask: true });
  await setSwitch(database.pool, 'dashboard_redesign', true);
  assert.deepEqual(await app(who), { ask: false }, 'the trial is over');
  await setSwitch(database.pool, 'dashboard_redesign', false);
  const before = (await feedback()).app.ease.hard;
  const sent = await call(who.cookie, 'POST', ANSWERS, {
    ...THREE,
    dashboard: 'app',
  });
  assert.equal(sent.status, 200);
  assert.deepEqual(await app(who), { ask: false });
  assert.equal((await feedback()).app.ease.hard, before + 1);
});

test('both groups get the first card from their second day, poster on or off', async () => {
  for (const group of ['new', 'old']) {
    const today = await person('a', group);
    assert.ok(!('feedback' in (await told(today))), 'first load');
    assert.ok(!('feedback' in (await told(today))), 'still the first day');
    const yesterday = await person('b', group, 1);
    assert.equal((await told(yesterday)).feedback, 'three');
    await setSwitch(database.pool, 'dashboard_poster', true);
    assert.equal((await told(yesterday)).feedback, 'three');
    await setSwitch(database.pool, 'dashboard_poster', false);
  }
  // The trial over: everyone has the new one, and nobody is asked.
  const who = await person('c', 'new', 1);
  await setSwitch(database.pool, 'dashboard_redesign', true);
  assert.ok(!('feedback' in (await told(who))));
});

test('a week into the new group it is the last question; the old group never gets it', async () => {
  const who = await person('d', 'new', 7);
  assert.equal((await told(who)).feedback, 'three', 'one card at a time');
  await call(who.cookie, 'POST', NOT_NOW, { card: 'three' });
  assert.equal((await told(who)).feedback, 'easier');
  const old = await person('e', 'old', 30);
  assert.equal((await told(old)).feedback, 'three');
  const last = {
    card: 'easier',
    dashboard: 'new',
    easier: 'new',
    comment: null,
  };
  assert.equal((await call(old.cookie, 'POST', ANSWERS, last)).status, 404);
  const sent = await call(who.cookie, 'POST', ANSWERS, last);
  assert.equal(sent.status, 200);
  assert.equal(sent.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await sent.json()).data, { saved: true });
  assert.ok(!('feedback' in (await told(who))), 'and nothing after it');
});

test('"Not now" and sending each put the card away; sending twice keeps one', async () => {
  const later = await person('f', 'old', 1);
  assert.equal(
    (await call(later.cookie, 'POST', NOT_NOW, { card: 'three' })).status,
    200,
  );
  assert.ok(!('feedback' in (await told(later))));

  const who = await person('g', 'new', 1);
  const all = await Promise.all(
    [1, 2, 3].map(() => call(who.cookie, 'POST', ANSWERS, THREE)),
  );
  assert.deepEqual(
    all.map((r) => r.status),
    [200, 200, 200],
  );
  assert.ok(!('feedback' in (await told(who))));
  const rows = await q(
    `SELECT dashboard, group_name FROM dashboard_trial_answers WHERE user_id = $1`,
    [who.id],
  );
  assert.deepEqual(rows, [{ dashboard: 'new', group_name: 'new' }]);
});

test('a card seen on Home counts as asked, and stays until it is put away', async () => {
  const was = await feedback();
  const who = await person('s', 'old', 1);
  for (let i = 0; i < 2; i += 1)
    assert.equal(
      (await call(who.cookie, 'POST', SHOWN, { card: 'three' })).status,
      200,
    );
  assert.equal((await told(who)).feedback, 'three');
  const now = await feedback();
  assert.equal(
    now.dashboards[1].group.notAnswered,
    was.dashboards[1].group.notAnswered + 1,
  );
});

test('an answer that can’t be read is refused without repeating it', async () => {
  const who = await person('h', 'new', 1);
  for (const bad of [
    { ...THREE, ease: undefined },
    { ...THREE, hard: ['nothing', 'withdraw'] },
    { ...THREE, comment: SECRET_WORDS.repeat(40) },
  ]) {
    const refused = await call(who.cookie, 'POST', ANSWERS, bad);
    assert.equal(refused.status, 400);
    assert.ok(!(await refused.text()).includes('quux'));
  }
  assert.equal((await told(who)).feedback, 'three', 'still there to answer');
});

test('staff with switches.manage read the counts and comments, masked; nobody else can', async () => {
  const was = await feedback();
  const who = await person('j', 'new', 1);
  await call(who.cookie, 'POST', ANSWERS, THREE);
  const response = await call(staff.cookie, 'GET', FEEDBACK);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.dashboards[0].ease.hard, was.dashboards[0].ease.hard + 1);
  assert.equal(
    data.dashboards[0].hard.find_tip,
    was.dashboards[0].hard.find_tip + 1,
  );
  assert.equal(data.easier.people, was.easier.people + 1);
  assert.equal(data.easier.notAsked, was.easier.notAsked + 1);
  assert.equal(data.easier.notAnswered, was.easier.notAnswered);
  assert.equal(
    data.dashboards[0].group.answered,
    was.dashboards[0].group.answered + 1,
  );
  assert.equal(data.comments[0].comment, SECRET_WORDS);
  assert.match(data.comments[0].email, /^j•••@/);
  assert.ok(!JSON.stringify(data).includes(who.email));

  const number = phone();
  const other = await opsSignIn(stack.api, database.db, number);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'switches.manage'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, number],
  );
  for (const { cookie } of [other, who]) {
    const refused = await call(cookie, 'GET', FEEDBACK);
    assert.ok([403, 404].includes(refused.status));
    assert.ok(!(await refused.text()).includes('quux'));
  }
});

test('their words are nowhere but the answer: no log line, no audit record', async () => {
  assert.ok(stack.logs.length > 0);
  assert.ok(!JSON.stringify(stack.logs).includes('quux'), 'the API’s log');
  const audit = await q(`SELECT * FROM audit_events`);
  assert.ok(!JSON.stringify(audit).includes('quux'));
});
