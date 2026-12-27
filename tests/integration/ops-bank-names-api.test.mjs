import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  seedBusiness,
  seedManager,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import { newTotpSecret, totpAt } from '../../packages/domain/dist/index.js';
import {
  MAIL_SEAL_KEY,
  OPS_TOTP_KEY,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

/*
 * The bank-name review queue's staff API (spec 2026-12-09 §3.3-3.4): one list that shows the bank's
 * account name beside the typed legal name (the only place both are shown), an approval that asks a
 * second person, and a refusal one person makes at once with a fresh code and a reason. Made-up
 * names only.
 */

const [, TOBI] = ops.DEMO_PROFILES;
const key = Buffer.from(OPS_TOTP_KEY, 'base64');
const sealing = ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const REASON = 'Checked the name against the ID on a call';

let database;
let stack;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  ops.registerRealSeriousActions();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      BUSINESS_ENABLED: 'true',
    },
  });
});
after(async () => {
  await setSwitch(database.pool, 'you_collect', false);
  await stack?.stop();
  await database.close();
});
beforeEach(async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  await setSwitch(database.pool, 'you_collect', true);
});

const people = new Map();
/** A second person who can approve: an owner with an authenticator and a live grant. */
async function person() {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`bn.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
    [id],
  );
  const secret = newTotpSecret();
  await q(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
    [id, ops.sealSecret(key, secret)],
  );
  const [{ id: sessionId }] = await q(
    `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
    [id, randomBytes(32).toString('hex')],
  );
  await q(
    `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
     VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now())`,
    [id, sessionId, randomBytes(32).toString('hex')],
  );
  people.set(id, { secret });
  return id;
}

const call = (method, path, cookie, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: method === 'GET' ? { cookie } : browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
let phoneSeq = 0;
async function staffWith(permissions) {
  phoneSeq += 1;
  const phone = `+23480388${String(Date.now()).slice(-3)}${String(phoneSeq).padStart(2, '0')}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  if (permissions) {
    const roleId = `role_${randomUUID().slice(0, 8)}`;
    await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [roleId]);
    for (const permission of permissions)
      await q(
        `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
        [roleId, permission],
      );
    await q(
      `UPDATE staff SET role_id = $2 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $1)`,
      [phone, roleId],
    );
  }
  return session.cookie;
}

/** Tobi Adeyemi's page with a bank whose account name only partly matches: one open review. */
async function openReview() {
  await q(`UPDATE profiles SET collect_legal_name = $2 WHERE id = $1`, [
    TOBI.id,
    JSON.stringify({ first: 'Tobi', last: 'Adeyemi' }),
  ]);
  const reference = `dest-${randomUUID().slice(0, 8)}`;
  await q(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code, bank_name, account_last4, status)
     VALUES (gen_random_uuid(), $1, 'mock', $2, '058', 'Pretend Guaranty Bank', '6789', 'pending_review')`,
    [TOBI.id, reference],
  );
  const now = new Date();
  return database.db.transaction((tx) =>
    ops.openBankNameReviewIn(tx, {
      profileId: TOBI.id,
      destinationRef: reference,
      source: 'add',
      outcome: 'partial',
      legalNameDigest: ops.legalNameDigest({ first: 'Tobi', last: 'Adeyemi' }),
      sealedBankName: ops.sealBankName(sealing, 'TOBI NWOSU'),
      now,
    }),
  );
}

/** A business whose bank is in another name: one open review. */
async function businessReview() {
  const { businessId } = await seedBusiness(database);
  await ops.setBusinessBank(database.db, {
    businessId,
    userId: ops.DEMO_PROFILES[0].userId,
    provider: 'mock',
    destinationRef: `dest-${randomUUID().slice(0, 8)}`,
    bankCode: '058',
    bankName: 'Pretend Guaranty Bank',
    last4: '6789',
    status: 'usable',
    bankAccountName: 'FUNKE ADEYEMI',
    sealing,
  });
  const [{ id: reviewId }] = await q(
    `SELECT id FROM collect_bank_name_reviews WHERE business_id = $1`,
    [businessId],
  );
  return { businessId, reviewId };
}
const status = async (reviewId) =>
  (
    await q(`SELECT status FROM collect_bank_name_reviews WHERE id = $1`, [
      reviewId,
    ])
  )[0].status;

test('the queue needs bank_names.review', async () => {
  const viewer = await staffWith(['collect.view']);
  assert.equal(
    (await call('GET', '/v1/ops/collect/bank-names', viewer)).status,
    403,
  );
  const reviewer = await staffWith(['bank_names.review']);
  assert.equal(
    (await call('GET', '/v1/ops/collect/bank-names', reviewer)).status,
    200,
  );
});

test('opening the queue asks for a fresh code: refused without one, works with one', async () => {
  await openReview();
  const cookie = await staffWith(['bank_names.review']);
  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes'`,
  );
  const stale = await call('GET', '/v1/ops/collect/bank-names', cookie);
  assert.equal(stale.status, 403);
  assert.equal((await stale.json()).error.code, 'FRESH_CODE_REQUIRED');
  // A refused read shows nothing and is not counted as a view.
  assert.equal(
    (
      await q(
        `SELECT 1 FROM audit_events WHERE action = 'collect_bank_name.viewed'`,
      )
    ).length,
    0,
  );
  await q(`UPDATE ops_sessions SET last_totp_at = now()`);
  const fresh = await call('GET', '/v1/ops/collect/bank-names', cookie);
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).data.length, 1);
});

