import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  Redis,
  REDIS_URL,
  WEB,
  browserHeaders,
  openEventStream,
  opsSignIn,
  signIn,
  startStack,
} from './helpers.mjs';

// Account reset routes (spec 2026-11-27 §5, plan Task 14). Staff start, read and cancel a reset from
// the ops Pages screen (accounts.reset; the POSTs take a fresh code). The person previews, confirms
// or declines it from the emailed link, signed in, with the token in the body only. A reset page
// that isn't live again answers "not set up yet", and so do its old usernames, naming nothing.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const STAFF_PHONE = '+2348031300099';
const sealing = ops.mailSealing(Buffer.alloc(32, 7));
let database;
let stack;
let staff;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '10000',
      LIVE_UPDATES_ENABLED: 'true',
      LIVE_HEARTBEAT_MS: '1000',
      RATE_LIMIT_LIVE_CONNECT_PER_MIN: '100000',
    },
  });
  staff = await opsSignIn(stack.api, database.db, STAFF_PHONE);
});
after(async () => {
  await stack.stop();
  await database.close();
});

const REASON = 'They asked by email to start their page again';
const call = (method, path, cookie, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    redirect: 'manual',
    headers:
      method === 'GET' ? (cookie ? { cookie } : {}) : browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (response) => (await response.json()).data;
const errorOf = async (response) => (await response.json()).error;
const q = async (text, values) =>
  (await database.pool.query(text, values)).rows;
let phones = 0;
const nextPhone = () => `+23480313001${String(phones++).padStart(2, '0')}`;

/** A signed-in person with a live page and a verified email. */
async function person(handle) {
  const phone = nextPhone();
  const { cookie } = await signIn(stack.api, phone);
  assert.equal(
    (await call('POST', '/v1/me/page', cookie, { handle })).status,
    201,
  );
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE phone_e164 = $1`,
    [phone, `${handle}@example.com`],
  );
  await q(
    `UPDATE profiles SET page_state = 'live', bio = 'My old bio'
      WHERE handle_lower = $1`,
    [handle],
  );
  const [{ userId, profileId }] = await q(
    `SELECT u.id AS "userId", p.id AS "profileId"
       FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.phone_e164 = $1`,
    [phone],
  );
  return { phone, cookie, userId, profileId, handle };
}

const start = (profileId, cookie = staff.cookie) =>
  call('POST', `/v1/ops/pages/${profileId}/reset`, cookie, { reason: REASON });
const card = (profileId, cookie = staff.cookie) =>
  call('GET', `/v1/ops/pages/${profileId}/reset`, cookie);
const cancel = (profileId, resetId, cookie = staff.cookie) =>
  call('POST', `/v1/ops/pages/${profileId}/reset/cancel`, cookie, {
    reason: 'They changed their mind on the phone',
    resetId,
  });
const preview = (token, cookie) =>
  call('POST', '/v1/me/account-reset/preview', cookie, { token });
const confirm = (token, cookie) =>
  call('POST', '/v1/me/account-reset/confirm', cookie, { token });
const decline = (token, cookie) =>
  call('POST', '/v1/me/account-reset/decline', cookie, { token });

async function tokenOf(resetId) {
  const [mail] = await q(
    `SELECT data_sealed FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${resetId}`],
  );
  return JSON.parse(ops.openSecret(sealing.key, mail.data_sealed)).token;
}

/** Starts a reset for the person through the route; answers its body and the emailed token. */
async function started(someone) {
  const response = await start(someone.profileId);
  assert.equal(response.status, 201);
  const body = await json(response);
  return { ...body, token: await tokenOf(body.resetId) };
}

/** A staff member on a role without accounts.reset, signed in with a live grant. */
async function staffWithout() {
  const phone = '+2348031300098';
  const other = await opsSignIn(stack.api, database.db, phone);
  await q(
    `INSERT INTO roles (id, name) VALUES ('no_resets', 'no_resets') ON CONFLICT DO NOTHING`,
  );
  await q(
    `INSERT INTO role_permissions (role_id, permission) VALUES ('no_resets', 'search.view') ON CONFLICT DO NOTHING`,
  );
  await q(
    `UPDATE staff SET role_id = 'no_resets' WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $1)`,
    [phone],
  );
  return other;
}

test('the ops routes need accounts.reset, and FORBIDDEN says nothing about the page', async () => {
  const withReset = await person('api_reset_perm_a');
  const withoutReset = await person('api_reset_perm_b');
  const { resetId } = await started(withReset);
  const other = await staffWithout();
  const unknown = '00000000-0000-4000-8000-0000000000aa';
  const answers = [];
  for (const profileId of [
    withReset.profileId,
    withoutReset.profileId,
    unknown,
  ])
    for (const response of [
      await start(profileId, other.cookie),
      await card(profileId, other.cookie),
      await cancel(profileId, resetId, other.cookie),
    ]) {
      assert.equal(response.status, 403);
      const { code, message } = await errorOf(response);
      assert.equal(code, 'FORBIDDEN');
      answers.push(message);
    }
  // One neutral answer whether or not the page exists or has a reset pending.
  assert.equal(new Set(answers).size, 1, answers.join(' | '));
  assert.ok(!/reset|page|pending/i.test(answers[0]), answers[0]);
  // Nothing was started, read into the card or cancelled by them.
  const [{ open }] = await q(
    `SELECT count(*)::int AS open FROM account_resets
      WHERE confirmed_at IS NULL AND cancelled_at IS NULL`,
  );
  assert.equal(open, 1);
  // Not staff at all: the admin area hides itself.
  const { cookie } = await signIn(stack.api, nextPhone());
  for (const response of [
    await start(withReset.profileId, cookie),
    await card(withReset.profileId, cookie),
    await cancel(withReset.profileId, resetId, cookie),
  ])
    assert.equal(response.status, 404);
});

test('starting and cancelling need a fresh code; reading the card does not', async (t) => {
  const someone = await person('api_reset_fresh');
  const { resetId } = await started(someone);
  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes'
      WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $1)`,
    [STAFF_PHONE],
  );
  t.after(() => q(`UPDATE ops_sessions SET last_totp_at = now()`));
  for (const response of [
    await start(someone.profileId),
    await cancel(someone.profileId, resetId),
  ]) {
    assert.equal(response.status, 403);
    assert.equal((await errorOf(response)).code, 'FRESH_CODE_REQUIRED');
  }
  const read = await card(someone.profileId);
  assert.equal(read.status, 200);
  assert.equal((await json(read)).open.resetId, resetId);
});

