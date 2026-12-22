import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createOAuthApp,
  decideReview,
  deleteOAuthApp,
  findAppByClientId,
  findOwnerApp,
  hashApiKey,
  listOwnerApps,
  listReviewQueue,
  listWebhookEndpoints,
  mailSealing,
  OperationError,
  restoreApp,
  rollOAuthAppSecret,
  sendForReview,
  startGrant,
  suspendApp,
  updateOAuthApp,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

// Public API step 8, Task 3 (plan 2026-12-19-public-api-step8-oauth): OAuth apps in the database.

const sealing = mailSealing(Buffer.alloc(32, 7));
const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const userOf = async (pool, profileId) =>
  (
    await rows(pool, 'SELECT user_id FROM profiles WHERE id = $1', [profileId])
  )[0].user_id;

async function staffOf(database) {
  return userOf(database.pool, TOBI);
}

test('a server app gets a client id and a secret shown once; a public app gets none', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput(),
  });
  assert.match(made.app.clientId, /^app_[0-9A-Za-z]{24}$/);
  assert.match(made.clientSecret, /^tm_cs_[0-9A-Za-z]{43}$/);
  assert.equal(made.app.secretLast4, made.clientSecret.slice(-4));
  assert.equal(made.app.reviewState, 'draft');
  const stored = await rows(database.pool, 'SELECT * FROM oauth_apps');
  assert.ok(
    !JSON.stringify(stored).includes(made.clientSecret.slice(6, 30)),
    'no secret text',
  );
  assert.ok(stored[0].client_secret_hash.equals(hashApiKey(made.clientSecret)));

  // Free holds 1 app; delete it and there is room again.
  await assert.rejects(
    createOAuthApp(database.db, sealing, {
      ownerUserId: owner,
      input: appInput({ kind: 'public' }),
    }),
    (error) =>
      error instanceof OperationError && error.code === 'APP_LIMIT_REACHED',
  );
  await deleteOAuthApp(database.db, owner, made.app.clientId);
  const pub = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput({ kind: 'public' }),
  });
  assert.equal(pub.clientSecret, null);
  assert.equal(pub.app.secretLast4, null);
  const list = await listOwnerApps(database.db, owner);
  assert.equal(list.apps.length, 1);
  assert.equal(list.limit, 1);
  assert.equal(list.plan, 'free');
  assert.equal(await findOwnerApp(database.db, owner, made.app.clientId), null);
  // Another account never finds it.
  assert.equal(
    await findOwnerApp(
      database.db,
      await userOf(database.pool, TOBI),
      pub.app.clientId,
    ),
    null,
  );
});

test('app webhooks: one per mode, a secret shown once, never in the owner’s Webhooks list', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput({ webhookUrlLive: 'https://books.example.com/hooks' }),
  });
  assert.match(made.webhookSecrets.live, /^tm_whsec_/);
  assert.equal(made.webhookSecrets.test, undefined);
  assert.equal(made.app.webhooks.live.url, 'https://books.example.com/hooks');
  assert.equal(made.app.webhooks.test, null);
  assert.deepEqual(await listWebhookEndpoints(database.db, owner, 'live'), []);
  // The same URL again changes nothing and shows no secret; a new one keeps the endpoint.
  const same = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    patch: { webhookUrlLive: 'https://books.example.com/hooks' },
  });
  assert.deepEqual(same.webhookSecrets, {});
  const moved = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    patch: {
      webhookUrlLive: 'https://books.example.com/hooks2',
      webhookUrlTest: 'https://books.example.com/test-hooks',
    },
  });
  assert.match(moved.webhookSecrets.test, /^tm_whsec_/);
  assert.equal(moved.webhookSecrets.live, undefined);
  assert.equal(moved.app.webhooks.live.url, 'https://books.example.com/hooks2');
  const off = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    patch: { webhookUrlLive: null },
  });
  assert.equal(off.app.webhooks.live, null);
  // A webhook URL must be https on a public host, even for test.
  await assert.rejects(
    updateOAuthApp(database.db, sealing, {
      ownerUserId: owner,
      clientId: made.app.clientId,
      patch: { webhookUrlTest: 'https://localhost/hooks' },
    }),
    (error) =>
      error instanceof OperationError && error.code === 'INVALID_INPUT',
  );
});

