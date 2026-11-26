import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  registerOrganisation,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { WEB, browserHeaders, signIn, startStack } from './helpers.mjs';

// TipMe Giving, Task 4: admins, roles and invitations through the API, with the `giving` switch on.
// Someone who may not manage admins gets exactly an unknown organisation's answer.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const STRANGER_PHONE = '+2348031295002';
const THIRD_PHONE = '+2348031295003';
let database;
let stack;
let ada;
let tobi;
let stranger;
let third;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  stranger = await signIn(stack.api, STRANGER_PHONE);
  third = await signIn(stack.api, THIRD_PHONE);
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = async (method, path, { cookie, body, headers } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: headers ?? browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    body: text ? JSON.parse(text) : null,
  };
};
const withoutReference = ({ error }) => ({
  error: { code: error.code, message: error.message },
});
const register = async () =>
  (
    await registerOrganisation(database.db, ADA.userId, {
      name: 'Grace Assembly',
      slug: `grace-${randomUUID().slice(0, 8)}`,
      type: 'church',
      contactName: 'Test Contact',
      contactEmail: 'contact@example.com',
    })
  ).id;
const userIdOf = async (phone) =>
  (
    await database.pool.query(`SELECT id FROM users WHERE phone_e164 = $1`, [
      phone,
    ])
  ).rows[0].id;
const addAdmin = async (organisationId, userId, role, branchId = null) => {
  const id = randomUUID();
  await database.pool.query(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id) VALUES ($1, $2, $3, $4, $5)`,
    [id, organisationId, userId, role, branchId],
  );
  return id;
};
const base = (id) => `/v1/me/giving/organisations/${id}`;
const codeOf = (link) => link.split('#join=')[1];
const unknownOrganisation = async (cookie) =>
  withoutReference((await call('GET', base(randomUUID()), { cookie })).body);

test('inviting by link answers 201 with the link once, private; it needs the CSRF header', async () => {
  const id = await register();
  const noCsrf = await call('POST', `${base(id)}/invitations`, {
    body: { role: 'hq_admin', target: { kind: 'link' } },
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
  });
  assert.equal(noCsrf.status, 403);
  const created = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  assert.equal(created.status, 201);
  assert.equal(created.cache, 'private, no-store');
  assert.match(
    created.body.data.link,
    /^\/dashboard\/giving#join=[A-Z2-7]{16}$/,
  );
  // Free: owner + 1.
  const second = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'GIVING_ADMIN_LIMIT');
  assert.ok(second.body.error.message.length > 0);
  const pro = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'finance', target: { kind: 'link' } },
  });
  assert.equal(pro.status, 409);
  assert.equal(pro.body.error.code, 'GIVING_PRO_REQUIRED');
});

test('the request is checked: no owner role, a branch exactly for a branch admin, a proven email shape', async () => {
  const id = await register();
  const branchId = randomUUID();
  for (const body of [
    { role: 'owner', target: { kind: 'link' } },
    { role: 'branch_admin', target: { kind: 'link' } },
    { role: 'hq_admin', branchId, target: { kind: 'link' } },
    { role: 'hq_admin', target: { kind: 'email', email: 'not-an-email' } },
    { role: 'hq_admin', target: { kind: 'user', handle: 'tobi' } },
    { role: 'hq_admin', target: { kind: 'link' }, extra: 1 },
  ]) {
    const refused = await call('POST', `${base(id)}/invitations`, {
      cookie: ada.cookie,
      body,
    });
    assert.equal(refused.status, 400, JSON.stringify(body));
    assert.equal(refused.body.error.code, 'VALIDATION_FAILED');
  }
});

test('a branch admin, Finance, Viewer or stranger inviting, listing or removing gets the unknown organisation’s answer', async () => {
  const id = await register();
  await database.pool.query(
    `UPDATE giving_organisations SET plan = 'pro', branches_on = true WHERE id = $1`,
    [id],
  );
  const branchId = randomUUID();
  await database.pool.query(
    `INSERT INTO giving_branches (id, organisation_id, slug, name, city) VALUES ($1, $2, 'ikeja', 'Ikeja', 'Lagos')`,
    [branchId, id],
  );
  const tobiSeat = await addAdmin(id, TOBI.userId, 'branch_admin', branchId);
  await addAdmin(id, await userIdOf(THIRD_PHONE), 'viewer');
  const [ownerSeat] = (
    await database.pool.query(
      `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
      [id],
    )
  ).rows;
  for (const session of [tobi, third, stranger]) {
    const expected = await unknownOrganisation(session.cookie);
    const attempts = [
      [
        'POST',
        `${base(id)}/invitations`,
        { role: 'viewer', target: { kind: 'link' } },
      ],
      [
        'POST',
        `${base(id)}/invitations`,
        { role: 'branch_admin', branchId, target: { kind: 'link' } },
      ],
      ['GET', `${base(id)}/invitations`],
      ['GET', `${base(id)}/admins`],
      ['POST', `${base(id)}/admins/${ownerSeat.id}/remove`],
      ['POST', `${base(id)}/admins/${tobiSeat}/remove`],
    ];
    for (const [method, path, body] of attempts) {
      const response = await call(method, path, {
        cookie: session.cookie,
        body,
      });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.deepEqual(
        withoutReference(response.body),
        expected,
        `${method} ${path}`,
      );
    }
  }
  assert.equal(
    (
      await database.pool.query(
        `SELECT 1 FROM giving_invitations WHERE organisation_id = $1`,
        [id],
      )
    ).rows.length,
    0,
  );
});

