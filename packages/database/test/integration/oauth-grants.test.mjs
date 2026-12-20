import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { publicApiEventSchema } from '@tipme/contracts';
import {
  createOAuthApp,
  findAccessToken,
  findAppByClientId,
  hashApiKey,
  issueCode,
  listUserGrants,
  mailSealing,
  OAuthGrantError,
  redeemCode,
  refreshTokens,
  revokeGrant,
  revokeToken,
  revokeUserGrant,
  hideUserGrant,
  startGrant,
  suspendApp,
  touchGrant,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

// Public API step 8, Task 3: grants, codes, tokens and revoking.

const sealing = mailSealing(Buffer.alloc(32, 7));
const REDIRECT = 'https://books.example.com/oauth/tipme';
const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const userOf = async (pool, profileId) =>
  (
    await rows(pool, 'SELECT user_id FROM profiles WHERE id = $1', [profileId])
  )[0].user_id;

const verifier = () => randomBytes(32).toString('base64url');
const challengeOf = (v) => createHash('sha256').update(v).digest('base64url');

const isInvalidGrant = (error) =>
  error instanceof OAuthGrantError && error.code === 'invalid_grant';

async function setup(t, input = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const other = await userOf(database.pool, TOBI);
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput({
      webhookUrlLive: 'https://books.example.com/hooks',
      webhookUrlTest: 'https://books.example.com/test-hooks',
      ...input,
    }),
  });
  const app = await findAppByClientId(database.db, made.app.clientId);
  const connect = async (
    userId = owner,
    mode = 'live',
    scopes = ['pages:read'],
  ) => {
    const grant = await startGrant(database.db, { app, userId, mode, scopes });
    const v = verifier();
    const code = await issueCode(database.db, {
      grantUuid: grant.uuid,
      redirectUri: REDIRECT,
      codeChallenge: challengeOf(v),
      scopes,
    });
    return { grant, code, verifier: v };
  };
  return { database, owner, other, app, clientId: app.clientId, connect };
}

test('a code works once; its second use fails and revokes what the first gave', async (t) => {
  const { database, clientId, connect } = await setup(t);
  const { code, verifier: v } = await connect();
  const tokens = await redeemCode(database.db, {
    code,
    redirectUri: REDIRECT,
    verifier: v,
    clientId,
  });
  assert.match(tokens.accessToken, /^tm_oat_[0-9A-Za-z]{43}$/);
  assert.match(tokens.refreshToken, /^tm_ort_[0-9A-Za-z]{43}$/);
  assert.deepEqual(tokens.scopes, ['pages:read']);
  assert.equal(tokens.mode, 'live');
  assert.match(tokens.account, /^acct_[0-9A-Za-z]{24}$/);
  const found = await findAccessToken(
    database.db,
    hashApiKey(tokens.accessToken),
  );
  assert.equal(found.refusal, null);
  // Nothing secret is stored in the clear.
  const stored = JSON.stringify([
    ...(await rows(database.pool, 'SELECT * FROM oauth_tokens')),
    ...(await rows(database.pool, 'SELECT * FROM oauth_codes')),
  ]);
  for (const secret of [code, tokens.accessToken, tokens.refreshToken])
    assert.ok(!stored.includes(secret.slice(7, 30)), 'no token text');

  await assert.rejects(
    redeemCode(database.db, {
      code,
      redirectUri: REDIRECT,
      verifier: v,
      clientId,
    }),
    isInvalidGrant,
  );
  assert.equal(
    await findAccessToken(database.db, hashApiKey(tokens.accessToken)),
    null,
    'the first redemption’s tokens are revoked',
  );
  await assert.rejects(
    refreshTokens(database.db, { refreshToken: tokens.refreshToken, clientId }),
    isInvalidGrant,
  );
});

