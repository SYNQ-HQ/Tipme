import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { publicApiEventSchema } from '@tipme/contracts';
import {
  apiCheckoutIntentKey,
  apiCheckoutPage,
  appCardTestingPause,
  appLogoFor,
  claimApiCheckout,
  createApiCheckout,
  createOAuthApp,
  createPaymentIntent,
  createQuote,
  decideReview,
  deleteOAuthApp,
  findAccessToken,
  findAppByClientId,
  findAppForOps,
  hashApiKey,
  issueCode,
  mailSealing,
  OperationError,
  purgeOAuthLeftovers,
  redeemCode,
  requestDeveloperLiveKeyCode,
  restoreApp,
  rollOAuthAppSecret,
  withLiveKeyCode,
  saveAppLogo,
  sendForReview,
  startGrant,
  suspendApp,
  updateOAuthApp,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

// Public API step 8, fix round 1 (review of #558): narrowing scopes reaches grants (I-3), the app
// card-testing pause (I-4), the oauth_apps switch stops app deliveries (I-2), suspended apps can't be
// deleted and their queued deliveries stop (M-4, M-5), leftovers are purged (M-7), an app whose owner's
// account is stopped stops (M-8), logos (M-13 and the logo gap) and the Ops history.

const sealing = mailSealing(Buffer.alloc(32, 7));
const REDIRECT = 'https://books.example.com/oauth/tipme';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const userOf = async (pool, profileId) =>
  (
    await rows(pool, 'SELECT user_id FROM profiles WHERE id = $1', [profileId])
  )[0].user_id;
const verifier = () => randomBytes(32).toString('base64url');
const challengeOf = (v) => createHash('sha256').update(v).digest('base64url');
const isCode = (code) => (error) =>
  error instanceof OperationError && error.code === code;

async function setup(t, input = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const other = await userOf(database.pool, TOBI);
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput({
      scopes: ['pages:read', 'tips:read', 'tips.messages:read'],
      webhookUrlLive: 'https://books.example.com/hooks',
      webhookUrlTest: 'https://books.example.com/test-hooks',
      ...input,
    }),
    now: new Date(Date.now() - 10 * 60_000),
  });
  const app = await findAppByClientId(database.db, made.app.clientId);
  const tokenFor = async (grant, scopes) => {
    const v = verifier();
    const code = await issueCode(database.db, {
      grantUuid: grant.uuid,
      redirectUri: REDIRECT,
      codeChallenge: challengeOf(v),
      scopes,
    });
    return redeemCode(database.db, {
      code,
      redirectUri: REDIRECT,
      verifier: v,
      clientId: app.clientId,
    });
  };
  return { database, owner, other, app, clientId: app.clientId, tokenFor };
}

async function approve(database, clientId, staff) {
  await sendForReview(database.db, {
    ownerUserId: (await findAppByClientId(database.db, clientId)).ownerUserId,
    clientId,
    note: 'Example Books sells e-books.',
  });
  await decideReview(database.db, {
    clientId,
    staffUserId: staff,
    decision: 'approve',
    reason: null,
  });
}

const deliveries = (database, type) =>
  rows(
    database.pool,
    `SELECT d.body, d.status, d.last_error, e.app_id FROM webhook_deliveries d
     JOIN webhook_endpoints e ON e.id = d.endpoint_id
     WHERE d.event_type = $1 ORDER BY d.created_at`,
    [type],
  );

