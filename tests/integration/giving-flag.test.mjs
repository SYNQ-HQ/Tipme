import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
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

// TipMe Giving, Task 1: with the `giving` switch off (the default), nothing of it shows.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await ops.seedDemoProfiles(database.db);
  ops.registerRealSeriousActions();
  // No GIVING variable: the default is off.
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
  await stack.stop();
  await database.close();
});
// Ada's one session for the tests below: signing in again and again trips the code limits.
let adaSession;
const adaSignIn = async () =>
  (adaSession ??= await signIn(stack.api, ops.DEMO_PROFILES[0].phone));

// An unknown path is already 404, so for `/v1/give/...` (Task 8) this alone asserts nothing about the
// guard (ruling G-R5). `/v1/me/giving-roles` is real from Task 3: below, with the switch on, the same
// requests answer 401 and 200, so the 404 here is the guard's.
test('with giving off, Giving paths answer as an unknown path does', async () => {
  const unknown = await fetch(`${stack.api}/v1/no-such-thing-at-all`);
  assert.equal(unknown.status, 404);
  // The error's `reference` is per request; everything else must match.
  const withoutReference = ({ error }) => ({
    error: { code: error.code, message: error.message },
  });
  const expected = withoutReference(await unknown.json());
  for (const path of ['/v1/give/anything', '/v1/me/giving-roles']) {
    const response = await fetch(`${stack.api}${path}`);
    assert.equal(response.status, 404, path);
    assert.deepEqual(withoutReference(await response.json()), expected, path);
  }
  // Signed in too: the guard answers before the session is read.
  const ada = await signIn(stack.api, ops.DEMO_PROFILES[0].phone);
  const signedIn = await fetch(`${stack.api}/v1/me/giving-roles`, {
    headers: browserHeaders(ada.cookie),
  });
  assert.equal(signedIn.status, 404);
  assert.deepEqual(withoutReference(await signedIn.json()), expected);
});