test('a wrong verifier, redirect or client fails without using the code; an expired code fails', async (t) => {
  const { database, clientId, connect } = await setup(t);
  const { code, verifier: v } = await connect();
  for (const bad of [
    { verifier: verifier() },
    { redirectUri: `${REDIRECT}/` },
    { clientId: `app_${'x'.repeat(24)}` },
  ])
    await assert.rejects(
      redeemCode(database.db, {
        code,
        redirectUri: REDIRECT,
        verifier: v,
        clientId,
        ...bad,
      }),
      isInvalidGrant,
    );
  await redeemCode(database.db, {
    code,
    redirectUri: REDIRECT,
    verifier: v,
    clientId,
  });

  const late = await connect(undefined, 'test');
  await assert.rejects(
    redeemCode(database.db, {
      code: late.code,
      redirectUri: REDIRECT,
      verifier: late.verifier,
      clientId,
      now: new Date(Date.now() + 11 * 60_000),
    }),
    isInvalidGrant,
  );
});

test('refresh rotates; a used refresh token again revokes the grant and tells the app', async (t) => {
  const { database, clientId, connect } = await setup(t);
  const { grant, code, verifier: v } = await connect();
  const first = await redeemCode(database.db, {
    code,
    redirectUri: REDIRECT,
    verifier: v,
    clientId,
  });
  const second = await refreshTokens(database.db, {
    refreshToken: first.refreshToken,
    clientId,
  });
  assert.notEqual(second.refreshToken, first.refreshToken);
  assert.ok(await findAccessToken(database.db, hashApiKey(second.accessToken)));
  // Another app's client id can't use it.
  await assert.rejects(
    refreshTokens(database.db, {
      refreshToken: second.refreshToken,
      clientId: `app_${'y'.repeat(24)}`,
    }),
    isInvalidGrant,
  );
  await assert.rejects(
    refreshTokens(database.db, { refreshToken: first.refreshToken, clientId }),
    isInvalidGrant,
  );
  const [row] = await rows(
    database.pool,
    'SELECT revoked_reason FROM oauth_grants WHERE id = $1',
    [grant.uuid],
  );
  assert.equal(row.revoked_reason, 'reuse');
  const found = await findAccessToken(
    database.db,
    hashApiKey(second.accessToken),
  );
  assert.equal(found.refusal, 'GRANT_REVOKED');
  const deliveries = await rows(
    database.pool,
    `SELECT d.event_type, d.mode, d.body, e.app_id FROM webhook_deliveries d
     JOIN webhook_endpoints e ON e.id = d.endpoint_id`,
  );
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].event_type, 'app.authorization.revoked');
  assert.equal(deliveries[0].mode, 'live');
  const body = JSON.parse(deliveries[0].body);
  assert.equal(publicApiEventSchema.safeParse(body).success, true);
  assert.deepEqual(body.data.object, {
    object: 'authorization',
    grant: grant.publicId,
    account: first.account,
    reason: 'reuse',
  });
  assert.equal(body.account, first.account);
});

test('widening scopes keeps the grant; the same or fewer change nothing', async (t) => {
  const { database, app, owner } = await setup(t);
  const one = await startGrant(database.db, {
    app,
    userId: owner,
    mode: 'live',
    scopes: ['pages:read'],
  });
  assert.equal(one.created, true);
  const same = await startGrant(database.db, {
    app,
    userId: owner,
    mode: 'live',
    scopes: ['pages:read'],
  });
  assert.equal(same.uuid, one.uuid);
  assert.equal(same.created, false);
  const wide = await startGrant(database.db, {
    app,
    userId: owner,
    mode: 'live',
    scopes: ['pages:read', 'tips:read'],
  });
  assert.equal(wide.uuid, one.uuid);
  assert.deepEqual(wide.scopes, ['pages:read', 'tips:read']);
});