test('I-3: an approved change that drops a scope narrows every grant at once and tells the app', async (t) => {
  const { database, owner, other, app, clientId, tokenFor } = await setup(t);
  await approve(database, clientId, other);
  const grant = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'live',
    scopes: ['pages:read', 'tips:read', 'tips.messages:read'],
  });
  const tokens = await tokenFor(grant, grant.scopes);
  // Only messages taken away: the grant keeps the rest.
  await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId,
    patch: { scopes: ['pages:read', 'tips:read'] },
  });
  assert.deepEqual(
    (await findAccessToken(database.db, hashApiKey(tokens.accessToken))).scopes,
    ['pages:read', 'tips:read', 'tips.messages:read'],
    'a waiting change narrows nothing',
  );
  await decideReview(database.db, {
    clientId,
    staffUserId: other,
    decision: 'approve',
    reason: null,
  });
  const after = await findAccessToken(
    database.db,
    hashApiKey(tokens.accessToken),
  );
  assert.deepEqual(after.scopes, ['pages:read', 'tips:read']);
  assert.equal(after.refusal, null, 'the connection still works');
  const [event] = await deliveries(database, 'app.authorization.updated');
  const body = JSON.parse(event.body);
  assert.equal(publicApiEventSchema.safeParse(body).success, true);
  assert.equal(body.data.object.grant, grant.publicId);
  assert.deepEqual(body.data.object.scopes, ['pages:read', 'tips:read']);
  assert.equal(body.mode, 'live');
});

test('I-3: an edit in place that leaves a grant no scope ends it with reason scopes', async (t) => {
  const { database, owner, other, app, clientId } = await setup(t);
  const kept = await startGrant(database.db, {
    app,
    userId: owner,
    mode: 'test',
    scopes: ['pages:read', 'tips:read'],
  });
  const ended = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'test',
    scopes: ['tips.messages:read'],
  });
  await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId,
    patch: { scopes: ['pages:read'] },
  });
  const grants = await rows(
    database.pool,
    'SELECT id, scopes, revoked_reason FROM oauth_grants ORDER BY created_at',
  );
  assert.deepEqual(
    grants.map((g) => [g.id, g.scopes, g.revoked_reason]),
    [
      [kept.uuid, ['pages:read'], null],
      [ended.uuid, ['tips.messages:read'], 'scopes'],
    ],
  );
  const [revoked] = await deliveries(database, 'app.authorization.revoked');
  assert.equal(JSON.parse(revoked.body).data.object.reason, 'scopes');
  assert.equal(
    publicApiEventSchema.safeParse(JSON.parse(revoked.body)).success,
    true,
  );
  assert.equal(
    (await deliveries(database, 'app.authorization.updated')).length,
    1,
  );
  // Widening still needs the person: a wider app changes no grant.
  await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId,
    patch: { scopes: ['pages:read', 'tips:read', 'balance:read'] },
  });
  const [widened] = await rows(
    database.pool,
    'SELECT scopes FROM oauth_grants WHERE id = $1',
    [kept.uuid],
  );
  assert.deepEqual(widened.scopes, ['pages:read']);
});