// Every Task 3 route, signed in with the CSRF header, on an organisation that exists, is verified
// and has a logo and cover: with the switch off, each still answers exactly as an unknown path.
test('with giving off, every organisation route answers as an unknown path does', async () => {
  const [ada] = ops.DEMO_PROFILES;
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ada.userId],
  );
  const org = await ops.registerOrganisation(database.db, ada.userId, {
    name: 'Flag Fellowship',
    slug: 'flag-fellowship',
    type: 'church',
    contactName: 'Test Contact',
    contactEmail: 'contact@example.com',
  });
  const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 test-bytes');
  const logo = await ops.setGivingImage(
    database.db,
    ada.userId,
    org.id,
    'logo',
    webp,
  );
  const cover = await ops.setGivingImage(
    database.db,
    ada.userId,
    org.id,
    'cover',
    webp,
  );
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now() WHERE id = $1`,
    [org.id],
  );
  const session = await adaSignIn();
  const withoutReference = ({ error }) => ({
    error: { code: error.code, message: error.message },
  });
  const expected = withoutReference(
    await (await fetch(`${stack.api}/v1/no-such-thing-at-all`)).json(),
  );
  const base = `/v1/me/giving/organisations`;
  const json = (body) => JSON.stringify(body);
  const image = { 'content-type': 'image/jpeg' };
  const requests = [
    [
      'POST',
      base,
      json({
        name: 'X',
        slug: 'flag-two',
        type: 'church',
        contactName: 'X',
        contactEmail: 'x@example.com',
      }),
    ],
    ['GET', `${base}/${org.id}`],
    ['PATCH', `${base}/${org.id}`, json({ description: 'Off' })],
    ['PUT', `${base}/${org.id}/logo`, webp, image],
    ['PUT', `${base}/${org.id}/cover`, webp, image],
    ['GET', `${base}/${org.id}/logo`],
    ['GET', `${base}/${org.id}/cover`],
    ['GET', logo.path],
    ['GET', cover.path],
  ];
  for (const [method, path, body, extra] of requests) {
    const response = await fetch(`${stack.api}${path}`, {
      method,
      headers: browserHeaders(session.cookie, extra),
      ...(body === undefined ? {} : { body }),
    });
    assert.equal(response.status, 404, `${method} ${path}`);
    assert.deepEqual(
      withoutReference(await response.json()),
      expected,
      `${method} ${path}`,
    );
  }
  // And with it on, the same public image is served: the 404 above was the switch.
  await setSwitch(database.pool, 'giving', true);
  try {
    const served = await fetch(`${stack.api}${logo.path}`);
    assert.equal(served.status, 200);
  } finally {
    await setSwitch(database.pool, 'giving', false);
  }
});

// Task 4's routes, signed in with the CSRF header on the organisation above: off, each answers as an
// unknown path; on, the same requests reach the routes (none answers that 404).
test('with giving off, every admin and invitation route answers as an unknown path does', async (t) => {
  const [org] = (
    await database.pool.query(
      `SELECT id FROM giving_organisations WHERE slug = 'flag-fellowship'`,
    )
  ).rows;
  const [owner] = (
    await database.pool.query(
      `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
      [org.id],
    )
  ).rows;
  const session = await adaSignIn();
  const withoutReference = ({ error }) => ({
    error: { code: error.code, message: error.message },
  });
  const expected = withoutReference(
    await (await fetch(`${stack.api}/v1/no-such-thing-at-all`)).json(),
  );
  const base = `/v1/me/giving/organisations/${org.id}`;
  const code = { code: 'AAAAAAAAAAAAAAAA' };
  const requests = [
    [
      'POST',
      `${base}/invitations`,
      { role: 'hq_admin', target: { kind: 'link' } },
    ],
    ['GET', `${base}/invitations`],
    ['POST', `${base}/invitations/00000000-0000-7000-8000-000000000001/revoke`],
    ['GET', `${base}/admins`],
    ['POST', `${base}/admins/${owner.id}/remove`],
    ['POST', '/v1/me/giving/invitations/accept', code],
    ['POST', '/v1/me/giving/invitations/decline', code],
    // Task 7: branches.
    ['GET', `${base}/branches`],
    ['PUT', `${base}/branches-on`, { on: false }],
    ['POST', `${base}/branches/00000000-0000-7000-8000-000000000001/close`],
    // Task 8: the public page (a real route, so the 404 off is the guard's: ruling G-R5).
    ['GET', '/v1/give/flag-fellowship'],
    ['GET', '/v1/give/flag-fellowship/offering'],
    ['GET', '/v1/give/flag-fellowship/ikeja/offering'],
    // Task 10: the giving page's look (Classic: Free may store it).
    ['PATCH', `${base}/look`, { style: 'classic', accent: null }],
    // Task 11: the dashboard's money views.
    ['GET', `${base}/overview?from=2026-11-01&to=2026-11-30`],
    ['GET', `${base}/gifts`],
    ['GET', `${base}/gifts.csv`],
    ['GET', `${base}/gifts/00000000-0000-7000-8000-000000000001`],
    ['GET', `${base}/gifts/00000000-0000-7000-8000-000000000001/receipt`],
    ['GET', `${base}/audit`],
    // Task 13: Giving Pro (no Idempotency-Key, so 400 once it is there).
    ['GET', `${base}/pro`],
    [
      'POST',
      `${base}/pro/purchases`,
      { expectedAmountMinor: '700000', method: 'card' },
    ],
    // Task 14: what stays when Giving Pro ends (an HQ admin id that isn't one, so 400 once on).
    ['GET', `${base}/pro/keep`],
    [
      'POST',
      `${base}/pro/keep`,
      { categoryIds: [], adminId: '00000000-0000-7000-8000-000000000001' },
    ],
    // Task 15: a report (the organisation is on Free, so 409 GIVING_PRO_REQUIRED once on).
    ['GET', `${base}/reports/summary.pdf?from=2026-11-01&to=2026-11-30`],
    // Task 18: a gift start. The organisation is on direct (giving_collect is off) with no ready
    // account of its own, so 409 GIVING_NOT_TAKING_GIFTS once on (slice 2), before any provider call.
    [
      'POST',
      '/v1/gifts',
      {
        organisation: 'flag-fellowship',
        category: 'offering',
        amountMinor: '100',
        totalMinor: '100',
        shareContact: false,
        source: 'link',
        idempotencyKey: '00000000-0000-4000-8000-000000000018',
      },
    ],
  ];
  const send = ([method, path, body]) =>
    fetch(`${stack.api}${path}`, {
      method,
      headers: browserHeaders(session.cookie),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  for (const request of requests) {
    const response = await send(request);
    assert.equal(response.status, 404, `${request[0]} ${request[1]}`);
    assert.deepEqual(
      withoutReference(await response.json()),
      expected,
      `${request[0]} ${request[1]}`,
    );
  }
  await setSwitch(database.pool, 'giving', true);
  t.after(() => setSwitch(database.pool, 'giving', false));
  const statuses = [];
  let text = '';
  for (const request of requests) {
    const response = await send(request);
    text = await response.text();
    statuses.push(response.status);
    if (response.status === 404)
      assert.notDeepEqual(
        withoutReference(JSON.parse(text)),
        expected,
        `${request[0]} ${request[1]}`,
      );
  }
  // Invite, list, unknown invitation, list, owner, unknown code twice; then branches: list, off
  // (already off), an unknown branch; then the public page three ways; then the look; then the
  // dashboard: overview, gifts, CSV, an unknown gift and its receipt, the audit log; then Giving
  // Pro's state and a purchase without its key; then what stays when Pro ends, and an unknown admin;
  // then a report on Free; then a gift to an organisation not taking gifts.
  assert.deepEqual(
    statuses,
    [
      201, 200, 404, 200, 409, 404, 404, 200, 200, 404, 200, 200, 200, 200, 200,
      200, 200, 404, 404, 200, 200, 400, 200, 400, 409, 409,
    ],
  );
  assert.equal(JSON.parse(text).error.code, 'GIVING_NOT_TAKING_GIFTS');
});

