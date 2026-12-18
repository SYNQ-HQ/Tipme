import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { totpAt } from '../../packages/domain/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Referral links, Task 7: the /v1/ops/referrals routes. Reads are `referrals.view` (not sensitive);
// every change is `referrals.manage` (sensitive, fresh code). Excluding a referral and changing its
// referrer are serious actions: they ask a second person and change nothing until it approves.
// The routes work whatever the `referrals` switch says, so staff can set up BRMs first.

const REASON = 'Checked with the partner by phone this morning';
const BASE = '/v1/ops/referrals';

let database;
let stack;
let first;
let second;
let firstId;
let secondId;
const q = async (text, values = []) =>
  (await database.pool.query(text, values)).rows;
const idOf = async (phone) =>
  (await q(`SELECT id FROM users WHERE phone_e164 = $1`, [phone]))[0].id;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '10000',
      RATE_LIMIT_OPS_READ_PER_HOUR: '10000',
    },
  });
  first = await opsSignIn(stack.api, database.db, '+2348038881001');
  second = await opsSignIn(stack.api, database.db, '+2348038881002');
  firstId = await idOf('+2348038881001');
  secondId = await idOf('+2348038881002');
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await q(`UPDATE ops_sessions SET last_totp_at = now()`);
  await q(
    `UPDATE approval_requests SET status = 'cancelled' WHERE status = 'pending'`,
  );
});

const call = (method, path, cookie = first.cookie, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    redirect: 'manual',
    headers: method === 'GET' ? { cookie } : browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const data = async (response) => (await response.json()).data;
const errorOf = async (response) => (await response.json()).error;

async function approve(requestId) {
  await q(`UPDATE staff_totp SET last_step = NULL WHERE user_id = $1`, [
    secondId,
  ]);
  const response = await call(
    'POST',
    `/v1/ops/approvals/${requestId}/approve`,
    second.cookie,
    { code: totpAt(second.secret, BigInt(Math.floor(Date.now() / 30_000))) },
  );
  assert.equal(response.status, 200, await response.clone().text());
}

/** Staff on a role with exactly these permissions. */
let staffCount = 0;
async function staffWith(...permissions) {
  const phone = `+23480389${String(staffCount++).padStart(5, '0')}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  for (const permission of permissions)
    await q(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
      [role, permission],
    );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, phone],
  );
  return session;
}

async function newUser(email = `u-${randomUUID()}@referral.example`) {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [email],
  );
  return { id, email };
}

/** A referral of `referrer` by one new account; `handle` gives that account a page. */
async function refer(referrer, { handle, flag } = {}) {
  const code = await ops.ensureReferralCode(database.db, referrer);
  const referred = await newUser();
  if (handle)
    await q(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state)
       VALUES (gen_random_uuid(), $1, $2, lower($2), 'Someone', 'live')`,
      [referred.id, handle],
    );
  const [{ id }] = await q(
    `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis)
     VALUES (gen_random_uuid(), $1, $2, $3, 'cookie') RETURNING id`,
    [referred.id, code.id, referrer],
  );
  let flagId = null;
  if (flag)
    flagId = (
      await q(
        `INSERT INTO referral_flags (id, attribution_id, kind) VALUES (gen_random_uuid(), $1, $2) RETURNING id`,
        [id, flag],
      )
    )[0].id;
  return { attributionId: id, referredId: referred.id, flagId, code };
}

const TODAY = new Date().toISOString().slice(0, 10);

const READS = [
  ['GET', `${BASE}/brms`],
  ['GET', `${BASE}/referrers/${randomUUID()}`],
  ['GET', `${BASE}/flags`],
  ['GET', `${BASE}/settings`],
  ['GET', `${BASE}/brms/${randomUUID()}/export.csv`],
];
const MANAGES = () => [
  [
    'POST',
    `${BASE}/brms`,
    { email: 'x@referral.example', displayName: 'X', startsOn: TODAY },
  ],
  [
    'POST',
    `${BASE}/brms/${randomUUID()}/end`,
    { endsOn: TODAY, reason: REASON },
  ],
  ['POST', `${BASE}/brms/${randomUUID()}/code`, { code: 'ABCD' }],
  ['POST', `${BASE}/codes/${randomUUID()}/off`, { reason: REASON }],
  ['POST', `${BASE}/flags/${randomUUID()}/clear`, { reason: REASON }],
  [
    'POST',
    `${BASE}/settings`,
    { minTips: 2, minTotalMinor: 200000, windowDays: 90, reason: REASON },
  ],
  ['POST', `${BASE}/attributions/${randomUUID()}/exclude`, { reason: REASON }],
  [
    'POST',
    `${BASE}/attributions/${randomUUID()}/reassign`,
    { toCode: 'ABCD', reason: REASON },
  ],
];

