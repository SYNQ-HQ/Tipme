import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  openEventStream,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// Staff announcements (14 Nov 2026) over HTTP: the screen's calls, and who may make them.
let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      LIVE_UPDATES_ENABLED: 'true',
      RATE_LIMIT_LIVE_CONNECT_PER_MIN: '100000',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
    },
  });
});
const streams = new Set();
after(async () => {
  // An open stream holds app.close() forever.
  for (const stream of streams) stream.close();
  await stack.stop();
  await database.close();
});

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const phone = () =>
  `+23481${String(Date.now()).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;

const draft = {
  subject: 'Lower fees on TipMe',
  preheader: 'TipMe’s fee is going down.',
  text: 'From 1 December, the fee is going down.\n\n- **Free: 7%**',
  buttonLabel: 'See the fees',
  buttonUrl: '/pro',
  audience: 'everyone',
  kind: 'news',
};

const call = (session, path, init = {}) =>
  fetch(`${stack.api}/v1/ops/announcements${path}`, {
    ...init,
    headers: browserHeaders(session.cookie),
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });

test('the preview is the real email, light and dark, with the settings link', async () => {
  const session = await opsSignIn(stack.api, database.db, phone());
  const response = await call(session, '/preview', {
    method: 'POST',
    body: draft,
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.subject, 'Lower fees on TipMe');
  assert.match(data.html, /prefers-color-scheme: dark/);
  assert.match(data.html, /<strong[^>]*>Free: 7%<\/strong>/);
  assert.match(data.html, />Email settings</);
  assert.match(data.text, /See the fees: http/);
  // No {name} in it: there is only one version.
  assert.equal(data.htmlWithoutName, null);
});

test('with the dashboard_poster switch on, the preview is the poster letter with the same words', async () => {
  const session = await opsSignIn(stack.api, database.db, phone());
  const preview = async () =>
    (
      await (
        await call(session, '/preview', { method: 'POST', body: draft })
      ).json()
    ).data;
  const today = await preview();
  // Today's letter: the heading in DM Serif on the white card, no slab.
  assert.match(today.html, /<h1 class="tm-ink"[^>]*DM Serif/);
  assert.doesNotMatch(today.html, /class="tm-slab/);
  await setSwitch(database.pool, 'dashboard_poster', true);
  try {
    const poster = await preview();
    assert.match(poster.html, /class="tm-slab" bgcolor="#7A32F9"/);
    assert.doesNotMatch(poster.html, /DM Serif/);
    assert.equal(poster.subject, today.subject);
    assert.equal(poster.text, today.text);
  } finally {
    await setSwitch(database.pool, 'dashboard_poster', false);
  }
});

// The email maker, part 1 (owner, 25 Dec 2026).
const greeting = {
  ...draft,
  kind: 'update',
  template: 'greeting',
  picture: 'heart-present',
  heading: 'Merry Christmas, {name}.',
  text: 'Hello.\n\n[card] You are TipMe member | No. {number}',
};

test('a greeting’s preview is the designed letter with the staff member’s own name and number', async () => {
  const mine = phone();
  const session = await opsSignIn(stack.api, database.db, mine);
  const [{ id, number }] = await q(
    `SELECT u.id, (SELECT count(*)::int FROM users e
        WHERE (e.created_at, e.id) <= (u.created_at, u.id)) AS number
      FROM users u WHERE u.phone_e164 = $1`,
    [mine],
  );
  const preview = async () => {
    const response = await call(session, '/preview', {
      method: 'POST',
      body: greeting,
    });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  // No page yet: no name, and no stray comma.
  assert.match((await preview()).html, /<h1[^>]*>Merry Christmas\.<\/h1>/);
  await q(
    `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name) VALUES (gen_random_uuid(), $1, 'efestaff', 'efestaff', 'Efe')`,
    [id],
  );
  const { html, text, htmlWithoutName } = await preview();
  // What someone with no page gets, beside it.
  assert.match(htmlWithoutName, /<h1[^>]*>Merry Christmas\.<\/h1>/);
  assert.match(html, /class="tm-slab" bgcolor="#7A32F9"/);
  assert.match(html, /<h1[^>]*>Merry Christmas, Efe\.<\/h1>/);
  assert.match(
    html,
    new RegExp(`${new URL(WEB).origin}/email/heart-present-snow\\.gif`),
  );
  assert.ok(text.includes(`No. ${number}`));
});

test('a misspelled mark is refused before it can reach anybody', async () => {
  const session = await opsSignIn(stack.api, database.db, phone());
  for (const change of [
    { heading: 'Merry Christmas, {nmae}.' },
    { subject: 'Hi {name}' },
    { text: '[card] one' },
  ])
    for (const path of ['', '/preview'])
      assert.equal(
        (
          await call(session, path, {
            method: 'POST',
            body: { ...greeting, ...change },
          })
        ).status,
        400,
        JSON.stringify(change),
      );
});

test('a draft naming the payment partner is refused at the door', async () => {
  const session = await opsSignIn(stack.api, database.db, phone());
  const response = await call(session, '/preview', {
    method: 'POST',
    body: { ...draft, text: 'Bachs charges ₦50.' },
  });
  assert.equal(response.status, 400);
});

test('write, test, ask: sending waits for a second person (202)', async () => {
  const [{ id: reader }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`news.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO mail_preferences (user_id, marketing) VALUES ($1, true)`,
    [reader],
  );
  const session = await opsSignIn(stack.api, database.db, phone());
  await opsSignIn(stack.api, database.db, phone());
  const created = await call(session, '', { method: 'POST', body: draft });
  assert.equal(created.status, 200);
  const announcement = (await created.json()).data;
  assert.equal(announcement.state, 'draft');
  assert.equal(announcement.audienceCount, 1);

  // The staff member signed in by phone has no email, so the test has nowhere to go.
  const tested = await call(session, `/${announcement.id}/test`, {
    method: 'POST',
  });
  assert.equal(tested.status, 400);

  const asked = await call(session, `/${announcement.id}/send`, {
    method: 'POST',
    body: { reason: 'Telling everyone about the new fees', revision: 1 },
  });
  assert.equal(asked.status, 202);
  assert.ok((await asked.json()).data.requestId);
  const listed = await (await call(session, '')).json();
  // No Brevo key on a test copy: the pretend inbox stands in, so sending is set up.
  assert.equal(listed.data.setUp, true);
  assert.equal(
    listed.data.rows.find((row) => row.id === announcement.id).state,
    'waiting',
  );

  const cancelled = await call(session, `/${announcement.id}/cancel`, {
    method: 'POST',
    body: { reason: 'Changed our minds about the date' },
  });
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).data.state, 'cancelled');
});

test('without announcements.send, every call is refused', async () => {
  const number = phone();
  const session = await opsSignIn(stack.api, database.db, number);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'announcements.send'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, number],
  );
  assert.equal((await call(session, '')).status, 403);
  assert.equal(
    (await call(session, '/preview', { method: 'POST', body: draft })).status,
    403,
  );
});

test('cancelling a sending announcement reaches announcement staff only', async () => {
  const sender = await opsSignIn(stack.api, database.db, phone());
  // Staff with no announcements.send: a role holding everything but it, as above.
  const number = phone();
  const other = await opsSignIn(stack.api, database.db, number);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'announcements.send'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, number],
  );
  const created = await call(sender, '', { method: 'POST', body: draft });
  const announcement = (await created.json()).data;
  await q(
    `UPDATE announcements SET status = 'sending', recipient_count = 5, queued_count = 0,
            send_started_at = now() WHERE id = $1`,
    [announcement.id],
  );
  const open = async (person) => {
    const stream = await openEventStream(`${stack.api}/v1/ops/events`, {
      cookie: person.cookie,
      origin: WEB,
    });
    streams.add(stream);
    await stream.waitFor(/^data: \{"type":"ready"\}$/);
    return stream;
  };
  const withGrant = await open(sender);
  const without = await open(other);
  const cancelled = await call(sender, `/${announcement.id}/cancel`, {
    method: 'POST',
    body: { reason: 'Stopping this send on purpose' },
  });
  assert.equal(cancelled.status, 200);
  await withGrant.waitFor(/^data: \{"type":"ops\.announcements\.changed"\}$/);
  // A beat for a wrong delivery to arrive, then it must not have.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(
    without.frames.some((frame) => /ops\.announcements\.changed/.test(frame)),
    false,
  );
});