test('with giving on, /v1/me/giving-roles is there: 401 signed out, 200 signed in', async (t) => {
  await setSwitch(database.pool, 'giving', true);
  t.after(() => setSwitch(database.pool, 'giving', false));
  const signedOut = await fetch(`${stack.api}/v1/me/giving-roles`);
  assert.equal(signedOut.status, 401);
  const ada = await adaSignIn();
  const signedIn = await fetch(`${stack.api}/v1/me/giving-roles`, {
    headers: browserHeaders(ada.cookie),
  });
  assert.equal(signedIn.status, 200);
  // The organisation the test above seeded.
  assert.deepEqual(
    (await signedIn.json()).data.organisations.map((o) => [o.slug, o.role]),
    [['flag-fellowship', 'owner']],
  );
});

// Task 20: the switch is built. Staff see it as built, and turning it on is the serious action
// `feature_switch.set` (a reason, a fresh code and a second person when one exists), not a refusal.
test('/ops/switches lists giving as built, and turning it on is a serious action', async () => {
  const session = await opsSignIn(stack.api, database.db, '+2348130000001');
  const call = (method, path, body) =>
    fetch(`${stack.api}${path}`, {
      method,
      headers: browserHeaders(session.cookie),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const { switches } = (await (await call('GET', '/v1/ops/switches')).json())
    .data;
  const giving = switches.find((s) => s.key === 'giving');
  assert.equal(giving.label, 'TipMe Giving');
  assert.equal(giving.notBuilt, false);
  assert.equal(giving.money, true);
  assert.equal(giving.on, false);
  assert.equal(giving.envName, 'GIVING');
  // A second staff member exists, so asking waits for them: 202 and an approval request for the
  // serious action `feature_switch.set`. Nothing is refused as unbuilt and nothing turns on yet.
  await opsSignIn(stack.api, database.db, '+2348130000002');
  const asked = await call('POST', '/v1/ops/switches/giving', {
    on: true,
    reason: 'Trying it on staging today, the flow is built',
  });
  assert.equal(asked.status, 202, await asked.clone().text());
  const requests = await database.pool.query(
    `SELECT summary FROM approval_requests WHERE action = 'feature_switch.set'`,
  );
  assert.equal(requests.rowCount, 1);
  assert.match(requests.rows[0].summary, /giving/i);
  const [row] = (
    await database.pool.query(
      `SELECT enabled FROM feature_switches WHERE key = 'giving'`,
    )
  ).rows;
  assert.equal(row.enabled, false);
});

// Task 13: the Giving Pro price in ops is an unknown path with the switch off, and there with it on.
test('with giving off, /v1/ops/giving-pro-price answers as an unknown path does', async (t) => {
  const session = await opsSignIn(stack.api, database.db, '+2348130000013');
  const read = () =>
    fetch(`${stack.api}/v1/ops/giving-pro-price`, {
      headers: browserHeaders(session.cookie),
    });
  const off = await read();
  assert.equal(off.status, 404);
  assert.equal((await off.json()).error.code, 'NOT_FOUND');
  await setSwitch(database.pool, 'giving', true);
  t.after(() => setSwitch(database.pool, 'giving', false));
  const on = await read();
  assert.equal(on.status, 200);
  assert.equal((await on.json()).data.current, null);
});
