import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  mailSealing,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedBusiness,
  seedManager,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe for businesses, PR B3: invitations over HTTP. Codes travel in bodies, never URLs; every
// write needs CSRF; a business's invitations are its own managers' only.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
let database;
let stack;
let ada;
let tobi;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      BUSINESS_ENABLED: 'true',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = async (method, path, { cookie, body, csrf = true } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: csrf
      ? browserHeaders(cookie)
      : { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    cache: response.headers.get('cache-control'),
  };
};

test('a link invitation: made by a manager, previewed, accepted once, with CSRF on every write', async () => {
  const business = await seedBusiness(database, {
    owner: TOBI.userId,
    locations: [{ slug: 'vi', name: 'Victoria Island' }],
  });
  const path = `/v1/me/businesses/${business.businessId}/invitations`;
  const request = {
    kind: 'staff',
    locationId: business.locations[0].id,
    target: { kind: 'link' },
  };
  // Without CSRF, without a session, or as someone else: refused.
  assert.equal(
    (
      await call('POST', path, {
        cookie: tobi.cookie,
        body: request,
        csrf: false,
      })
    ).status,
    403,
  );
  assert.equal((await call('POST', path, { body: request })).status, 401);
  const foreign = await call('POST', path, {
    cookie: ada.cookie,
    body: request,
  });
  assert.equal(foreign.status, 404);
  assert.equal(foreign.body.error.code, 'BUSINESS_NOT_FOUND');
  const made = await call('POST', path, { cookie: tobi.cookie, body: request });
  assert.equal(made.status, 201);
  assert.equal(made.cache, 'private, no-store');
  const code = made.body.data.link.split('#join=')[1];
  assert.match(code, /^[A-Z2-7]{16}$/);

  // The code is a body field only: there is no route that takes it in a URL.
  const inPath = await call('POST', `/v1/me/work/invitations/${code}/accept`, {
    cookie: ada.cookie,
    body: {},
  });
  assert.equal(inPath.status, 404);
  for (const step of ['preview', 'accept', 'decline'])
    assert.equal(
      (
        await call('POST', `/v1/me/work/invitations/${step}`, {
          cookie: ada.cookie,
          body: { code },
          csrf: false,
        })
      ).status,
      403,
      step,
    );
  const preview = await call('POST', '/v1/me/work/invitations/preview', {
    cookie: ada.cookie,
    body: { code },
  });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.data, {
    businessName: 'The Yellow Chilli',
    locationName: 'Victoria Island',
    kind: 'staff',
    verified: true,
  });
  const accepted = await call('POST', '/v1/me/work/invitations/accept', {
    cookie: ada.cookie,
    body: { code },
  });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.kind, 'staff');
  const again = await call('POST', '/v1/me/work/invitations/accept', {
    cookie: ada.cookie,
    body: { code },
  });
  assert.equal(again.status, 404);
  assert.equal(again.body.error.code, 'INVITATION_INVALID');
  // A bad shape is a validation error, not a lookup.
  assert.equal(
    (
      await call('POST', '/v1/me/work/invitations/accept', {
        cookie: ada.cookie,
        body: { code: 'lower-case' },
      })
    ).status,
    400,
  );
  // The Work page lists the place; the manager's list shows it accepted.
  const work = await call('GET', '/v1/me/work', { cookie: ada.cookie });
  assert.equal(work.status, 200);
  assert.equal(work.body.data.length, 1);
  assert.equal(work.body.data[0].location.name, 'Victoria Island');
  const list = await call('GET', path, { cookie: tobi.cookie });
  assert.equal(list.body.data[0].state, 'accepted');
  assert.equal(list.body.data[0].target, 'link');
  // Revoking an accepted invitation: the one answer.
  const revoke = await call('POST', `${path}/${made.body.data.id}/revoke`, {
    cookie: tobi.cookie,
    body: {},
  });
  assert.equal(revoke.body.error.code, 'INVITATION_INVALID');
});

