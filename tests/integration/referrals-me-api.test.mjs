import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  ensureReferralCode,
  makeBrm,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Referral links, Task 7: `GET /v1/referrals/me`. A person's link and counts; a BRM also sees who
// they brought in, by handle or business name, with stage dates and nothing else (Review Focus 5).

let database;
let stack;
let staffId;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  await setSwitch(database.pool, 'referrals', true);
  staffId = await newUser();
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const q = async (text, values) =>
  (await database.pool.query(text, values)).rows;
let phones = 0;
const nextPhone = () => `+23480314${String(phones++).padStart(5, '0')}`;

async function newUser() {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`staff-${randomUUID()}@referral.example`],
  );
  return id;
}

/** A signed-in person, with the cookie to call as them. */
async function person() {
  const phone = nextPhone();
  const { cookie } = await signIn(stack.api, phone);
  const [{ id }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    phone,
  ]);
  return { cookie, userId: id };
}

const me = (cookie) =>
  fetch(`${stack.api}/v1/referrals/me`, {
    headers: cookie ? { cookie } : {},
  });

/** Someone the referrer brought in, optionally with a page handle and stages reached. */
async function refer(referrer, { handle, pageLive, qualified, excluded } = {}) {
  const code = await ensureReferralCode(database.db, referrer.userId);
  const [{ id: userId }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`referred-${randomUUID()}@referral.example`],
  );
  if (handle) {
    await q(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state, first_published_at)
       VALUES (gen_random_uuid(), $1, $2, lower($2), 'Someone', 'live', $3)`,
      [userId, handle, pageLive ? new Date() : null],
    );
  }
  const [{ id }] = await q(
    `INSERT INTO referral_attributions
       (id, user_id, code_id, referrer_user_id, basis, page_live_at, qualified_at, excluded_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'cookie', $4, $5, $6) RETURNING id`,
    [
      userId,
      code.id,
      referrer.userId,
      pageLive ? new Date() : null,
      qualified ? new Date() : null,
      excluded ? new Date() : null,
    ],
  );
  return { userId, attributionId: id };
}

test('without a session the route answers 401', async () => {
  const response = await me();
  assert.equal(response.status, 401);
});

test('while referrals is off the route answers 404, and no code is made', async () => {
  const someone = await person();
  await setSwitch(database.pool, 'referrals', false);
  try {
    const response = await me(someone.cookie);
    assert.equal(response.status, 404);
    assert.deepEqual(
      await q(`SELECT 1 FROM referral_codes WHERE user_id = $1`, [
        someone.userId,
      ]),
      [],
    );
  } finally {
    await setSwitch(database.pool, 'referrals', true);
  }
});

test('the first call makes the code, every later call shows the same one, with the link', async () => {
  const someone = await person();
  const first = await me(someone.cookie);
  assert.equal(first.status, 200);
  const { data } = await first.json();
  assert.match(data.code, /^[A-HJKMNP-Z2-9]{7}$/);
  assert.equal(data.link, `${WEB}/r/${data.code}`);
  assert.equal(data.codeActive, true);
  assert.deepEqual(data.counts, {
    signedUp: 0,
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
  });
  const again = (await (await me(someone.cookie)).json()).data;
  assert.equal(again.code, data.code);
  const rows = await q(`SELECT code FROM referral_codes WHERE user_id = $1`, [
    someone.userId,
  ]);
  assert.equal(rows.length, 1);
});

test('a normal person sees counts without excluded referrals, and no people list', async () => {
  const referrer = await person();
  await refer(referrer);
  await refer(referrer, { handle: 'me_live', pageLive: true });
  await refer(referrer, { handle: 'me_q', pageLive: true, qualified: true });
  await refer(referrer, { handle: 'me_gone', pageLive: true, excluded: true });
  const response = await me(referrer.cookie);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.counts, {
    signedUp: 3,
    pageLive: 2,
    firstTip: 0,
    qualified: 1,
  });
  assert.equal(data.people, undefined);
  assert.ok(!JSON.stringify(data).includes('me_'), 'no names for a person');
});

test('stages are advanced before the counts are read', async () => {
  const referrer = await person();
  // Their page went live, but nothing has moved the referral on yet.
  await refer(referrer, { handle: 'me_advance' });
  await q(
    `UPDATE profiles SET first_published_at = now() WHERE handle_lower = 'me_advance'`,
  );
  const { data } = await (await me(referrer.cookie)).json();
  assert.deepEqual(data.counts, {
    signedUp: 1,
    pageLive: 1,
    firstTip: 0,
    qualified: 0,
  });
});

test('a BRM sees names and stage dates, and the body holds no amounts, flags or emails', async () => {
  const brm = await person();
  const email = `brm-${randomUUID()}@referral.example`;
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [brm.userId, email],
  );
  await makeBrm(database.db, {
    actorId: staffId,
    email,
    displayName: 'A Brand Person',
    startsOn: '2020-01-01',
  });
  const named = await refer(brm, {
    handle: 'me_named',
    pageLive: true,
    qualified: true,
  });
  await refer(brm);
  await refer(brm, { handle: 'me_excluded', pageLive: true, excluded: true });
  // A flag on a referral never reaches the BRM.
  await q(
    `INSERT INTO referral_flags (id, attribution_id, kind) VALUES (gen_random_uuid(), $1, 'same_bank')`,
    [named.attributionId],
  );
  const response = await me(brm.cookie);
  assert.equal(response.status, 200);
  const text = await response.text();
  const { data } = JSON.parse(text);
  assert.deepEqual(data.counts, {
    signedUp: 2,
    pageLive: 1,
    firstTip: 0,
    qualified: 1,
  });
  assert.equal(data.people.length, 2);
  const byName = Object.fromEntries(data.people.map((p) => [p.name, p]));
  assert.equal(byName.me_named.kind, 'person');
  assert.equal(byName.me_named.stage, 'qualified');
  assert.ok(byName.me_named.signedUpAt && byName.me_named.qualifiedAt);
  assert.equal(byName.null.name, null);
  assert.equal(byName.null.stage, 'signed_up');
  assert.equal(byName.null.pageLiveAt, null);
  assert.ok(!('me_excluded' in byName));
  for (const word of ['gross', 'Minor', 'flag', '@', 'same_bank']) {
    assert.ok(!text.includes(word), `the body must not contain ${word}`);
  }
});

test('once the BRM period has ended the list goes away', async () => {
  const brm = await person();
  const email = `brm-${randomUUID()}@referral.example`;
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [brm.userId, email],
  );
  await makeBrm(database.db, {
    actorId: staffId,
    email,
    displayName: 'Ended Person',
    startsOn: '2020-01-01',
  });
  await refer(brm, { handle: 'me_ended', pageLive: true });
  assert.ok((await (await me(brm.cookie)).json()).data.people);
  await q(
    `UPDATE referral_brms SET ends_on = '2020-06-01' WHERE user_id = $1`,
    [brm.userId],
  );
  const { data } = await (await me(brm.cookie)).json();
  assert.equal(data.people, undefined);
  assert.equal(data.counts.signedUp, 1);
});

test('a switched-off code shows as inactive and still counts what it brought', async () => {
  const referrer = await person();
  await refer(referrer, { handle: 'me_off', pageLive: true });
  await q(
    `UPDATE referral_codes SET switched_off_at = now() WHERE user_id = $1`,
    [referrer.userId],
  );
  const { data } = await (await me(referrer.cookie)).json();
  assert.equal(data.codeActive, false);
  assert.match(data.code, /^[A-HJKMNP-Z2-9]{7}$/);
  assert.equal(data.counts.signedUp, 1);
});

test('the route is read only: a POST is not a route', async () => {
  const someone = await person();
  const response = await fetch(`${stack.api}/v1/referrals/me`, {
    method: 'POST',
    headers: browserHeaders(someone.cookie),
    body: '{}',
  });
  assert.equal(response.status, 404);
});

test('while referrals is off the route answers 404 however many requests come, never 429', async () => {
  const off = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  const deadline = Date.now() + 10_000;
  while ((await fetch(`${off.api}/health/ready`)).status !== 200) {
    if (Date.now() > deadline) throw new Error('API never became ready');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // A fixed one-minute window must not roll over mid-test.
  const into = Date.now() % 60_000;
  if (into > 50_000)
    await new Promise((resolve) => setTimeout(resolve, 60_500 - into));
  await setSwitch(database.pool, 'referrals', false);
  try {
    for (let n = 0; n < 130; n++) {
      const response = await fetch(`${off.api}/v1/referrals/me`);
      assert.equal(response.status, 404, `request ${n + 1}`);
    }
  } finally {
    await setSwitch(database.pool, 'referrals', true);
    await off.stop();
  }
});