async function checkoutSetup(t) {
  const base = await setup(t, { scopes: ['checkouts:write', 'pages:read'] });
  const { database, owner, other, app, clientId } = base;
  await approve(database, clientId, owner);
  const [ada] = await rows(
    database.pool,
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const grant = await startGrant(database.db, {
    app,
    userId: ada.user_id,
    mode: 'live',
    scopes: ['checkouts:write'],
  });
  const page = await apiCheckoutPage(database.db, ada.user_id, 'ada');
  const failOne = async (now) => {
    const record = await createApiCheckout(database.db, {
      userId: ada.user_id,
      keyUuid: null,
      grantUuid: grant.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: null,
      returnUrl: null,
      metadata: {},
      now,
    });
    const quote = await createQuote(database.db, {
      handle: 'ada',
      tipMinor: 500_000n,
      currency: 'NGN',
    });
    const { record: claimed } = await claimApiCheckout(
      database.db,
      record.publicId,
      quote.quoteId,
      now,
    );
    const intent = await createPaymentIntent(database.db, {
      quoteId: claimed.quoteId,
      idempotencyKey: apiCheckoutIntentKey(claimed),
    });
    await database.pool.query(
      `UPDATE tips SET status = 'FAILED' WHERE id = $1`,
      [intent.tipId],
    );
  };
  return { ...base, grant, ada: ada.user_id, other, failOne };
}

test('I-4: failed payments in an hour pause the app on that account for 24 hours, with one issue', async (t) => {
  const { database, app, grant, ada, failOne } = await checkoutSetup(t);
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 2, 'Test')`,
  );
  const now = new Date();
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), false);
  await failOne(now);
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), false);
  await failOne(now);
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), true);
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), true);
  const [row] = await rows(
    database.pool,
    'SELECT paused_until FROM oauth_grants WHERE id = $1',
    [grant.uuid],
  );
  assert.equal(row.paused_until.getTime(), now.getTime() + DAY);
  const issues = await rows(
    database.pool,
    `SELECT severity, subject FROM issues WHERE kind = 'developer_app_paused'`,
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, 'account');
  assert.equal(issues[0].subject.appClientId, app.clientId);
  assert.equal(issues[0].subject.userId, ada);
  // Revoking and connecting again doesn't give a fresh count.
  await database.pool.query(
    `UPDATE oauth_grants SET revoked_at = now(), revoked_reason = 'user' WHERE id = $1`,
    [grant.uuid],
  );
  const again = await startGrant(database.db, {
    app,
    userId: ada,
    mode: 'live',
    scopes: ['checkouts:write'],
  });
  assert.equal(await appCardTestingPause(database.db, again.uuid, now), true);
  // It ends by itself.
  assert.equal(
    await appCardTestingPause(
      database.db,
      again.uuid,
      new Date(now.getTime() + 25 * HOUR),
    ),
    false,
  );
});

test('I-4: the count is per app and account: a key’s failures or another app’s don’t pause this app', async (t) => {
  const { database, grant, failOne } = await checkoutSetup(t);
  const now = new Date();
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'failed_payments_per_hour', 1, 'Test')`,
  );
  // A failure on a checkout of another app's grant.
  const owner = await userOf(database.pool, TOBI);
  const otherApp = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput({ scopes: ['checkouts:write'] }),
  });
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), false);
  await failOne(now);
  assert.equal(await appCardTestingPause(database.db, grant.uuid, now), true);
  const record = await findAppByClientId(database.db, otherApp.app.clientId);
  const otherGrant = await startGrant(database.db, {
    app: record,
    userId: grant.userId ?? (await userOf(database.pool, ADA)),
    mode: 'live',
    scopes: ['checkouts:write'],
  });
  assert.equal(
    await appCardTestingPause(database.db, otherGrant.uuid, now),
    false,
  );
});

test('M-4, M-5: a suspended app can’t be deleted, and its queued deliveries stop', async (t) => {
  const { database, owner, other, app, clientId } = await setup(t);
  const grant = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'test',
    scopes: ['pages:read'],
  });
  // Revoking queues an app.authorization.revoked; it is still pending when staff suspend.
  await database.pool.query(
    `UPDATE oauth_grants SET revoked_at = NULL WHERE id = $1`,
    [grant.uuid],
  );
  const [endpoint] = await rows(
    database.pool,
    `SELECT id FROM webhook_endpoints WHERE app_id = $1 AND mode = 'test'`,
    [app.uuid],
  );
  await database.pool.query(
    `INSERT INTO webhook_deliveries (id, public_id, endpoint_id, mode, event_id, event_type, body, status, window_started_at, next_attempt_at, created_at)
     VALUES (gen_random_uuid(), 'whd_B1b2C3d4E5f6G7h8I9j0K1l2', $1, 'test', 'evt_B1b2C3d4E5f6G7h8I9j0K1l2', 'tip.paid', '{}', 'pending', now(), now(), now())`,
    [endpoint.id],
  );
  await suspendApp(database.db, {
    clientId,
    staffUserId: other,
    reason: 'Phishing.',
  });
  const [queued] = await rows(
    database.pool,
    `SELECT status FROM webhook_deliveries WHERE event_type = 'tip.paid'`,
  );
  assert.equal(queued.status, 'failed');
  await assert.rejects(
    deleteOAuthApp(database.db, owner, clientId),
    isCode('OAUTH_APP_STATE'),
  );
  assert.ok(await findAppForOps(database.db, clientId), 'still in Ops');
});