test('without referrals.view every read answers 403; without referrals.manage every change does', async () => {
  const nothing = await staffWith('search.view');
  for (const [method, path] of READS) {
    const response = await call(method, path, nothing.cookie);
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.equal((await errorOf(response)).code, 'FORBIDDEN');
  }
  for (const [method, path, body] of MANAGES()) {
    const response = await call(method, path, nothing.cookie, body);
    assert.equal(response.status, 403, `${method} ${path}`);
  }
  // View alone reads but cannot change.
  const viewer = await staffWith('referrals.view');
  for (const [method, path, body] of MANAGES()) {
    const response = await call(method, path, viewer.cookie, body);
    assert.equal(response.status, 403, `${method} ${path}`);
  }
  // Manage alone can change but not read.
  const manager = await staffWith('referrals.manage');
  for (const [method, path] of READS) {
    const response = await call(method, path, manager.cookie);
    assert.equal(response.status, 403, `${method} ${path}`);
  }
});

test('with no staff grant at all every route answers 404', async () => {
  const { cookie } = await signIn(stack.api, '+2348038889001');
  for (const [method, path] of READS)
    assert.equal((await call(method, path, cookie)).status, 404, path);
  for (const [method, path, body] of MANAGES())
    assert.equal((await call(method, path, cookie, body)).status, 404, path);
});

test('a BRM who is not staff cannot reach the referral rows, which carry account ids and flags', async () => {
  const brmPhone = '+2348038889002';
  const brm = await signIn(stack.api, brmPhone);
  const brmId = await idOf(brmPhone);
  await refer(brmId, { handle: 'ops_brm_leak', flag: 'same_bank' });
  for (const path of [
    `${BASE}/referrers/${brmId}`,
    `${BASE}/flags`,
    `${BASE}/brms`,
  ]) {
    const response = await call('GET', path, brm.cookie);
    assert.equal(response.status, 404, path);
    const text = await response.text();
    assert.ok(!text.includes('same_bank') && !text.includes(brmId));
  }
});

test('changes need a fresh code; reads and the settings read do not', async () => {
  await q(`UPDATE ops_sessions SET last_totp_at = now() - interval '1 hour'`);
  for (const [method, path, body] of MANAGES()) {
    const response = await call(method, path, first.cookie, body);
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.equal((await errorOf(response)).code, 'FRESH_CODE_REQUIRED', path);
  }
  const csv = await call('GET', `${BASE}/brms/${randomUUID()}/export.csv`);
  assert.equal((await errorOf(csv)).code, 'FRESH_CODE_REQUIRED');
  for (const path of ['brms', 'flags', 'settings'])
    assert.equal((await call('GET', `${BASE}/${path}`)).status, 200, path);
});