test('accepting: 200 with the organisation and role; again ALREADY_A_MEMBER; a bad code INVITATION_INVALID', async () => {
  const id = await register();
  const created = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  const code = codeOf(created.body.data.link);
  const noCsrf = await call('POST', '/v1/me/giving/invitations/accept', {
    body: { code },
    headers: { cookie: tobi.cookie, 'content-type': 'application/json' },
  });
  assert.equal(noCsrf.status, 403);
  const signedOut = await call('POST', '/v1/me/giving/invitations/accept', {
    body: { code },
  });
  assert.equal(signedOut.status, 401);
  const accepted = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code },
  });
  assert.equal(accepted.status, 200);
  assert.deepEqual(accepted.body.data, {
    organisationId: id,
    role: 'hq_admin',
  });
  const again = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code },
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_A_MEMBER');
  const someoneElse = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: stranger.cookie,
    body: { code },
  });
  assert.equal(someoneElse.status, 404);
  assert.equal(someoneElse.body.error.code, 'INVITATION_INVALID');
  const badShape = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: stranger.cookie,
    body: { code: 'lower-case' },
  });
  assert.equal(badShape.status, 400);
  // The new HQ admin sees the admins, never a phone or an email.
  const admins = await call('GET', `${base(id)}/admins`, {
    cookie: tobi.cookie,
  });
  assert.equal(admins.status, 200);
  assert.equal(admins.cache, 'private, no-store');
  assert.deepEqual(
    admins.body.data.map((a) => [a.role, a.name, a.you]),
    [
      ['owner', 'Ada Okafor', false],
      ['hq_admin', 'Tobi Adeyemi', true],
    ],
  );
  assert.doesNotMatch(JSON.stringify(admins.body), /@example|\+234/);
});

test('declining answers 204 and the code then reads as invalid', async () => {
  const id = await register();
  const created = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  const code = codeOf(created.body.data.link);
  const declined = await call('POST', '/v1/me/giving/invitations/decline', {
    cookie: tobi.cookie,
    body: { code },
  });
  assert.equal(declined.status, 204);
  const accept = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code },
  });
  assert.equal(accept.status, 404);
  assert.equal(accept.body.error.code, 'INVITATION_INVALID');
});