test('staff start a reset, see it on the card, and cancel it', async () => {
  const someone = await person('api_reset_card');
  const response = await start(someone.profileId);
  assert.equal(response.status, 201);
  const body = await json(response);
  assert.deepEqual(Object.keys(body).sort(), [
    'expiresAt',
    'maskedEmail',
    'paymentSetup',
    'resetId',
  ]);
  assert.equal(body.paymentSetup, 'clear');
  assert.ok(!body.maskedEmail.includes('api_reset_card@'));
  assert.ok(new Date(body.expiresAt) > new Date());
  const mails = await q(
    `SELECT type FROM mail_messages WHERE dedupe_key = $1`,
    [`account_reset_confirm.${body.resetId}`],
  );
  assert.deepEqual(mails, [{ type: 'account_reset_confirm' }]);

  const shown = await card(someone.profileId);
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('cache-control'), 'private, no-store');
  const view = await json(shown);
  assert.equal(view.paymentSetup, 'clear');
  assert.equal(view.open.resetId, body.resetId);
  assert.equal(view.open.maskedEmail, body.maskedEmail);
  assert.equal(view.open.expiresAt, body.expiresAt);
  assert.equal(view.open.lastRefusal, null);

  const cancelled = await cancel(someone.profileId, body.resetId);
  assert.equal(cancelled.status, 204);
  assert.equal((await json(await card(someone.profileId))).open, null);
  const [row] = await q(
    `SELECT cancel_reason, cancelled_by FROM account_resets WHERE id = $1`,
    [body.resetId],
  );
  assert.equal(row.cancel_reason, 'They changed their mind on the phone');
  assert.ok(row.cancelled_by);
});