test('staff make a BRM, see it in the summary, give it a custom code, end it', async () => {
  const person = await newUser();
  const made = await call('POST', `${BASE}/brms`, first.cookie, {
    email: person.email.toUpperCase(),
    displayName: 'Ada Brand',
    startsOn: '2026-01-01',
  });
  assert.equal(made.status, 201, await made.clone().text());
  const body = await data(made);
  assert.equal(body.userId, person.id);
  assert.match(body.code, /^[A-HJKMNP-Z2-9]{7}$/);
  assert.equal(
    (
      await q(
        `SELECT 1 FROM audit_events WHERE action = 'referral.brm_made' AND subject_id = $1`,
        [person.id],
      )
    ).length,
    1,
  );

  // Twice is refused with its own code; an unknown address is a plain 404.
  const again = await call('POST', `${BASE}/brms`, first.cookie, {
    email: person.email,
    displayName: 'Ada Brand',
    startsOn: '2026-01-01',
  });
  assert.equal(again.status, 409);
  assert.equal((await errorOf(again)).code, 'ALREADY_BRM');
  const unknown = await call('POST', `${BASE}/brms`, first.cookie, {
    email: 'nobody@referral.example',
    displayName: 'Nobody',
    startsOn: '2026-01-01',
  });
  assert.equal(unknown.status, 404);
  assert.equal((await errorOf(unknown)).code, 'NOT_FOUND');

  const list = await data(
    await call('GET', `${BASE}/brms?from=2026-12-01&to=2026-12-31`),
  );
  const row = list.find((brm) => brm.accountId === person.id);
  assert.equal(row.displayName, 'Ada Brand');
  assert.equal(row.code, body.code);
  // The code's id rides along, so staff can switch it off from the row (Task 9).
  assert.match(row.codeId, /^[0-9a-f-]{36}$/);
  assert.equal(row.codeActive, true);
  assert.deepEqual(row.counts, {
    signedUp: 0,
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
  });

  const custom = await call(
    'POST',
    `${BASE}/brms/${person.id}/code`,
    first.cookie,
    { code: 'Ada-Brand' },
  );
  assert.equal(custom.status, 200, await custom.clone().text());
  assert.equal((await data(custom)).code, 'ADA-BRAND');
  const other = await newUser();
  const taken = await call(
    'POST',
    `${BASE}/brms/${other.id}/code`,
    first.cookie,
    {
      code: 'ada-brand',
    },
  );
  assert.equal(taken.status, 409);
  assert.equal((await errorOf(taken)).code, 'CODE_TAKEN');

  const ended = await call(
    'POST',
    `${BASE}/brms/${person.id}/end`,
    first.cookie,
    {
      endsOn: TODAY,
      reason: REASON,
    },
  );
  assert.equal(ended.status, 204, await ended.clone().text());
  // A range out of order or over a year is refused.
  for (const range of [
    'from=2026-12-31&to=2026-12-01',
    'from=2020-01-01&to=2026-01-01',
    'from=2026-02-30',
  ])
    assert.equal(
      (await call('GET', `${BASE}/brms?${range}`)).status,
      400,
      range,
    );
  const none = await call(
    'POST',
    `${BASE}/brms/${person.id}/end`,
    first.cookie,
    {
      endsOn: TODAY,
      reason: REASON,
    },
  );
  assert.equal(none.status, 404);
  assert.equal((await errorOf(none)).code, 'NOT_FOUND');
});

test('making a past BRM again by account keeps their code and starts a new period', async () => {
  const person = await newUser();
  const made = await call('POST', `${BASE}/brms`, first.cookie, {
    email: person.email,
    displayName: 'Again Brand',
    startsOn: '2026-01-01',
  });
  assert.equal(made.status, 201, await made.clone().text());
  const code = (await data(made)).code;
  const ended = await call(
    'POST',
    `${BASE}/brms/${person.id}/end`,
    first.cookie,
    { endsOn: TODAY, reason: REASON },
  );
  assert.equal(ended.status, 204, await ended.clone().text());
  const again = await call('POST', `${BASE}/brms`, first.cookie, {
    accountId: person.id,
    displayName: 'Again Brand',
    startsOn: TODAY,
  });
  assert.equal(again.status, 201, await again.clone().text());
  assert.equal((await data(again)).userId, person.id);
  const list = await data(
    await call('GET', `${BASE}/brms?from=2026-12-01&to=2026-12-31`),
  );
  const rows = list.filter((brm) => brm.accountId === person.id);
  assert.ok(rows.length >= 1);
  for (const row of rows) assert.equal(row.code, code);
  const periods = await q(`SELECT 1 FROM referral_brms WHERE user_id = $1`, [
    person.id,
  ]);
  assert.equal(periods.length, 2);
  // An open period is still refused by account.
  const twice = await call('POST', `${BASE}/brms`, first.cookie, {
    accountId: person.id,
    displayName: 'Again Brand',
    startsOn: TODAY,
  });
  assert.equal(twice.status, 409);
  assert.equal((await errorOf(twice)).code, 'ALREADY_BRM');
});

