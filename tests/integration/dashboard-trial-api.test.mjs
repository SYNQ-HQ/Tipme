import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { previewServerKey } from '../../packages/domain/dist/index.js';
import {
  dashboardPreviewKey,
  dashboardTrialKey,
  signDashboardPreviewTicket,
} from '../../apps/api/dist/dashboard/dashboard-preview-ticket.js';
import {
  clearOfMinuteEnd,
  AUTH_CODE_SECRET,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// The side-by-side trial of the redesigned dashboard (25 Dec 2026): staff put people in the `new` or
// the `old` group. `new` chooses while dashboard_redesign is off; `old` and everyone else get exactly
// the answer they got before, with no word of a trial.

const REASON = 'Agreed to join the dashboard trial';
const LIST = '/v1/ops/switches/dashboard-trial/people';
const TODAY = { canChoose: false, useNew: false, on: false, ticket: null };
let database;
let stack;
let staff;
let phones = 0;
const phone = () =>
  `+23483${String(process.pid % 10_000).padStart(4, '0')}${String(++phones).padStart(4, '0')}`;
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

const call = (cookie, method, path, body, extra = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie, extra),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** A signed-in person with a verified email nobody else has; `first` is the letter Ops shows. */
async function person(first) {
  const number = phone();
  const session = await signIn(stack.api, number);
  const email = `${first}-${randomUUID().slice(0, 8)}@${randomUUID().slice(0, 8)}.example.com`;
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE phone_e164 = $1`,
    [number, email],
  );
  const [{ id }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    number,
  ]);
  return { ...session, email, id };
}

/** Adds them through Ops, and gives their live entry back. */
async function join(who, group) {
  const added = await call(staff.cookie, 'POST', LIST, {
    email: who.email,
    group,
    reason: REASON,
  });
  assert.equal(added.status, 200, await added.clone().text());
  return entryOf(who, (await added.json()).data);
}
/** Each person's address has its own domain, so the masked one still names them. */
const entryOf = (who, data) =>
  data.dashboardTrial.find((p) => p.email.endsWith(who.email.split('@')[1]));

const mine = async (who) => {
  const response = await call(who.cookie, 'GET', '/v1/me/dashboard-preview');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return (await response.json()).data;
};
const choose = (who, useNew) =>
  call(who.cookie, 'PUT', '/v1/me/dashboard-trial', { useNew });
/** What the web server is told for a ticket, as it asks on each dashboard page load. */
const check = async (ticket) => {
  const response = await fetch(`${stack.api}/v1/dashboard-trial`, {
    headers: ticket ? { 'x-tipme-dashboard-trial': ticket } : {},
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return (await response.json()).data.on;
};

test('staff add, move and remove people, masked, each change audited without the address', async () => {
  const who = await person('l');
  const entry = await join(who, 'old');
  assert.equal(entry.group, 'old');
  assert.match(entry.email, /^l•••@/);

  const read = await call(staff.cookie, 'GET', '/v1/ops/switches');
  const listed = (await read.json()).data;
  assert.ok(listed.dashboardTrial.some((p) => p.id === entry.id));
  assert.ok(!JSON.stringify(listed).includes(who.email));
  assert.ok(
    !listed.dashboardPreview.some((p) => p.id === entry.id),
    'never the poster’s list',
  );

  // Twice (in either group), or not an address: refused on the email field.
  for (const bad of [who.email.toUpperCase(), 'not an address']) {
    const refused = await call(staff.cookie, 'POST', LIST, {
      email: bad,
      group: 'new',
      reason: REASON,
    });
    assert.equal(refused.status, 400, bad);
    assert.deepEqual((await refused.json()).error.fields, ['email']);
  }

  const move = (id, group) =>
    call(staff.cookie, 'POST', `${LIST}/${id}/move`, {
      group,
      reason: 'Moving everyone over after a week',
    });
  const same = await move(entry.id, 'old');
  assert.equal(same.status, 400);
  assert.deepEqual((await same.json()).error.fields, ['group']);
  const moved = await move(entry.id, 'new');
  assert.equal(moved.status, 200, await moved.clone().text());
  const after = entryOf(who, (await moved.json()).data);
  assert.equal(after.group, 'new');
  assert.equal((await move(entry.id, 'new')).status, 404, 'pressed twice');

  const remove = () =>
    call(staff.cookie, 'POST', `${LIST}/${after.id}/remove`, {
      reason: 'The trial is finished now',
    });
  const removed = await remove();
  assert.equal(removed.status, 200);
  assert.equal(entryOf(who, (await removed.json()).data), undefined);
  assert.equal((await remove()).status, 404);

  const audit = await q(
    `SELECT action, permission, reason FROM audit_events
     WHERE subject_id = ANY($1) ORDER BY created_at`,
    [[entry.id, after.id]],
  );
  assert.deepEqual(
    audit.map((a) => [a.action, a.permission]),
    [
      ['dashboard_trial.added', 'switches.manage'],
      ['dashboard_trial.moved', 'switches.manage'],
      ['dashboard_trial.removed', 'switches.manage'],
    ],
  );
  assert.ok(!JSON.stringify(audit).includes(who.email));
});

test('staff without switches.manage cannot add, move or remove, nor can a member', async () => {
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
  const entry = await join(await person('k'), 'old');
  const member = await person('m');
  for (const { cookie } of [other, member])
    for (const [path, body] of [
      [LIST, { email: 'someone@example.com', group: 'new' }],
      [`${LIST}/${entry.id}/move`, { group: 'new' }],
      [`${LIST}/${entry.id}/remove`, {}],
    ]) {
      const refused = await call(cookie, 'POST', path, {
        ...body,
        reason: REASON,
      });
      assert.ok([403, 404].includes(refused.status), `${path}`);
    }
  const [row] = await q(
    `SELECT group_name, removed_at FROM dashboard_trial_people WHERE id = $1`,
    [entry.id],
  );
  assert.deepEqual(row, { group_name: 'old', removed_at: null });
});

test('the new group starts on the new dashboard, and can go back and return', async () => {
  const who = await person('n');
  await join(who, 'new');
  const first = await mine(who);
  // The poster's own answer beside it is as it was.
  assert.deepEqual(
    { ...first, trial: undefined },
    { ...TODAY, trial: undefined },
  );
  assert.equal(first.trial.useNew, true);
  assert.match(first.trial.ticket, /^[A-Za-z0-9_-]{40,300}$/);
  assert.equal(await check(first.trial.ticket), true);

  const off = await choose(who, false);
  assert.equal(off.status, 200);
  assert.deepEqual((await off.json()).data, { useNew: false, ticket: null });
  assert.deepEqual((await mine(who)).trial, { useNew: false, ticket: null });
  assert.equal(
    await check(first.trial.ticket),
    false,
    'the ticket kept before',
  );

  const back = (await (await choose(who, true)).json()).data;
  assert.equal(back.useNew, true);
  assert.equal(await check(back.ticket), true);

  // A write needs the browser's CSRF header, as every other.
  const forged = await fetch(`${stack.api}/v1/me/dashboard-trial`, {
    method: 'PUT',
    headers: { cookie: who.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ useNew: false }),
  });
  assert.equal(forged.status, 403);
});

test('the old group and people not listed get the same answer as before, with no trial in it', async () => {
  const old = await person('o');
  await join(old, 'old');
  const nobody = await person('u');
  for (const who of [old, nobody]) {
    assert.deepEqual(await mine(who), TODAY);
    assert.equal((await choose(who, true)).status, 404);
    assert.deepEqual(await mine(who), TODAY);
  }
});

test('it works the same with the poster on, and never changes the poster’s own answer', async () => {
  const who = await person('p');
  await join(who, 'new');
  const old = await person('q');
  await join(old, 'old');
  await setSwitch(database.pool, 'dashboard_poster', true);
  const answer = await mine(who);
  assert.equal(answer.on, true);
  assert.equal(answer.canChoose, false);
  assert.equal(answer.ticket, null);
  assert.equal(answer.trial.useNew, true);
  assert.equal(await check(answer.trial.ticket), true);
  assert.equal((await choose(who, false)).status, 200);
  assert.equal((await mine(who)).trial.useNew, false);
  assert.equal((await mine(old)).trial, undefined);
});

test('with dashboard_redesign on for everyone the choice is gone', async () => {
  const who = await person('g');
  await join(who, 'new');
  await setSwitch(database.pool, 'dashboard_redesign', true);
  assert.deepEqual(await mine(who), TODAY);
  assert.equal((await choose(who, false)).status, 404);
  await setSwitch(database.pool, 'dashboard_redesign', false);
  assert.equal((await mine(who)).trial.useNew, true, 'and back when it is off');
});

test('someone moved or removed is on today’s dashboard from the next load', async () => {
  const who = await person('r');
  const entry = await join(who, 'new');
  const { ticket } = (await mine(who)).trial;
  assert.equal(await check(ticket), true);
  const moved = await call(staff.cookie, 'POST', `${LIST}/${entry.id}/move`, {
    group: 'old',
    reason: 'They asked for the old dashboard',
  });
  assert.equal(await check(ticket), false);
  assert.deepEqual(await mine(who), TODAY);

  const now = entryOf(who, (await moved.json()).data);
  const back = await call(staff.cookie, 'POST', `${LIST}/${now.id}/move`, {
    group: 'new',
    reason: 'They want the new one after all',
  });
  assert.equal(await check(ticket), false, 'a ticket from before the moves');
  const fresh = (await mine(who)).trial.ticket;
  assert.equal(await check(fresh), true);
  await call(
    staff.cookie,
    'POST',
    `${LIST}/${entryOf(who, (await back.json()).data).id}/remove`,
    { reason: 'The trial is finished now' },
  );
  assert.equal(await check(fresh), false);
  assert.deepEqual(await mine(who), TODAY);
});

test('a missing, altered, expired or poster ticket is today’s dashboard', async () => {
  const who = await person('t');
  const entry = await join(who, 'new');
  const { ticket } = (await mine(who)).trial;
  // Inside the seal, not its last character: that one carries bits nothing reads.
  const flipped = ticket.at(-6) === 'A' ? 'B' : 'A';
  for (const bad of [
    undefined,
    'forged',
    `${ticket.slice(0, 20)}${ticket[20] === 'A' ? 'B' : 'A'}${ticket.slice(21)}`,
    `${ticket.slice(0, -6)}${flipped}${ticket.slice(-5)}`,
  ])
    assert.equal(await check(bad), false, String(bad));
  const day = 86_400_000;
  const facts = { entryId: entry.id, userId: who.id };
  const sealed = (key, age) =>
    signDashboardPreviewTicket(key(AUTH_CODE_SECRET), {
      ...facts,
      issuedAt: Date.now() - age,
    });
  assert.equal(await check(sealed(dashboardTrialKey, 29 * day)), true);
  assert.equal(await check(sealed(dashboardTrialKey, 31 * day)), false);
  assert.equal(await check(sealed(dashboardPreviewKey, 0)), false);
  // Nor does a trial ticket open the poster, whose cookie public pages read.
  const poster = await fetch(`${stack.api}/v1/dashboard-preview`, {
    headers: { 'x-tipme-dashboard-preview': ticket },
  });
  assert.equal((await poster.json()).data.on, false);
});

test('/health/release says nothing of a trial, and both redesign switches stay off for everyone', async () => {
  await join(await person('h'), 'new');
  const release = await (await fetch(`${stack.api}/health/release`)).json();
  assert.equal(release.data.dashboardRedesign, false);
  assert.equal(release.data.publicRedesign, false);
  assert.ok(!/trial|example\.com/i.test(JSON.stringify(release)));
});

test('during a trial the withdrawal PIN and Business Free’s limits still can’t be turned on', async () => {
  await join(await person('w'), 'new');
  for (const key of ['withdrawal_pin', 'business_free_limits']) {
    const refused = await call(
      staff.cookie,
      'POST',
      `/v1/ops/switches/${key}`,
      { on: true, reason: REASON },
    );
    assert.equal(refused.status, 409, key);
    assert.equal(
      (await refused.json()).error.code,
      'SWITCH_NEEDS_ANOTHER_ON',
      key,
    );
    assert.equal(await ops.featureOn(database.db, key), false, key);
  }
});

test('the web server’s check is rate-limited, and behind the preview gate needs its key', async () => {
  const PASSWORD = 'staging-preview-password-for-tests-only!';
  const gated = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: 'https://staging.example.test',
      DEPLOYMENT_MODE: 'preview',
      PREVIEW_PASSWORD: PASSWORD,
      PREVIEW_COOKIE_DOMAIN: 'staging.example.test',
      RATE_LIMIT_DASHBOARD_TRIAL_PER_MIN: '3',
    },
  });
  try {
    const deadline = Date.now() + 10_000;
    while (
      Date.now() < deadline &&
      (await fetch(`${gated.api}/health/ready`)).status !== 200
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    await clearOfMinuteEnd();
    const ask = async (headers) =>
      (
        await fetch(`${gated.api}/v1/dashboard-trial`, {
          headers: { 'x-tipme-dashboard-trial': 'forged', ...headers },
        })
      ).status;
    assert.equal(await ask({}), 401);
    const key = { 'x-tipme-preview-key': previewServerKey(PASSWORD) };
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push(await ask(key));
    assert.deepEqual(statuses, [200, 200, 200, 429]);
  } finally {
    await gated.stop();
  }
});