test('the queue shows both names side by side', async () => {
  const { reviewId } = await openReview();
  const [{ created_at: openedAt }] = await q(
    `SELECT created_at FROM collect_bank_name_reviews WHERE id = $1`,
    [reviewId],
  );
  const cookie = await staffWith(['bank_names.review']);
  const response = await call('GET', '/v1/ops/collect/bank-names', cookie);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await response.json()).data, [
    {
      kind: 'page',
      reviewId,
      profileId: TOBI.id,
      handle: 'tobi',
      legalName: { first: 'Tobi', last: 'Adeyemi' },
      bankAccountName: 'TOBI NWOSU',
      bankName: 'Pretend Guaranty Bank',
      last4: '6789',
      source: 'add',
      outcome: 'partial',
      openedAt: openedAt.toISOString(),
      withdrawalsHeld: true,
    },
  ]);
  const audit = await q(
    `SELECT reason FROM audit_events WHERE action = 'collect_bank_name.viewed'`,
  );
  assert.equal(audit.length, 1);
  assert.deepEqual(JSON.parse(audit[0].reason), { count: 1 });
  assert.doesNotMatch(audit[0].reason, /NWOSU|Adeyemi|6789/i);
});

test('approve asks a second person', async () => {
  const { reviewId } = await openReview();
  const second = await person();
  const cookie = await staffWith(['bank_names.review']);
  const response = await call(
    'POST',
    `/v1/ops/collect/bank-names/${reviewId}/approve`,
    cookie,
    { reason: REASON },
  );
  assert.equal(response.status, 202);
  const { requestId } = (await response.json()).data;
  assert.ok(requestId);
  assert.equal(await status(reviewId), 'open');
  await ops.approveRequest(database.db, {
    requestId,
    actorId: second,
    code: totpAt(
      people.get(second).secret,
      BigInt(Math.floor(Date.now() / 30_000)),
    ),
    key,
    services: {
      sealing,
      authCodeSecret: 'test-auth-code-secret-of-enough-length',
    },
  });
  assert.equal(await status(reviewId), 'approved');
});

test('refuse acts at once with a fresh code and a reason', async () => {
  const { reviewId } = await openReview();
  const cookie = await staffWith(['bank_names.review']);
  const path = `/v1/ops/collect/bank-names/${reviewId}/refuse`;
  const noReason = await call('POST', path, cookie, {});
  assert.equal(noReason.status, 400);
  assert.equal((await noReason.json()).error.code, 'VALIDATION_FAILED');
  assert.equal(await status(reviewId), 'open');

  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes'`,
  );
  const stale = await call('POST', path, cookie, { reason: REASON });
  assert.equal(stale.status, 403);
  assert.equal((await stale.json()).error.code, 'FRESH_CODE_REQUIRED');
  assert.equal(await status(reviewId), 'open');

  await q(`UPDATE ops_sessions SET last_totp_at = now()`);
  const done = await call('POST', path, cookie, { reason: REASON });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { data: { done: true } });
  assert.equal(await status(reviewId), 'refused');
});

test('refusing twice is refused', async () => {
  const { reviewId } = await openReview();
  const cookie = await staffWith(['bank_names.review']);
  const path = `/v1/ops/collect/bank-names/${reviewId}/refuse`;
  assert.equal(
    (await call('POST', path, cookie, { reason: REASON })).status,
    200,
  );
  const again = await call('POST', path, cookie, { reason: REASON });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, 'COLLECT_ACTION_REFUSED');
});