test("staff can't cancel another page's reset through this page", async () => {
  const mine = await person('api_reset_own_a');
  const theirs = await person('api_reset_own_b');
  const { resetId: theirReset } = await started(theirs);
  await started(mine);
  const refused = await cancel(mine.profileId, theirReset);
  assert.equal(refused.status, 400);
  assert.equal((await errorOf(refused)).code, 'VALIDATION_FAILED');
  // Both stay open; the page named in the path is not touched either.
  assert.equal(
    (await json(await card(theirs.profileId))).open.resetId,
    theirReset,
  );
  assert.ok((await json(await card(mine.profileId))).open);
  // The same answer as a reset that doesn't exist at all.
  const unknown = await cancel(
    mine.profileId,
    '00000000-0000-4000-8000-0000000000bb',
  );
  assert.equal(unknown.status, 400);
  assert.equal((await errorOf(unknown)).code, 'VALIDATION_FAILED');
});

test('a refused start answers its code', async () => {
  const someone = await person('api_reset_refused');
  await q(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    someone.userId,
  ]);
  const unverified = await start(someone.profileId);
  assert.equal(unverified.status, 409);
  assert.equal((await errorOf(unverified)).code, 'EMAIL_VERIFICATION_REQUIRED');
  // Staff resetting their own page.
  assert.equal(
    (
      await call('POST', '/v1/me/page', staff.sessionCookie, {
        handle: 'api_reset_staff',
      })
    ).status,
    201,
  );
  const [{ id: staffProfile }] = await q(
    `SELECT id FROM profiles WHERE handle_lower = 'api_reset_staff'`,
  );
  await q(
    `UPDATE users SET email = 'staff.reset@example.com', email_verified_at = now() WHERE phone_e164 = $1`,
    [STAFF_PHONE],
  );
  const self = await start(staffProfile);
  assert.equal(self.status, 403);
  assert.equal((await errorOf(self)).code, 'CANNOT_RESET_SELF');
  const missing = await start('00000000-0000-4000-8000-0000000000cc');
  assert.equal(missing.status, 404);
  assert.equal((await errorOf(missing)).code, 'PROFILE_NOT_FOUND');
});

test("the person's preview shows the page and the payment line, and writes nothing", async () => {
  const someone = await person('api_reset_preview');
  const { token, resetId, expiresAt } = await started(someone);
  const before = await q(
    `SELECT row_to_json(r)::text AS t FROM account_resets r WHERE id = $1`,
    [resetId],
  );
  const audits = async () =>
    (await q(`SELECT count(*)::int AS n FROM audit_events`))[0].n;
  const auditsBefore = await audits();
  const response = await preview(token, someone.cookie);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await json(response), {
    state: 'open',
    handle: 'api_reset_preview',
    expiresAt,
    paymentSetup: 'clear',
  });
  assert.deepEqual(
    await q(
      `SELECT row_to_json(r)::text AS t FROM account_resets r WHERE id = $1`,
      [resetId],
    ),
    before,
  );
  assert.equal(await audits(), auditsBefore);
  const [{ bio }] = await q(`SELECT bio FROM profiles WHERE id = $1`, [
    someone.profileId,
  ]);
  assert.equal(bio, 'My old bio');
  // Another signed-in account holding the link learns nothing.
  const stranger = await signIn(stack.api, nextPhone());
  assert.deepEqual(await json(await preview(token, stranger.cookie)), {
    state: 'invalid',
  });
});