test('an email invitation shows no link, lists with its address, and is revoked with 204', async () => {
  const id = await register();
  const created = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: {
      role: 'hq_admin',
      target: { kind: 'email', email: 'Kemi@Example.com' },
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.link, null);
  const listed = await call('GET', `${base(id)}/invitations`, {
    cookie: ada.cookie,
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.cache, 'private, no-store');
  assert.deepEqual(
    listed.body.data.map((i) => [i.id, i.role, i.email, i.state]),
    [[created.body.data.invitationId, 'hq_admin', 'kemi@example.com', 'open']],
  );
  const revoked = await call(
    'POST',
    `${base(id)}/invitations/${created.body.data.invitationId}/revoke`,
    { cookie: ada.cookie },
  );
  assert.equal(revoked.status, 204);
  // The seat is free again.
  const next = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  assert.equal(next.status, 201);
});

test('removing: the owner is 409 GIVING_OWNER_REQUIRED; an admin is 204 and loses access', async () => {
  const id = await register();
  const tobiSeat = await addAdmin(id, TOBI.userId, 'hq_admin');
  const [ownerSeat] = (
    await database.pool.query(
      `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
      [id],
    )
  ).rows;
  const owner = await call(
    'POST',
    `${base(id)}/admins/${ownerSeat.id}/remove`,
    {
      cookie: tobi.cookie,
    },
  );
  assert.equal(owner.status, 409);
  assert.equal(owner.body.error.code, 'GIVING_OWNER_REQUIRED');
  assert.ok(owner.body.error.message.length > 0);
  const removed = await call('POST', `${base(id)}/admins/${tobiSeat}/remove`, {
    cookie: ada.cookie,
  });
  assert.equal(removed.status, 204);
  const after = await call('GET', base(id), { cookie: tobi.cookie });
  assert.equal(after.status, 404);
  assert.equal(after.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
});

test('contact details: the owner sees them, a Viewer gets null', async () => {
  const id = await register();
  await database.pool.query(
    `UPDATE giving_organisations SET plan = 'pro' WHERE id = $1`,
    [id],
  );
  await addAdmin(id, TOBI.userId, 'viewer');
  const owner = await call('GET', base(id), { cookie: ada.cookie });
  assert.equal(owner.body.data.contact.email, 'contact@example.com');
  const viewer = await call('GET', base(id), { cookie: tobi.cookie });
  assert.equal(viewer.status, 200);
  assert.equal(viewer.body.data.contact, null);
});

test('a suspended organisation: inviting is 403 GIVING_ORGANISATION_SUSPENDED; an open code reads as invalid, in Giving’s words', async () => {
  const id = await register();
  const created = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: { role: 'hq_admin', target: { kind: 'link' } },
  });
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'Test suspension' WHERE id = $1`,
    [id],
  );
  const refused = await call('POST', `${base(id)}/invitations`, {
    cookie: ada.cookie,
    body: {
      role: 'hq_admin',
      target: { kind: 'email', email: 'a@example.com' },
    },
  });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'GIVING_ORGANISATION_SUSPENDED');
  assert.ok(refused.body.error.message.length > 0);
  const accept = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code: codeOf(created.body.data.link) },
  });
  assert.equal(accept.status, 404);
  assert.equal(accept.body.error.code, 'INVITATION_INVALID');
  // The reused answers name no business or location.
  assert.doesNotMatch(accept.body.error.message, /business|location/i);
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', suspended_at = NULL, suspended_reason = NULL WHERE id = $1`,
    [id],
  );
  await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code: codeOf(created.body.data.link) },
  });
  const again = await call('POST', '/v1/me/giving/invitations/accept', {
    cookie: tobi.cookie,
    body: { code: codeOf(created.body.data.link) },
  });
  assert.equal(again.body.error.code, 'ALREADY_A_MEMBER');
  assert.doesNotMatch(again.body.error.message, /business|location|team/i);
});