test('a bad id is 404', async () => {
  const cookie = await staffWith(['bank_names.review']);
  for (const action of ['refuse', 'approve']) {
    const response = await call(
      'POST',
      `/v1/ops/collect/bank-names/not-a-uuid/${action}`,
      cookie,
      { reason: REASON },
    );
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  }
});

// Owner, 27 Dec 2026: a business's bank waits here too, and is decided on its own routes.
const BUSINESS = '/v1/ops/businesses/bank-name-reviews';

test("the queue shows a business's name beside the name at the bank", async () => {
  const { businessId, reviewId } = await businessReview();
  const cookie = await staffWith(['bank_names.review']);
  const [row] = (
    await (await call('GET', '/v1/ops/collect/bank-names', cookie)).json()
  ).data;
  assert.equal(row.kind, 'business');
  assert.equal(row.reviewId, reviewId);
  assert.equal(row.businessId, businessId);
  assert.equal(row.businessName, 'The Yellow Chilli');
  assert.equal(row.bankAccountName, 'FUNKE ADEYEMI');
});

test("approving a business's bank asks a second person", async () => {
  const { reviewId } = await businessReview();
  const second = await person();
  const cookie = await staffWith(['bank_names.review']);
  const response = await call(
    'POST',
    `${BUSINESS}/${reviewId}/approve`,
    cookie,
    { reason: REASON },
  );
  assert.equal(response.status, 202);
  const { requestId } = (await response.json()).data;
  assert.equal(await status(reviewId), 'open');
  await ops.approveRequest(database.db, {
    requestId,
    actorId: second,
    code: totpAt(
      people.get(second).secret,
      BigInt(Math.floor(Date.now() / 30_000)),
    ),
    key,
    services: {
      sealing,
      authCodeSecret: 'test-auth-code-secret-of-enough-length',
    },
  });
  assert.equal(await status(reviewId), 'approved');
});

test("one of the business's own managers can't ask to approve its bank", async () => {
  const { businessId, reviewId } = await businessReview();
  await person();
  const cookie = await staffWith(['bank_names.review']);
  const [{ user_id: userId }] = await q(
    `SELECT user_id FROM ops_sessions ORDER BY created_at DESC LIMIT 1`,
  );
  await seedManager(database, { businessId, userId });
  const response = await call(
    'POST',
    `${BUSINESS}/${reviewId}/approve`,
    cookie,
    { reason: REASON },
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'APPROVAL_SUBJECT');
  assert.equal(await status(reviewId), 'open');
});

test("refusing a business's bank needs the permission, a reason and a fresh code", async () => {
  const { businessId, reviewId } = await businessReview();
  const path = `${BUSINESS}/${reviewId}/refuse`;
  const viewer = await staffWith(['businesses.manage']);
  assert.equal(
    (await call('POST', path, viewer, { reason: REASON })).status,
    403,
  );
  const cookie = await staffWith(['bank_names.review']);
  assert.equal((await call('POST', path, cookie, {})).status, 400);
  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes'`,
  );
  const stale = await call('POST', path, cookie, { reason: REASON });
  assert.equal(stale.status, 403);
  assert.equal((await stale.json()).error.code, 'FRESH_CODE_REQUIRED');
  assert.equal(await status(reviewId), 'open');
  await q(`UPDATE ops_sessions SET last_totp_at = now()`);
  const done = await call('POST', path, cookie, { reason: REASON });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { data: { done: true } });
  assert.equal(await status(reviewId), 'refused');
  assert.deepEqual(
    await q(
      `SELECT id FROM payout_destinations WHERE business_id = $1 AND replaced_at IS NULL`,
      [businessId],
    ),
    [],
  );
});

test("one kind of review can't be decided on another kind's route; a bad id is 404", async () => {
  const { reviewId: page } = await openReview();
  const { reviewId: business } = await businessReview();
  const cookie = await staffWith(['bank_names.review']);
  const crossed = [
    `${BUSINESS}/${page}`,
    `/v1/ops/collect/bank-names/${business}`,
  ];
  for (const path of crossed)
    for (const action of ['refuse', 'approve']) {
      const response = await call('POST', `${path}/${action}`, cookie, {
        reason: REASON,
      });
      assert.ok([404, 409].includes(response.status), `${path} ${action}`);
    }
  assert.equal(await status(page), 'open');
  assert.equal(await status(business), 'open');
  for (const action of ['refuse', 'approve'])
    assert.equal(
      (
        await call('POST', `${BUSINESS}/not-a-uuid/${action}`, cookie, {
          reason: REASON,
        })
      ).status,
      404,
    );
});