test('confirm resets the page and tells their open tabs; a second confirm is invalid', async (t) => {
  const someone = await person('api_reset_confirm');
  const { token } = await started(someone);
  const stream = await openEventStream(`${stack.api}/v1/me/events`, {
    cookie: someone.cookie,
    origin: WEB,
  });
  t.after(() => stream.close());
  assert.equal(stream.status, 200);
  await stream.waitFor(/^data: \{"type":"ready"\}$/);
  const response = await confirm(token, someone.cookie);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await json(response), {
    state: 'done',
    handle: 'api_reset_confirm',
  });
  const [page] = await q(
    `SELECT display_name, bio, page_state FROM profiles WHERE id = $1`,
    [someone.profileId],
  );
  assert.deepEqual(page, {
    display_name: 'api_reset_confirm',
    bio: null,
    page_state: 'not_live',
  });
  await stream.waitFor(/^data: \{"type":"profile.changed"\}$/);
  await stream.waitFor(/^data: \{"type":"payments.changed"\}$/);
  await stream.waitFor(/^data: \{"type":"account.changed"\}$/);
  stream.close();
  const again = await confirm(token, someone.cookie);
  assert.equal(again.status, 200);
  assert.deepEqual(await json(again), { state: 'invalid' });
});

test('a refused confirm answers why, and the link stays open', async () => {
  const someone = await person('api_reset_hold');
  const { token, resetId } = await started(someone);
  await q(`UPDATE profiles SET status = 'suspended' WHERE id = $1`, [
    someone.profileId,
  ]);
  const refused = await confirm(token, someone.cookie);
  assert.equal(refused.status, 200);
  assert.deepEqual(await json(refused), {
    state: 'refused',
    refusal: 'PAGE_SUSPENDED',
  });
  const [row] = await q(
    `SELECT last_refusal, confirmed_at FROM account_resets WHERE id = $1`,
    [resetId],
  );
  assert.deepEqual(row, { last_refusal: 'PAGE_SUSPENDED', confirmed_at: null });
});

/** The partner-quote cache's version for this person's account at the mock provider. */
async function quoteVersion(redis, profileId) {
  return Number(
    (await redis.get(`pq1:${stack.prefix}:mock:${profileId}:version`)) ?? 0,
  );
}

test('a confirm that archives an unused payment setup clears the partner-quote cache', async (t) => {
  const redis = new Redis(REDIS_URL);
  t.after(() => redis.quit());
  const archiving = await person('api_reset_archive');
  // A never-used account at our payment partner: the confirm archives it (no partner call).
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment,
            provider_account_reference, status)
     VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', 'acct_api_reset_unused', 'ONBOARDING')`,
    [archiving.profileId],
  );
  const { token } = await started(archiving);
  const before = await quoteVersion(redis, archiving.profileId);
  assert.equal((await confirm(token, archiving.cookie)).status, 200);
  const archived = await q(
    `SELECT provider_account_reference FROM payment_account_archive WHERE profile_id = $1`,
    [archiving.profileId],
  );
  assert.deepEqual(archived, [
    { provider_account_reference: 'acct_api_reset_unused' },
  ]);
  assert.equal(await quoteVersion(redis, archiving.profileId), before + 1);

  // Nothing archived: the cache is left alone.
  const keeping = await person('api_reset_nothing');
  const { token: other } = await started(keeping);
  const unchanged = await quoteVersion(redis, keeping.profileId);
  assert.equal((await confirm(other, keeping.cookie)).status, 200);
  assert.equal(await quoteVersion(redis, keeping.profileId), unchanged);
});

test('decline cancels the link', async () => {
  const someone = await person('api_reset_decline');
  const { token, resetId } = await started(someone);
  const response = await decline(token, someone.cookie);
  assert.equal(response.status, 200);
  assert.deepEqual(await json(response), { state: 'declined' });
  const [row] = await q(
    `SELECT cancel_reason, cancelled_by FROM account_resets WHERE id = $1`,
    [resetId],
  );
  assert.deepEqual(row, {
    cancel_reason: 'Declined by the account owner',
    cancelled_by: null,
  });
  assert.deepEqual(await json(await confirm(token, someone.cookie)), {
    state: 'cancelled',
  });
});