test('making again an account that no longer exists, or is closed, is refused', async () => {
  const body = { displayName: 'Gone Brand', startsOn: '2026-01-01' };
  const unknown = await call('POST', `${BASE}/brms`, first.cookie, {
    ...body,
    accountId: randomUUID(),
  });
  assert.equal(unknown.status, 404);
  assert.equal((await errorOf(unknown)).code, 'BRM_ACCOUNT_NOT_FOUND');
  const closed = await newUser();
  await q(`UPDATE users SET deleted_at = now() WHERE id = $1`, [closed.id]);
  const refused = await call('POST', `${BASE}/brms`, first.cookie, {
    ...body,
    accountId: closed.id,
  });
  assert.equal(refused.status, 404);
  assert.equal((await errorOf(refused)).code, 'BRM_ACCOUNT_NOT_FOUND');
  assert.equal(
    (await q(`SELECT 1 FROM referral_brms WHERE user_id = $1`, [closed.id]))
      .length,
    0,
  );
  const both = await call('POST', `${BASE}/brms`, first.cookie, {
    ...body,
    accountId: closed.id,
    email: closed.email,
  });
  assert.equal(both.status, 400);
});

test('referrer rows carry ids, flags and excluded referrals for staff with referrals.view', async () => {
  const referrer = (await newUser()).id;
  const made = await refer(referrer, { handle: 'ops_rows', flag: 'same_bank' });
  const viewer = await staffWith('referrals.view');
  const response = await call(
    'GET',
    `${BASE}/referrers/${referrer}`,
    viewer.cookie,
  );
  assert.equal(response.status, 200);
  const rows = await data(response);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].referredId, made.referredId);
  assert.equal(rows[0].name, 'ops_rows');
  assert.deepEqual(
    rows[0].flags.map((flag) => flag.kind),
    ['same_bank'],
  );
  // The code it came through, so staff can switch an ordinary referrer's code off.
  assert.equal(rows[0].referrerCodeId, made.code.id);
  assert.equal(rows[0].referrerCodeActive, true);
  assert.equal(
    (await call('GET', `${BASE}/referrers/not-an-id`, viewer.cookie)).status,
    404,
  );
});

test('the flag queue lists open flags, and a flag is cleared once, with one audit row', async () => {
  const referrer = (await newUser()).id;
  const made = await refer(referrer, { flag: 'burst' });
  const queue = await data(await call('GET', `${BASE}/flags`));
  assert.ok(queue.some((row) => row.id === made.attributionId));
  const clear = () =>
    call('POST', `${BASE}/flags/${made.flagId}/clear`, first.cookie, {
      reason: REASON,
    });
  assert.equal((await clear()).status, 200);
  assert.equal((await clear()).status, 200);
  assert.equal(
    (
      await q(
        `SELECT 1 FROM audit_events WHERE action = 'referral.flag_cleared' AND subject_id = $1`,
        [made.flagId],
      )
    ).length,
    1,
  );
  const after = await data(await call('GET', `${BASE}/flags`));
  assert.ok(!after.some((row) => row.id === made.attributionId));
  const missing = await call(
    'POST',
    `${BASE}/flags/${randomUUID()}/clear`,
    first.cookie,
    {
      reason: REASON,
    },
  );
  assert.equal(missing.status, 404);
});

test('a code switches off once', async () => {
  const referrer = (await newUser()).id;
  const made = await refer(referrer);
  const off = () =>
    call('POST', `${BASE}/codes/${made.code.id}/off`, first.cookie, {
      reason: REASON,
    });
  assert.deepEqual(await data(await off()), { changed: true });
  assert.deepEqual(await data(await off()), { changed: false });
  assert.equal(
    (
      await call('POST', `${BASE}/codes/${randomUUID()}/off`, first.cookie, {
        reason: REASON,
      })
    ).status,
    404,
  );
});

test('the qualifying rule reads and changes, even while referrals is off', async () => {
  await setSwitch(database.pool, 'referrals', false);
  const read = await data(await call('GET', `${BASE}/settings`));
  assert.deepEqual(read, { minTips: 2, minTotalMinor: 200000, windowDays: 90 });
  const set = await call('POST', `${BASE}/settings`, first.cookie, {
    minTips: 3,
    minTotalMinor: 300000,
    windowDays: 60,
    reason: REASON,
  });
  assert.equal(set.status, 200, await set.clone().text());
  assert.deepEqual(await data(await call('GET', `${BASE}/settings`)), {
    minTips: 3,
    minTotalMinor: 300000,
    windowDays: 60,
  });
  const bad = await call('POST', `${BASE}/settings`, first.cookie, {
    minTips: 0,
    minTotalMinor: 300000,
    windowDays: 60,
    reason: REASON,
  });
  assert.equal(bad.status, 400);
  await call('POST', `${BASE}/settings`, first.cookie, {
    minTips: 2,
    minTotalMinor: 200000,
    windowDays: 90,
    reason: REASON,
  });
});