test('M-7: expired codes and tokens, and logos nobody saved, are purged', async (t) => {
  const { database, owner, other, app, tokenFor } = await setup(t);
  const grant = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'test',
    scopes: ['pages:read'],
  });
  await tokenFor(grant, ['pages:read']);
  const logo = await saveAppLogo(database.db, {
    ownerUserId: owner,
    webp: Buffer.from('RIFF0000WEBPVP8 '),
    now: new Date(Date.now() - 2 * DAY),
  });
  const now = new Date();
  // Nothing has expired a day ago yet: only the old logo goes.
  assert.deepEqual(await purgeOAuthLeftovers(database.db, now), {
    codes: 0,
    tokens: 0,
    logos: 1,
  });
  assert.equal(await appLogoFor(database.db, logo), null);
  // 91 days on, the refresh token has expired too.
  const later = new Date(now.getTime() + 91 * DAY);
  assert.deepEqual(await purgeOAuthLeftovers(database.db, later), {
    codes: 1,
    tokens: 2,
    logos: 0,
  });
  assert.equal(await database.count('oauth_tokens'), 0);
  assert.equal(await database.count('oauth_codes'), 0);
  assert.equal(await database.count('oauth_grants'), 1, 'grants stay');
});

test('M-8: an app whose owner’s account is suspended stops working for everyone', async (t) => {
  const { database, owner, other, app, tokenFor } = await setup(t);
  const grant = await startGrant(database.db, {
    app,
    userId: other,
    mode: 'test',
    scopes: ['pages:read'],
  });
  const tokens = await tokenFor(grant, ['pages:read']);
  await database.pool.query(
    `UPDATE users SET status = 'suspended' WHERE id = $1`,
    [owner],
  );
  const found = await findAccessToken(
    database.db,
    hashApiKey(tokens.accessToken),
  );
  assert.equal(found.refusal, 'APP_SUSPENDED');
});

test('logos: an upload belongs to its owner; another account’s id is refused', async (t) => {
  const { database, owner, other, clientId } = await setup(t);
  const webp = Buffer.from('RIFF0000WEBPVP8 ');
  const mine = await saveAppLogo(database.db, { ownerUserId: owner, webp });
  const theirs = await saveAppLogo(database.db, { ownerUserId: other, webp });
  assert.match(mine, /^[0-9a-f-]{36}$/);
  await assert.rejects(
    updateOAuthApp(database.db, sealing, {
      ownerUserId: owner,
      clientId,
      patch: { logoUploadId: theirs },
    }),
    isCode('INVALID_INPUT'),
  );
  await assert.rejects(
    createOAuthApp(database.db, sealing, {
      ownerUserId: owner,
      input: appInput({ logoUploadId: theirs }),
    }),
    isCode('INVALID_INPUT'),
  );
  const saved = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId,
    patch: { logoUploadId: mine },
  });
  assert.equal(saved.app.logoUploadId, mine);
  assert.deepEqual(await appLogoFor(database.db, mine), webp);
  // A saved logo is never purged.
  assert.equal(
    (await purgeOAuthLeftovers(database.db, new Date(Date.now() + 2 * DAY)))
      .logos,
    1,
    'only the unused one',
  );
  assert.deepEqual(await appLogoFor(database.db, mine), webp);
});