test('the person routes need a session and the CSRF header, and read the token from the body only', async () => {
  const someone = await person('api_reset_guards');
  const { token } = await started(someone);
  for (const path of ['preview', 'confirm', 'decline']) {
    const url = `${stack.api}/v1/me/account-reset/${path}`;
    const signedOut = await call(
      'POST',
      `/v1/me/account-reset/${path}`,
      undefined,
      {
        token,
      },
    );
    assert.equal(signedOut.status, 401, path);
    const forged = await fetch(url, {
      method: 'POST',
      headers: { cookie: someone.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(forged.status, 403, path);
    // A token in the query string is never read: the body is the only place it is taken from.
    const queried = await fetch(`${url}?token=${token}`, {
      method: 'POST',
      headers: browserHeaders(someone.cookie),
      body: JSON.stringify({}),
    });
    assert.equal(queried.status, 400, path);
    assert.equal((await errorOf(queried)).code, 'VALIDATION_FAILED', path);
  }
  // None of that touched the link.
  assert.equal(
    (await json(await preview(token, someone.cookie))).state,
    'open',
  );
});

test('a reset page answers "not set up yet" until it is live again', async () => {
  const someone = await person('api_reset_public');
  const { token } = await started(someone);
  assert.equal(
    (await call('GET', '/v1/profiles/api_reset_public')).status,
    200,
  );
  assert.equal((await confirm(token, someone.cookie)).status, 200);
  const notSetUp = await call('GET', '/v1/profiles/api_reset_public');
  assert.equal(notSetUp.status, 404);
  assert.equal((await errorOf(notSetUp)).code, 'PAGE_NOT_SET_UP');
  // Matched however it is typed, as the live page is.
  const typed = await call('GET', '/v1/profiles/API_Reset_Public');
  assert.equal((await errorOf(typed)).code, 'PAGE_NOT_SET_UP');

  // Once it is live again, it shows as normal.
  const live = await call('PUT', '/v1/me/page/state', someone.cookie, {
    state: 'live',
  });
  assert.equal(live.status, 200);
  const shown = await call('GET', '/v1/profiles/api_reset_public');
  assert.equal(shown.status, 200);
  assert.equal((await json(shown)).handle, 'api_reset_public');
  // Taken offline after that, it is an ordinary not-live page again.
  await call('PUT', '/v1/me/page/state', someone.cookie, { state: 'not_live' });
  const offline = await call('GET', '/v1/profiles/api_reset_public');
  assert.equal(offline.status, 404);
  assert.equal((await errorOf(offline)).code, 'NOT_FOUND');
});

// Owner decision 3 Dec 2026 (overrides spec §7.3): until the page goes live again, an old handle
// answers exactly as the current one does, and never names the new handle anywhere.
test('an old handle of a reset page is not set up yet either, and never names the new one', async () => {
  const someone = await person('api_reset_old');
  // A username from before the reset, already an alias of the page.
  await q(
    `INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ('api_reset_older', $1)`,
    [someone.profileId],
  );
  const { token } = await started(someone);
  assert.equal((await confirm(token, someone.cookie)).status, 200);
  // The free username change after a reset: the old name becomes an alias of the page.
  const renamed = await call('PUT', '/v1/me/handle', someone.cookie, {
    handle: 'api_reset_new',
  });
  assert.equal(renamed.status, 200);
  const current = await call('GET', '/v1/profiles/api_reset_new');
  assert.equal(current.status, 404);
  const currentError = await errorOf(current);
  assert.equal(currentError.code, 'PAGE_NOT_SET_UP');
  for (const old of ['api_reset_older', 'api_reset_old', 'API_Reset_Old']) {
    const quiet = await call('GET', `/v1/profiles/${old}`);
    assert.equal(quiet.status, 404, old);
    assert.equal(quiet.headers.get('location'), null, old);
    const text = await quiet.text();
    assert.ok(!/api_reset_new/i.test(text), `${old}: ${text}`);
    const error = JSON.parse(text).error;
    assert.equal(error.code, 'PAGE_NOT_SET_UP', old);
    assert.equal(error.message, currentError.message, old);
  }

  // Once it is live again, every old handle moves to the current one, as a live page's does.
  const live = await call('PUT', '/v1/me/page/state', someone.cookie, {
    state: 'live',
  });
  assert.equal(live.status, 200);
  for (const old of ['api_reset_older', 'api_reset_old']) {
    const moved = await call('GET', `/v1/profiles/${old}`);
    assert.equal(moved.status, 308, old);
    assert.equal(moved.headers.get('location'), '/v1/profiles/api_reset_new');
    assert.deepEqual(await json(moved), { movedTo: 'api_reset_new' });
  }
  // Taken offline after that, its old handles are plainly not found, as any not-live page's are.
  await call('PUT', '/v1/me/page/state', someone.cookie, { state: 'not_live' });
  const offline = await call('GET', '/v1/profiles/api_reset_old');
  assert.equal(offline.status, 404);
  assert.equal(offline.headers.get('location'), null);
  assert.equal((await errorOf(offline)).code, 'NOT_FOUND');
});

test('an old handle of a suspended or deleted reset page, and an unknown one, are plainly not found', async () => {
  /** A reset page renamed with its free change: the old handle is an alias, the new one current. */
  async function resetAndRenamed(handle, renamedTo) {
    const someone = await person(handle);
    const { token } = await started(someone);
    assert.equal((await confirm(token, someone.cookie)).status, 200);
    const renamed = await call('PUT', '/v1/me/handle', someone.cookie, {
      handle: renamedTo,
    });
    assert.equal(renamed.status, 200);
    return someone;
  }
  const suspended = await resetAndRenamed('api_reset_susp', 'api_reset_susp2');
  await q(`UPDATE profiles SET status = 'suspended' WHERE id = $1`, [
    suspended.profileId,
  ]);
  const deleted = await resetAndRenamed('api_reset_gone', 'api_reset_gone2');
  assert.equal(
    (
      await call('DELETE', '/v1/me/account', deleted.cookie, {
        confirm: 'DELETE',
      })
    ).status,
    204,
  );
  for (const [old, current] of [
    ['api_reset_susp', 'api_reset_susp2'],
    ['api_reset_gone', 'api_reset_gone2'],
    ['api_reset_unknown', 'api_reset_susp2'],
  ]) {
    const response = await call('GET', `/v1/profiles/${old}`);
    assert.equal(response.status, 404, old);
    assert.equal(response.headers.get('location'), null, old);
    const text = await response.text();
    assert.ok(!text.toLowerCase().includes(current), `${old}: ${text}`);
    assert.equal(JSON.parse(text).error.code, 'NOT_FOUND', old);
  }
});

test('a never-reset page that is not live, and an unknown one, are both plainly not found', async () => {
  const someone = await person('api_reset_never');
  await q(`UPDATE profiles SET page_state = 'not_live' WHERE id = $1`, [
    someone.profileId,
  ]);
  for (const handle of ['api_reset_never', 'api_reset_nobody']) {
    const response = await call('GET', `/v1/profiles/${handle}`);
    assert.equal(response.status, 404, handle);
    assert.equal((await errorOf(response)).code, 'NOT_FOUND', handle);
  }
  // A reset page that was suspended afterwards reveals nothing either.
  const paused = await person('api_reset_paused');
  const { token } = await started(paused);
  assert.equal((await confirm(token, paused.cookie)).status, 200);
  await q(`UPDATE profiles SET status = 'suspended' WHERE id = $1`, [
    paused.profileId,
  ]);
  const hidden = await call('GET', '/v1/profiles/api_reset_paused');
  assert.equal((await errorOf(hidden)).code, 'NOT_FOUND');
});

test('the token never reaches a log line or the audit log', async () => {
  const someone = await person('api_reset_logs');
  const from = stack.logs.length;
  const { token } = await started(someone);
  await preview(token, someone.cookie);
  await confirm(token, someone.cookie);
  const lines = JSON.stringify(stack.logs.slice(from));
  assert.ok(stack.logs.length > from, 'the requests were logged');
  assert.equal(lines.includes(token), false, 'logs');
  const audits = await q(
    `SELECT row_to_json(a)::text AS t FROM audit_events a`,
  );
  for (const row of audits) assert.equal(row.t.includes(token), false);
});