test('the CSV export needs a fresh code, writes one audit row, and holds names and dates only', async () => {
  const brm = await newUser();
  await ops.makeBrm(database.db, {
    actorId: firstId,
    email: brm.email,
    displayName: 'Export Person',
    startsOn: '2020-01-01',
  });
  const named = await refer(brm.id, { handle: 'ops_csv', flag: 'same_bank' });
  const before = (
    await q(
      `SELECT count(*)::int AS n FROM audit_events WHERE action = 'referral.exported'`,
    )
  )[0].n;
  const response = await call('GET', `${BASE}/brms/${brm.id}/export.csv`);
  assert.equal(response.status, 200, await response.clone().text());
  assert.match(response.headers.get('content-type'), /^text\/csv/);
  assert.match(
    response.headers.get('content-disposition'),
    /^attachment; filename="/,
  );
  // Names of referred people: never kept by a browser or proxy cache.
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const text = await response.text();
  const [header, ...lines] = text.trim().split('\n');
  assert.equal(
    header,
    'name,kind,stage,signed_up_at,page_live_at,first_tip_at,qualified_at',
  );
  assert.ok(lines.some((line) => line.startsWith('ops_csv,person,signed_up,')));
  for (const word of ['same_bank', 'gross', 'Minor', '@', named.referredId])
    assert.ok(!text.includes(word), word);
  const rows = await q(
    `SELECT staff_user_id, subject_id FROM audit_events WHERE action = 'referral.exported'`,
  );
  assert.equal(rows.length, before + 1);
  assert.ok(rows.some((row) => row.subject_id === brm.id));
  // A stale code is refused and writes nothing.
  await q(`UPDATE ops_sessions SET last_totp_at = now() - interval '1 hour'`);
  const refused = await call('GET', `${BASE}/brms/${brm.id}/export.csv`);
  assert.equal((await errorOf(refused)).code, 'FRESH_CODE_REQUIRED');
  assert.equal(
    (await q(`SELECT 1 FROM audit_events WHERE action = 'referral.exported'`))
      .length,
    before + 1,
  );
});