test('by username: the search shows only a public card, and the invitation waits on Work', async () => {
  const business = await seedBusiness(database, {
    owner: TOBI.userId,
    name: 'Zed Salon',
  });
  const search = await call(
    'GET',
    `/v1/me/businesses/${business.businessId}/invitees?q=ad`,
    { cookie: tobi.cookie },
  );
  assert.equal(search.status, 200);
  assert.deepEqual(search.body.data, [
    {
      handle: 'ada',
      displayName: ADA.displayName,
      ...(ADA.avatarPath ? { avatarPath: ADA.avatarPath } : {}),
    },
  ]);
  // Nothing private in it, whatever the account holds.
  assert.doesNotMatch(JSON.stringify(search.body), /phone|email|\+234/i);
  assert.equal(
    (
      await call(
        'GET',
        `/v1/me/businesses/${business.businessId}/invitees?q=a`,
        {
          cookie: tobi.cookie,
        },
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        'GET',
        `/v1/me/businesses/${business.businessId}/invitees?q=ada`,
        {
          cookie: ada.cookie,
        },
      )
    ).status,
    404,
  );
  const made = await call(
    'POST',
    `/v1/me/businesses/${business.businessId}/invitations`,
    {
      cookie: tobi.cookie,
      body: {
        kind: 'staff',
        locationId: business.locations[0].id,
        target: { kind: 'user', handle: '@Ada' },
      },
    },
  );
  assert.equal(made.status, 201);
  assert.equal(made.body.data.link, undefined);
  const mine = await call('GET', '/v1/me/work/invitations', {
    cookie: ada.cookie,
  });
  const invitation = mine.body.data.invitations.find(
    (i) => i.businessName === 'Zed Salon',
  );
  assert.ok(invitation);
  assert.equal(invitation.id, made.body.data.id);
  // The notification says where to answer.
  const notes = await call('GET', '/v1/me/notifications', {
    cookie: ada.cookie,
  });
  const note = notes.body.data.find(
    (n) => n.invitationId === made.body.data.id,
  );
  assert.equal(note.kind, 'business_invitation');
  assert.equal(note.title, 'Zed Salon invited you');
  // Ada stops this business's invitations; the business is told when it tries again.
  const block = await call(
    'PUT',
    `/v1/me/work/invitation-blocks/${business.businessId}`,
    { cookie: ada.cookie, body: { blocked: true } },
  );
  assert.equal(block.status, 204);
  const refused = await call(
    'POST',
    `/v1/me/businesses/${business.businessId}/invitations`,
    {
      cookie: tobi.cookie,
      body: {
        kind: 'staff',
        locationId: business.locations[0].id,
        target: { kind: 'user', handle: 'ada' },
      },
    },
  );
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'INVITATIONS_BLOCKED');
});

test('only owners invite managers; a location manager invites staff to their location only', async () => {
  const business = await seedBusiness(database, {
    owner: TOBI.userId,
    locations: [{ slug: 'a' }, { slug: 'b' }],
  });
  await seedManager(database, {
    businessId: business.businessId,
    userId: ADA.userId,
    locationId: business.locations[0].id,
  });
  const path = `/v1/me/businesses/${business.businessId}/invitations`;
  const manager = await call('POST', path, {
    cookie: ada.cookie,
    body: { kind: 'manager', role: 'owner', target: { kind: 'link' } },
  });
  assert.equal(manager.status, 403);
  assert.equal(manager.body.error.code, 'OWNER_REQUIRED');
  const elsewhere = await call('POST', path, {
    cookie: ada.cookie,
    body: {
      kind: 'staff',
      locationId: business.locations[1].id,
      target: { kind: 'link' },
    },
  });
  assert.equal(elsewhere.status, 404);
  const own = await call('POST', path, {
    cookie: ada.cookie,
    body: {
      kind: 'staff',
      locationId: business.locations[0].id,
      target: { kind: 'email', email: 'Someone@Example.com' },
    },
  });
  assert.equal(own.status, 201);
  const list = await call('GET', path, { cookie: ada.cookie });
  assert.deepEqual(
    list.body.data.map((row) => [row.target, row.email]),
    [['email', 'someone@example.com']],
  );
});