test('review: send, approve; a reviewed app’s reviewed fields wait as a revision', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const staff = await staffOf(database);
  const { app } = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput(),
  });
  await sendForReview(database.db, {
    ownerUserId: owner,
    clientId: app.clientId,
    note: 'Example Books sells e-books.',
  });
  // Editing while under review takes it out of the queue.
  const edited = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: app.clientId,
    patch: { description: 'Books' },
  });
  assert.equal(
    edited.app.reviewState,
    'under',
    'a description edit keeps it queued',
  );
  const renamed = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: app.clientId,
    patch: { name: 'Example Books 2' },
  });
  assert.equal(renamed.app.reviewState, 'draft');
  await sendForReview(database.db, {
    ownerUserId: owner,
    clientId: app.clientId,
    note: 'Again.',
  });
  const queue = await listReviewQueue(database.db, { state: 'under' });
  assert.deepEqual(
    queue.map((a) => a.clientId),
    [app.clientId],
  );
  // A reject needs a reason.
  await assert.rejects(
    decideReview(database.db, {
      clientId: app.clientId,
      staffUserId: staff,
      decision: 'reject',
      reason: '',
    }),
    (error) =>
      error instanceof OperationError && error.code === 'INVALID_INPUT',
  );
  await decideReview(database.db, {
    clientId: app.clientId,
    staffUserId: staff,
    decision: 'approve',
    reason: null,
  });
  const reviewed = await findOwnerApp(database.db, owner, app.clientId);
  assert.equal(reviewed.reviewState, 'reviewed');
  assert.ok(reviewed.reviewedAt);
  const [audit] = await rows(
    database.pool,
    `SELECT action, permission, subject_id FROM audit_events WHERE action LIKE 'developer_app.%' ORDER BY created_at DESC LIMIT 1`,
  );
  assert.deepEqual(audit, {
    action: 'developer_app.approved',
    permission: 'developers.manage',
    subject_id: app.clientId,
  });

  // A scope change on a reviewed app waits; the reviewed scopes stay in force.
  const wait = await updateOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    clientId: app.clientId,
    patch: {
      scopes: ['pages:read', 'tips:read', 'balance:read'],
      description: 'Now',
    },
  });
  assert.equal(wait.app.reviewState, 'reviewed');
  assert.deepEqual(wait.app.scopes, ['pages:read', 'tips:read']);
  assert.equal(wait.app.description, 'Now', 'other fields save at once');
  assert.deepEqual(wait.app.pendingRevision.scopes, [
    'pages:read',
    'tips:read',
    'balance:read',
  ]);
  assert.deepEqual(
    (await listReviewQueue(database.db, { state: 'under' })).map(
      (a) => a.clientId,
    ),
    [app.clientId],
    'changes waiting are in the queue',
  );
  assert.deepEqual(
    (await findAppByClientId(database.db, app.clientId)).scopes,
    ['pages:read', 'tips:read'],
  );
  await decideReview(database.db, {
    clientId: app.clientId,
    staffUserId: staff,
    decision: 'approve',
    reason: null,
  });
  const after = await findOwnerApp(database.db, owner, app.clientId);
  assert.deepEqual(after.scopes, ['pages:read', 'tips:read', 'balance:read']);
  assert.equal(after.pendingRevision, null);
});

test('roll: a new secret once; the old one kept 24 hours or stopped now', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput(),
  });
  const now = new Date();
  const kept = await rollOAuthAppSecret(database.db, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    keepOld: true,
    now,
  });
  assert.notEqual(kept.clientSecret, made.clientSecret);
  const record = await findAppByClientId(database.db, made.app.clientId);
  assert.ok(record.clientSecretHash.equals(hashApiKey(kept.clientSecret)));
  assert.ok(record.previousSecretHash.equals(hashApiKey(made.clientSecret)));
  assert.equal(
    record.previousSecretUntil.getTime(),
    now.getTime() + 24 * 3_600_000,
  );
  await rollOAuthAppSecret(database.db, {
    ownerUserId: owner,
    clientId: made.app.clientId,
    keepOld: false,
  });
  const stopped = await findAppByClientId(database.db, made.app.clientId);
  assert.equal(stopped.previousSecretHash, null);
});

test('suspend cuts every grant; restore brings back only what the suspension cut', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const owner = await userOf(database.pool, ADA);
  const other = await userOf(database.pool, TOBI);
  const staff = other;
  const { app } = await createOAuthApp(database.db, sealing, {
    ownerUserId: owner,
    input: appInput(),
  });
  const record = await findAppByClientId(database.db, app.clientId);
  const live = await startGrant(database.db, {
    app: record,
    userId: owner,
    mode: 'live',
    scopes: ['pages:read'],
  });
  const test = await startGrant(database.db, {
    app: record,
    userId: other,
    mode: 'test',
    scopes: ['pages:read'],
  });
  await assert.rejects(
    suspendApp(database.db, {
      clientId: app.clientId,
      staffUserId: staff,
      reason: '',
    }),
    (error) =>
      error instanceof OperationError && error.code === 'INVALID_INPUT',
  );
  await suspendApp(database.db, {
    clientId: app.clientId,
    staffUserId: staff,
    reason: 'Pretends to be another company’s app.',
  });
  const grants = await rows(
    database.pool,
    'SELECT id, revoked_reason FROM oauth_grants ORDER BY created_at',
  );
  assert.deepEqual(
    grants.map((g) => g.revoked_reason),
    ['suspended', 'suspended'],
  );
  const suspended = await findOwnerApp(database.db, owner, app.clientId);
  assert.equal(suspended.reviewState, 'suspended');
  assert.equal(suspended.reviewReason, 'Pretends to be another company’s app.');
  // No app.authorization.revoked for a suspension (the app is stopped).
  assert.equal(await database.count('webhook_deliveries'), 0);
  // A suspended app can't be sent for review again.
  await assert.rejects(
    sendForReview(database.db, {
      ownerUserId: owner,
      clientId: app.clientId,
      note: 'Please',
    }),
    (error) =>
      error instanceof OperationError && error.code === 'OAUTH_APP_STATE',
  );
  await restoreApp(database.db, {
    clientId: app.clientId,
    staffUserId: staff,
    reason: 'Cleared up.',
  });
  const back = await rows(
    database.pool,
    'SELECT id, revoked_at FROM oauth_grants ORDER BY created_at',
  );
  assert.deepEqual(
    back.map((g) => [g.id, g.revoked_at]),
    [
      [live.uuid, null],
      [test.uuid, null],
    ],
  );
  assert.equal(
    (await findOwnerApp(database.db, owner, app.clientId)).reviewState,
    'draft',
    'back to the state before the suspension',
  );
});