test('excluding a referral asks a second person and changes nothing until approved', async () => {
  const referrer = (await newUser()).id;
  const made = await refer(referrer, { handle: 'ops_exclude', flag: 'burst' });
  const asked = await call(
    'POST',
    `${BASE}/attributions/${made.attributionId}/exclude`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(asked.status, 202, await asked.clone().text());
  const { requestId } = await data(asked);
  const [pending] = await q(
    `SELECT status, action FROM approval_requests WHERE id = $1`,
    [requestId],
  );
  assert.deepEqual(pending, { status: 'pending', action: 'referral.exclude' });
  assert.equal(
    (
      await q(`SELECT excluded_at FROM referral_attributions WHERE id = $1`, [
        made.attributionId,
      ])
    )[0].excluded_at,
    null,
  );
  await approve(requestId);
  assert.notEqual(
    (
      await q(`SELECT excluded_at FROM referral_attributions WHERE id = $1`, [
        made.attributionId,
      ])
    )[0].excluded_at,
    null,
  );
  const missing = await call(
    'POST',
    `${BASE}/attributions/${randomUUID()}/exclude`,
    first.cookie,
    { reason: REASON },
  );
  assert.equal(missing.status, 404);
});

test('reassigning a referral asks a second person, and the new code is sent as toCodeText', async () => {
  const referrer = (await newUser()).id;
  const target = (await newUser()).id;
  const targetCode = await ops.ensureReferralCode(database.db, target);
  const made = await refer(referrer, { handle: 'ops_reassign' });
  const asked = await call(
    'POST',
    `${BASE}/attributions/${made.attributionId}/reassign`,
    first.cookie,
    { toCode: targetCode.code.toLowerCase(), reason: REASON },
  );
  assert.equal(asked.status, 202, await asked.clone().text());
  const { requestId } = await data(asked);
  const [{ payload }] = await q(
    `SELECT payload FROM approval_requests WHERE id = $1`,
    [requestId],
  );
  assert.ok(JSON.stringify(payload).includes('toCodeText'));
  assert.equal(
    (
      await q(
        `SELECT referrer_user_id FROM referral_attributions WHERE id = $1`,
        [made.attributionId],
      )
    )[0].referrer_user_id,
    referrer,
  );
  await approve(requestId);
  assert.equal(
    (
      await q(
        `SELECT referrer_user_id FROM referral_attributions WHERE id = $1`,
        [made.attributionId],
      )
    )[0].referrer_user_id,
    target,
  );
});

test('the BRM range is in Lagos days: 00:30 Lagos on the first day counts in that range, not the day before', async () => {
  const brm = await newUser();
  await ops.makeBrm(database.db, {
    actorId: firstId,
    email: brm.email,
    displayName: 'Lagos Days',
    startsOn: '2026-01-01',
  });
  const code = await ops.ensureReferralCode(database.db, brm.id);
  const referred = await newUser();
  // 00:30 in Lagos on 1 Nov is 23:30 UTC on 31 Oct.
  await q(
    `INSERT INTO referral_attributions (id, user_id, code_id, referrer_user_id, basis, created_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'cookie', '2026-11-01T00:30:00+01:00')`,
    [referred.id, code.id, brm.id],
  );
  const signedUp = async (range) =>
    (await data(await call('GET', `${BASE}/brms?${range}`))).find(
      (row) => row.accountId === brm.id,
    ).counts.signedUp;
  assert.equal(await signedUp('from=2026-11-01&to=2026-11-02'), 1);
  assert.equal(await signedUp('from=2026-10-31&to=2026-11-01'), 0);
});

const mailsOf = (type, userId) =>
  q(`SELECT dedupe_key FROM mail_messages WHERE type = $1 AND user_id = $2`, [
    type,
    userId,
  ]);

test('making a BRM with referrals on queues their welcome; with it off, nothing until the daily run', async () => {
  try {
    await setSwitch(database.pool, 'referrals', false);
    const quiet = await newUser();
    const off = await call('POST', `${BASE}/brms`, first.cookie, {
      email: quiet.email,
      displayName: 'Quiet Person',
      startsOn: TODAY,
    });
    assert.equal(off.status, 201, await off.clone().text());
    // The answer is still just the account and the code.
    assert.deepEqual(Object.keys(await data(off)).sort(), ['code', 'userId']);
    assert.equal((await mailsOf('referral_brm_made', quiet.id)).length, 0);
    assert.equal(
      (await q(`SELECT 1 FROM notifications WHERE user_id = $1`, [quiet.id]))
        .length,
      0,
    );
    // With the switch on, the next BRM is told at once.
    await setSwitch(database.pool, 'referrals', true);
    const loud = await newUser();
    const on = await call('POST', `${BASE}/brms`, first.cookie, {
      email: loud.email,
      displayName: 'Loud Person',
      startsOn: TODAY,
    });
    assert.equal(on.status, 201, await on.clone().text());
    assert.equal((await mailsOf('referral_brm_made', loud.id)).length, 1);
    assert.equal(
      (
        await q(
          `SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'referral_brm_made'`,
          [loud.id],
        )
      ).length,
      1,
    );
    assert.deepEqual(Object.keys(await data(on)).sort(), ['code', 'userId']);
  } finally {
    await setSwitch(database.pool, 'referrals', false);
  }
});

test('ending a welcomed BRM tells them, even with referrals off', async () => {
  try {
    await setSwitch(database.pool, 'referrals', true);
    const person = await newUser();
    const made = await call('POST', `${BASE}/brms`, first.cookie, {
      email: person.email,
      displayName: 'Told Person',
      startsOn: TODAY,
    });
    assert.equal(made.status, 201, await made.clone().text());
    await setSwitch(database.pool, 'referrals', false);
    const ended = await call(
      'POST',
      `${BASE}/brms/${person.id}/end`,
      first.cookie,
      { endsOn: TODAY, reason: REASON },
    );
    assert.equal(ended.status, 204, await ended.clone().text());
    assert.equal((await mailsOf('referral_brm_ended', person.id)).length, 1);
    const [notice] = await q(
      `SELECT title FROM notifications WHERE user_id = $1 AND kind = 'referral_brm_ended'`,
      [person.id],
    );
    assert.equal(notice.title, 'Your BRM role has ended');
  } finally {
    await setSwitch(database.pool, 'referrals', false);
  }
});