test('a stolen session cannot make its own account an owner; the real owner can, with the emailed code', async () => {
  const sealing = mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
  const setEmail = (userId, email, changedAt = null) =>
    database.pool.query(
      `UPDATE users SET email = $2, email_verified_at = now(), email_changed_at = $3 WHERE id = $1`,
      [userId, email, changedAt],
    );
  const codes = async () =>
    (await queuedMail(database.db, sealing, { limit: 100 })).filter(
      (mail) => mail.type === 'business_owner_invite_code',
    );
  await setEmail(TOBI.userId, 'tobi@example.com');
  await setEmail(ADA.userId, 'thief@example.com');
  const business = await seedBusiness(database, { owner: TOBI.userId });
  const home = `/v1/me/businesses/${business.businessId}`;
  const path = `${home}/invitations`;
  // Tobi's cookie, in the thief's hands. Ada is the thief's own account.
  const asOwner = (target, emailCode) =>
    call('POST', path, {
      cookie: tobi.cookie,
      body: {
        kind: 'manager',
        role: 'owner',
        target,
        ...(emailCode ? { emailCode } : {}),
      },
    });
  const ask = (target) =>
    call('POST', `${path}/owner-code`, {
      cookie: tobi.cookie,
      body: { target },
    });
  const thief = { kind: 'user', handle: 'ada' };

  // What today's page sends, with no code: refused in words, whoever it names and however.
  for (const target of [
    thief,
    { kind: 'email', email: 'thief@example.com' },
    { kind: 'link' },
  ]) {
    const refused = await asOwner(target);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'OWNER_INVITE_CODE_NEEDED');
    assert.match(refused.body.error.message, /code we email you.*Refresh/);
  }

  // Asking for a code sends it to Tobi's inbox, not to the browser that asked.
  const sent = await ask(thief);
  assert.equal(sent.status, 202);
  assert.equal(sent.cache, 'private, no-store');
  assert.deepEqual(Object.keys(sent.body.data).sort(), ['sent', 'to']);
  const [mail] = await codes();
  assert.equal(mail.to, 'tobi@example.com');
  assert.doesNotMatch(JSON.stringify(sent.body), new RegExp(mail.data.code));
  assert.doesNotMatch(sent.body.data.to, /tobi@/);

  // Guessing is locked, with when to come back.
  const wrong = mail.data.code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 4; i++) {
    const guess = await asOwner(thief, wrong);
    assert.equal(guess.status, 400);
    assert.equal(guess.body.error.code, 'CODE_INVALID');
  }
  const locked = await asOwner(thief, wrong);
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'SIGN_IN_LOCKED');
  assert.ok(locked.body.error.retryAfterSeconds > 0);
  assert.equal((await ask(thief)).status, 429);
  await database.pool.query(`DELETE FROM email_code_purpose_lockouts`);

  // Moving the sign-in email to the thief's inbox first: nothing for 72 hours.
  await setEmail(TOBI.userId, 'inbox-of-the-thief@example.com', new Date());
  const before = (await codes()).length;
  for (const held of [await ask(thief), await asOwner(thief, '123456')]) {
    assert.equal(held.status, 409);
    assert.equal(held.body.error.code, 'OWNER_INVITE_HELD');
    assert.ok(
      Date.parse(held.body.error.availableFrom) > Date.now() + 71 * 3_600_000,
    );
  }
  assert.equal((await codes()).length, before);

  // So the thief has no invitation, and no way into the business.
  const none = await database.pool.query(
    `SELECT 1 FROM business_invitations WHERE business_id = $1`,
    [business.businessId],
  );
  assert.equal(none.rowCount, 0);
  assert.equal((await call('GET', home, { cookie: ada.cookie })).status, 404);

  // The owner, with their own inbox, invites Ada; sent twice, it is one invitation.
  await setEmail(TOBI.userId, 'tobi@example.com');
  assert.equal((await ask(thief)).status, 202);
  const code = (await codes())[0].data.code;
  const made = await asOwner(thief, code);
  assert.equal(made.status, 201);
  const again = await asOwner(thief, code);
  assert.equal(again.status, 201);
  assert.equal(again.body.data.id, made.body.data.id);
  // While it is open, asking again says so and sends no code.
  const asked = (await codes()).length;
  const open = await ask(thief);
  assert.equal(open.status, 409);
  assert.equal(open.body.error.code, 'OWNER_INVITE_OPEN');
  assert.ok(
    Date.parse(open.body.error.availableFrom) > Date.now() + 6 * 86_400_000,
  );
  assert.equal((await codes()).length, asked);
  const accepted = await call('POST', '/v1/me/work/invitations/accept', {
    cookie: ada.cookie,
    body: { invitationId: made.body.data.id },
  });
  assert.equal(accepted.status, 200);
  assert.equal((await call('GET', home, { cookie: ada.cookie })).status, 200);
});

test('the code route: CSRF, a session and an owner; a code only belongs to an owner invitation', async () => {
  const business = await seedBusiness(database, { owner: TOBI.userId });
  const path = `/v1/me/businesses/${business.businessId}/invitations`;
  const body = { target: { kind: 'link' } };
  assert.equal(
    (
      await call('POST', `${path}/owner-code`, {
        cookie: tobi.cookie,
        body,
        csrf: false,
      })
    ).status,
    403,
  );
  assert.equal(
    (await call('POST', `${path}/owner-code`, { body })).status,
    401,
  );
  assert.equal(
    (await call('POST', `${path}/owner-code`, { cookie: ada.cookie, body }))
      .status,
    404,
  );
  const staff = await call('POST', path, {
    cookie: tobi.cookie,
    body: {
      kind: 'staff',
      locationId: business.locations[0].id,
      target: { kind: 'link' },
      emailCode: '123456',
    },
  });
  assert.equal(staff.status, 400);
});
