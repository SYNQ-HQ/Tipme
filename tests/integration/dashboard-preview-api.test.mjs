import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { previewServerKey } from '../../packages/domain/dist/index.js';
import {
  dashboardPreviewKey,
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

// Preview emails for the new dashboard (owner, 13 Dec 2026): staff list emails on the
// dashboard_poster switch; a listed person flips between the new dashboard and today's while the
// switch is off; the web server asks with a signed ticket from its own cookie. /health/release keeps
// only the switch.

const REASON = 'Testing the new dashboard on staging';
const LIST = '/v1/ops/switches/dashboard-preview/emails';
let database;
let stack;
let phones = 0;
const phone = () =>
  `+23482${String(process.pid % 10_000).padStart(4, '0')}${String(++phones).padStart(4, '0')}`;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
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

/** A signed-in person whose verified sign-in email is `email`. */
async function person(email) {
  const number = phone();
  const session = await signIn(stack.api, number);
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE phone_e164 = $1`,
    [number, email],
  );
  return session;
}

const mine = async (session) => {
  const response = await call(
    session.cookie,
    'GET',
    '/v1/me/dashboard-preview',
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return (await response.json()).data;
};

/** What the web server is told for a ticket, as it asks on each dashboard page load. */
const check = async (ticket) => {
  const response = await fetch(`${stack.api}/v1/dashboard-preview`, {
    headers: ticket ? { 'x-tipme-dashboard-preview': ticket } : {},
  });
  assert.equal(response.status, 200);
  return (await response.json()).data.on;
};

test('staff add and remove preview emails on the switches page, masked and audited', async () => {
  const staff = await opsSignIn(stack.api, database.db, phone());
  const email = `list-${randomUUID().slice(0, 8)}@example.com`;
  const added = await call(staff.cookie, 'POST', LIST, {
    email,
    reason: REASON,
  });
  assert.equal(added.status, 200);
  const body = (await added.json()).data;
  const entry = body.dashboardPreview.find(
    (e) => e.email === `l•••@example.com`,
  );
  assert.ok(entry, 'listed, masked');
  assert.ok(!JSON.stringify(body).includes(email), 'never the whole address');
  // The switches list reads it too.
  const read = (
    await (await call(staff.cookie, 'GET', '/v1/ops/switches')).json()
  ).data;
  assert.ok(read.dashboardPreview.some((e) => e.id === entry.id));

  // Twice, or not an address: refused on the email field.
  for (const bad of [email.toUpperCase(), 'not an address']) {
    const refused = await call(staff.cookie, 'POST', LIST, {
      email: bad,
      reason: REASON,
    });
    assert.equal(refused.status, 400, bad);
    assert.deepEqual((await refused.json()).error.fields, ['email']);
  }

  const removed = await call(
    staff.cookie,
    'POST',
    `${LIST}/${entry.id}/remove`,
    {
      reason: 'The staging test is finished now',
    },
  );
  assert.equal(removed.status, 200);
  assert.ok(
    !(await removed.json()).data.dashboardPreview.some(
      (e) => e.id === entry.id,
    ),
  );
  const again = await call(staff.cookie, 'POST', `${LIST}/${entry.id}/remove`, {
    reason: 'The staging test is finished now',
  });
  assert.equal(again.status, 404);

  const audit = await q(
    `SELECT action, permission FROM audit_events WHERE subject_id = $1 ORDER BY created_at`,
    [entry.id],
  );
  assert.deepEqual(audit, [
    { action: 'dashboard_preview.email_added', permission: 'switches.manage' },
    {
      action: 'dashboard_preview.email_removed',
      permission: 'switches.manage',
    },
  ]);
});

test('staff without switches.manage cannot change the list', async () => {
  const number = phone();
  const staff = await opsSignIn(stack.api, database.db, number);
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
  const add = await call(staff.cookie, 'POST', LIST, {
    email: 'someone@example.com',
    reason: REASON,
  });
  assert.equal(add.status, 403);
  const remove = await call(
    staff.cookie,
    'POST',
    `${LIST}/${randomUUID()}/remove`,
    {
      reason: REASON,
    },
  );
  assert.equal(remove.status, 403);
});

test('switch off: a listed person sees the new dashboard by default and can switch both ways', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const email = `p-${randomUUID().slice(0, 8)}@example.com`;
  const session = await person(email);
  // Not listed yet: today's dashboard, no toggle, no ticket.
  assert.deepEqual(await mine(session), {
    canChoose: false,
    useNew: false,
    on: false,
    ticket: null,
  });
  const notListed = await call(
    session.cookie,
    'PUT',
    '/v1/me/dashboard-preview',
    {
      useNew: true,
    },
  );
  assert.equal(notListed.status, 404);

  const staff = await opsSignIn(stack.api, database.db, phone());
  await call(staff.cookie, 'POST', LIST, { email, reason: REASON });

  const listed = await mine(session);
  assert.equal(listed.canChoose, true);
  assert.equal(listed.useNew, true);
  assert.equal(listed.on, true);
  // Opaque: one sealed token, no readable id.
  assert.match(listed.ticket, /^[A-Za-z0-9_-]{40,300}$/);
  assert.equal(await check(listed.ticket), true);

  const off = await call(session.cookie, 'PUT', '/v1/me/dashboard-preview', {
    useNew: false,
  });
  assert.equal(off.status, 200);
  assert.deepEqual((await off.json()).data, {
    canChoose: true,
    useNew: false,
    on: false,
    ticket: null,
  });
  // A ticket kept from before now says today's dashboard.
  assert.equal(await check(listed.ticket), false);

  const on = await call(session.cookie, 'PUT', '/v1/me/dashboard-preview', {
    useNew: true,
  });
  const back = (await on.json()).data;
  assert.equal(back.on, true);
  assert.equal(await check(back.ticket), true);

  // A write needs the browser's CSRF header, as every other.
  const forged = await fetch(`${stack.api}/v1/me/dashboard-preview`, {
    method: 'PUT',
    headers: { cookie: session.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ useNew: false }),
  });
  assert.equal(forged.status, 403);
});

test('removing the email ends the preview on the next check', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const email = `r-${randomUUID().slice(0, 8)}@example.com`;
  const session = await person(email);
  const staff = await opsSignIn(stack.api, database.db, phone());
  const added = (
    await (
      await call(staff.cookie, 'POST', LIST, { email, reason: REASON })
    ).json()
  ).data.dashboardPreview.find((e) => e.email === 'r•••@example.com');
  const { ticket } = await mine(session);
  assert.equal(await check(ticket), true);
  await call(staff.cookie, 'POST', `${LIST}/${added.id}/remove`, {
    reason: 'The staging test is finished now',
  });
  assert.equal(await check(ticket), false);
  assert.deepEqual(await mine(session), {
    canChoose: false,
    useNew: false,
    on: false,
    ticket: null,
  });
});

test('switch on: everyone sees the new dashboard and nobody is offered the toggle', async () => {
  const email = `g-${randomUUID().slice(0, 8)}@example.com`;
  const listed = await person(email);
  const other = await person(`o-${randomUUID().slice(0, 8)}@example.com`);
  const staff = await opsSignIn(stack.api, database.db, phone());
  await call(staff.cookie, 'POST', LIST, { email, reason: REASON });
  await setSwitch(database.pool, 'dashboard_poster', true);
  try {
    for (const session of [listed, other]) {
      const answer = await mine(session);
      assert.equal(answer.on, true);
      assert.equal(answer.canChoose, false);
      assert.equal(answer.ticket, null);
    }
  } finally {
    await setSwitch(database.pool, 'dashboard_poster', false);
  }
});

test('a missing, forged or signed-out ticket is today’s dashboard; /health/release never carries the list', async () => {
  assert.equal(await check(undefined), false);
  assert.equal(await check('forged.ticket'), false);
  const body = Buffer.from(randomUUID()).toString('base64url');
  assert.equal(await check(`${body}.AAAA`), false);
  const signedOut = await fetch(`${stack.api}/v1/me/dashboard-preview`);
  assert.equal(signedOut.status, 401);

  const release = await (await fetch(`${stack.api}/health/release`)).json();
  assert.equal(typeof release.data.dashboardPoster, 'boolean');
  const text = JSON.stringify(release);
  assert.ok(!/@example\.com|preview/i.test(text), 'no list on the public read');
});

/** Lists an email through Ops and returns the live entry for its masked form. */
async function listThroughOps(email, masked) {
  const staff = await opsSignIn(stack.api, database.db, phone());
  const answer = await call(staff.cookie, 'POST', LIST, {
    email,
    reason: REASON,
  });
  assert.equal(answer.status, 200);
  const entry = (await answer.json()).data.dashboardPreview.find(
    (e) => e.email === masked,
  );
  assert.ok(entry, `listed as ${masked}`);
  return { staff, entry };
}

test('a listed person who chose today’s dashboard is false on the public route, with a valid ticket', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const email = `c-${randomUUID().slice(0, 8)}@example.com`;
  const session = await person(email);
  await listThroughOps(email, 'c•••@example.com');
  const { ticket } = await mine(session);
  assert.equal(await check(ticket), true);
  const off = await call(session.cookie, 'PUT', '/v1/me/dashboard-preview', {
    useNew: false,
  });
  assert.equal(off.status, 200);
  // The same, still unexpired ticket: the choice decides, read now.
  assert.equal(await check(ticket), false);
});

test('an email typed with capitals and spaces matches the verified account end to end', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const id = randomUUID().slice(0, 8);
  const session = await person(`mixed.${id}@example.com`);
  await listThroughOps(`  Mixed.${id}@Example.COM `, 'm•••@example.com');
  const answer = await mine(session);
  assert.equal(answer.canChoose, true);
  assert.equal(answer.on, true);
  assert.equal(await check(answer.ticket), true);
});

test('removing and re-adding an email ends every ticket issued before', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const email = `a-${randomUUID().slice(0, 8)}@example.com`;
  const session = await person(email);
  const { staff, entry } = await listThroughOps(email, 'a•••@example.com');
  const old = (await mine(session)).ticket;
  assert.equal(await check(old), true);
  await call(staff.cookie, 'POST', `${LIST}/${entry.id}/remove`, {
    reason: 'The staging test is finished now',
  });
  await call(staff.cookie, 'POST', LIST, { email, reason: REASON });
  // Listed again: the old ticket stays dead, a new visit's ticket works.
  assert.equal(await check(old), false);
  const fresh = (await mine(session)).ticket;
  assert.notEqual(fresh, old);
  assert.equal(await check(fresh), true);
});

test('a ticket older than 30 days is today’s dashboard; each visit issues a fresh one', async () => {
  await setSwitch(database.pool, 'dashboard_poster', false);
  const email = `e-${randomUUID().slice(0, 8)}@example.com`;
  const session = await person(email);
  const { entry } = await listThroughOps(email, 'e•••@example.com');
  const [user] = await q(`SELECT id FROM users WHERE email = $1`, [email]);
  const key = dashboardPreviewKey(AUTH_CODE_SECRET);
  const day = 86_400_000;
  const sealed = (age) =>
    signDashboardPreviewTicket(key, {
      entryId: entry.id,
      userId: user.id,
      issuedAt: Date.now() - age,
    });
  assert.equal(await check(sealed(29 * day)), true);
  assert.equal(await check(sealed(31 * day)), false);
  // Two visits, two tickets: the newer one restarts the 30 days.
  assert.notEqual((await mine(session)).ticket, (await mine(session)).ticket);
});

test('the public route is rate-limited per address', async () => {
  const limited = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_DASHBOARD_PREVIEW_PER_MIN: '3' },
  });
  try {
    // The limiter fails open while Redis is still connecting; wait until the API is ready.
    const deadline = Date.now() + 10_000;
    while (
      Date.now() < deadline &&
      (await fetch(`${limited.api}/health/ready`)).status !== 200
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    await clearOfMinuteEnd();
    const statuses = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (
          await fetch(`${limited.api}/v1/dashboard-preview`, {
            headers: { 'x-tipme-dashboard-preview': 'forged' },
          })
        ).status,
      );
    assert.deepEqual(statuses, [200, 200, 200, 429]);
  } finally {
    await limited.stop();
  }
});

test('behind the preview gate (staging) the route needs the web server’s preview key', async () => {
  const PASSWORD = 'staging-preview-password-for-tests-only!';
  const gated = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: 'https://staging.example.test',
      DEPLOYMENT_MODE: 'preview',
      PREVIEW_PASSWORD: PASSWORD,
      PREVIEW_COOKIE_DOMAIN: 'staging.example.test',
    },
  });
  try {
    const ask = (headers) =>
      fetch(`${gated.api}/v1/dashboard-preview`, {
        headers: { 'x-tipme-dashboard-preview': 'forged', ...headers },
      });
    assert.equal((await ask({})).status, 401);
    const keyed = await ask({
      'x-tipme-preview-key': previewServerKey(PASSWORD),
    });
    assert.equal(keyed.status, 200);
    assert.deepEqual((await keyed.json()).data, { on: false });
  } finally {
    await gated.stop();
  }
});