test('revoking: by the person, by the app (RFC 7009), one event per grant; a suspended app’s tokens are refused', async (t) => {
  const { database, clientId, connect, other, owner } = await setup(t);
  const a = await connect(owner, 'live');
  const b = await connect(other, 'test');
  const ta = await redeemCode(database.db, {
    code: a.code,
    redirectUri: REDIRECT,
    verifier: a.verifier,
    clientId,
  });
  const tb = await redeemCode(database.db, {
    code: b.code,
    redirectUri: REDIRECT,
    verifier: b.verifier,
    clientId,
  });
  // touchGrant marks last use at most once a minute.
  const now = new Date();
  await touchGrant(database.db, a.grant.uuid, now);
  await touchGrant(database.db, a.grant.uuid, new Date(now.getTime() + 1_000));
  const [touched] = await rows(
    database.pool,
    'SELECT last_used_at FROM oauth_grants WHERE id = $1',
    [a.grant.uuid],
  );
  assert.equal(touched.last_used_at.getTime(), now.getTime());

  const listed = await listUserGrants(database.db, owner);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].grant, a.grant.publicId);
  assert.equal(listed[0].appName, 'Example Books');
  assert.equal(listed[0].lastUsedAt, now.toISOString());
  // Not another person's.
  assert.equal(
    await revokeUserGrant(database.db, {
      userId: other,
      grant: a.grant.publicId,
    }),
    false,
  );
  assert.equal(
    await revokeUserGrant(database.db, {
      userId: owner,
      grant: a.grant.publicId,
    }),
    true,
  );
  assert.equal(
    (await findAccessToken(database.db, hashApiKey(ta.accessToken))).refusal,
    'GRANT_REVOKED',
  );
  assert.deepEqual(await listUserGrants(database.db, owner), []);

  // The app revokes with its refresh token; an unknown token is fine too.
  assert.equal(
    await revokeToken(database.db, { token: tb.refreshToken, clientId }),
    true,
  );
  assert.equal(
    await revokeToken(database.db, { token: 'tm_ort_nothing', clientId }),
    false,
  );
  const events = await rows(
    database.pool,
    `SELECT mode, body FROM webhook_deliveries ORDER BY created_at`,
  );
  assert.deepEqual(
    events.map((e) => [e.mode, JSON.parse(e.body).data.object.reason]),
    [
      ['live', 'user'],
      ['test', 'app'],
    ],
  );
  // Revoking again does nothing more.
  await revokeGrant(database.db, { grantUuid: b.grant.uuid, reason: 'app' });
  assert.equal(await database.count('webhook_deliveries'), 2);

  // A suspended app's working tokens are refused as suspended.
  const c = await connect(other, 'live');
  const tc = await redeemCode(database.db, {
    code: c.code,
    redirectUri: REDIRECT,
    verifier: c.verifier,
    clientId,
  });
  await suspendApp(database.db, {
    clientId,
    staffUserId: owner,
    reason: 'Stop.',
  });
  const refused = await findAccessToken(
    database.db,
    hashApiKey(tc.accessToken),
  );
  assert.equal(refused.refusal, 'APP_SUSPENDED');
  // The person sees it as suspended and can remove it.
  const seen = await listUserGrants(database.db, other);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].suspended, true);
  assert.equal(
    await hideUserGrant(database.db, {
      userId: other,
      grant: c.grant.publicId,
    }),
    true,
  );
  assert.deepEqual(await listUserGrants(database.db, other), []);
});

test('an unreviewed app’s live grant for someone else is refused as not reviewed', async (t) => {
  const { database, app, other } = await setup(t);
  // startGrant itself doesn't decide who may connect (the authorize check does); the token check
  // still refuses it if approval is withdrawn later.
  const grant = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'live',
    scopes: ['pages:read'],
  });
  const v = verifier();
  const code = await issueCode(database.db, {
    grantUuid: grant.uuid,
    redirectUri: REDIRECT,
    codeChallenge: challengeOf(v),
    scopes: ['pages:read'],
  });
  const tokens = await redeemCode(database.db, {
    code,
    redirectUri: REDIRECT,
    verifier: v,
    clientId: app.clientId,
  });
  assert.equal(
    (await findAccessToken(database.db, hashApiKey(tokens.accessToken)))
      .refusal,
    'APP_NOT_REVIEWED',
  );
});