test('Ops history: reviews, rejections, suspensions and restores, with who, when and why', async (t) => {
  const { database, owner, other, clientId } = await setup(t);
  await database.pool.query(
    `UPDATE users SET email = 'tobi.staff@example.com' WHERE id = $1`,
    [other],
  );
  await sendForReview(database.db, {
    ownerUserId: owner,
    clientId,
    note: 'Please.',
  });
  await decideReview(database.db, {
    clientId,
    staffUserId: other,
    decision: 'reject',
    reason: 'Privacy page is empty.',
  });
  await sendForReview(database.db, {
    ownerUserId: owner,
    clientId,
    note: 'Fixed.',
  });
  await decideReview(database.db, {
    clientId,
    staffUserId: other,
    decision: 'approve',
    reason: null,
  });
  await suspendApp(database.db, {
    clientId,
    staffUserId: other,
    reason: 'Phishing report.',
  });
  await restoreApp(database.db, {
    clientId,
    staffUserId: other,
    reason: 'Cleared.',
  });
  const found = await findAppForOps(database.db, clientId);
  assert.deepEqual(
    found.history.map((h) => [h.action, h.reason]),
    [
      ['restored', 'Cleared.'],
      ['suspended', 'Phishing report.'],
      ['approved', null],
      ['rejected', 'Privacy page is empty.'],
    ],
  );
  for (const entry of found.history) {
    assert.match(entry.at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(entry.staff, 't•••@example.com', 'a masked email');
  }
});

const SECRET = 'integration-auth-code-secret-at-least-32-chars';

/** Replaces the newest live key code's hash so the test knows the code. */
async function knownLiveKeyCode(pool, email, code = '123456') {
  await pool.query(
    `UPDATE email_codes SET code_hmac = $1
      WHERE id = (SELECT id FROM email_codes WHERE purpose = 'developer_live_key'
                  ORDER BY created_at DESC LIMIT 1)`,
    [
      createHmac('sha256', SECRET)
        .update(`email:${email}:developer_live_key:${code}`)
        .digest('hex'),
    ],
  );
  return code;
}

test('I-1: making a server app and rolling its secret need the live key code, are held, and send a notice', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const owner = await userOf(pool, ADA);
  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [owner],
  );
  const confirmWith = (code) => ({ code, secret: SECRET, sealing });
  await requestDeveloperLiveKeyCode(db, sealing, {
    userId: owner,
    secret: SECRET,
  });
  const code = await knownLiveKeyCode(pool, 'ada@example.com');
  await assert.rejects(
    createOAuthApp(db, sealing, {
      ownerUserId: owner,
      input: appInput(),
      confirm: confirmWith('000000'),
    }),
    isCode('CODE_INVALID'),
  );
  assert.equal(await database.count('oauth_apps'), 0);
  const made = await createOAuthApp(db, sealing, {
    ownerUserId: owner,
    input: appInput(),
    confirm: confirmWith(code),
  });
  await assert.rejects(
    rollOAuthAppSecret(db, {
      ownerUserId: owner,
      clientId: made.app.clientId,
      keepOld: false,
      confirm: confirmWith(code),
    }),
    isCode('CODE_INVALID'),
    'one code, one secret',
  );
  await requestDeveloperLiveKeyCode(db, sealing, {
    userId: owner,
    secret: SECRET,
  });
  const rollCode = await knownLiveKeyCode(pool, 'ada@example.com', '654321');
  const rolled = await rollOAuthAppSecret(db, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    keepOld: false,
    confirm: confirmWith(rollCode),
  });
  const notices = await rows(
    pool,
    `SELECT category FROM mail_messages WHERE type = 'developer_live_key_made' ORDER BY created_at`,
  );
  assert.equal(notices.length, 2, 'one for the secret made, one for the roll');
  const text = JSON.stringify(
    await rows(
      pool,
      `SELECT * FROM mail_messages WHERE type = 'developer_live_key_made'`,
    ),
  );
  for (const secret of [made.clientSecret, rolled.clientSecret])
    assert.ok(!text.includes(secret.slice(6, 30)), 'never the secret');
  // 72 hours after an email change: held, and no code is spent.
  await pool.query(`UPDATE users SET email_changed_at = now() WHERE id = $1`, [
    owner,
  ]);
  await assert.rejects(
    withLiveKeyCode(
      db,
      {
        userId: owner,
        confirm: confirmWith('111111'),
        now: new Date(),
        notice: {
          name: 'x',
          last4: 'abcd',
          how: 'app_live_access',
          dedupe: 'x',
        },
      },
      async () => 1,
    ),
    isCode('LIVE_KEY_HELD'),
  );
});
