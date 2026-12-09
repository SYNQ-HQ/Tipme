import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  attachReferral,
  ensureReferralCode,
  findLiveCode,
  mailSealing,
  pendingCodeFor,
  recordDeviceMark,
  requestEmailSignInCode,
  verifyEmailSignInCode,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

const NOW = new Date('2026-12-08T10:00:00Z');
const daysAgo = (n, from = NOW) => new Date(from.getTime() - n * 86_400_000);
const ALPHABET = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{7}$/;
const sealing = mailSealing(Buffer.alloc(32, 7));
const secret = 'test-auth-code-secret-at-least-32-chars!';

async function fresh(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const query = (sql, params) => database.pool.query(sql, params);
  const rows = (sql, params) => query(sql, params).then((r) => r.rows);
  const [{ user_id: ada }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  const [{ user_id: tobi }] = await rows(
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  const code = (userId, text, off = null) =>
    query(
      `INSERT INTO referral_codes (id, code, user_id, switched_off_at) VALUES ($1, $2, $3, $4) RETURNING id`,
      [randomUUID(), text, userId, off],
    ).then((r) => r.rows[0].id);
  const newUser = async () => {
    const id = randomUUID();
    await query(`INSERT INTO users (id, email) VALUES ($1, $2)`, [
      id,
      `u${id}@example.com`,
    ]);
    return id;
  };
  const attach = async (userId, referral, now = NOW) =>
    db.transaction((tx) =>
      attachReferral(tx, {
        userId,
        referral: {
          cookieCode: null,
          deviceHash: null,
          typedCode: null,
          browserHash: null,
          ...referral,
        },
        now,
      }),
    );
  const attribution = (userId) =>
    rows(`SELECT * FROM referral_attributions WHERE user_id = $1`, [
      userId,
    ]).then((r) => r[0] ?? null);
  const flags = (userId) =>
    rows(
      `SELECT f.kind FROM referral_flags f JOIN referral_attributions a ON a.id = f.attribution_id
       WHERE a.user_id = $1 ORDER BY f.kind`,
      [userId],
    ).then((r) => r.map((x) => x.kind));
  const signIn = async (email, referral) => {
    await requestEmailSignInCode(db, sealing, { email, secret });
    const mails = await queuedMail(db, sealing, { limit: 20 });
    const code = mails.find((m) => m.type === 'sign_in_code').data.code;
    return verifyEmailSignInCode(db, sealing, {
      email,
      code,
      secret,
      deviceHash: 'cookie-hash',
      webOrigin: 'https://usetipme.xyz',
      ...(referral ? { referral } : {}),
    });
  };
  return {
    ...database,
    query,
    rows,
    code,
    newUser,
    attach,
    attribution,
    flags,
    signIn,
    ada,
    tobi,
  };
}

const none = {
  cookieCode: null,
  deviceHash: null,
  typedCode: null,
  browserHash: null,
};

test('ensureReferralCode twice returns the same 7-character code', async (t) => {
  const { db, ada } = await fresh(t);
  const first = await ensureReferralCode(db, ada);
  const second = await ensureReferralCode(db, ada);
  assert.match(first.code, ALPHABET);
  assert.deepEqual(second, first);
});

test('two parallel ensureReferralCode calls create one row', async (t) => {
  const { db, ada, rows } = await fresh(t);
  const [a, b] = await Promise.all([
    ensureReferralCode(db, ada),
    ensureReferralCode(db, ada),
  ]);
  assert.deepEqual(a, b);
  const all = await rows('SELECT id FROM referral_codes WHERE user_id = $1', [
    ada,
  ]);
  assert.equal(all.length, 1);
});

test('findLiveCode matches without case and ignores switched-off codes', async (t) => {
  const { db, code, ada, tobi } = await fresh(t);
  const id = await code(ada, 'AB2CD3E');
  await code(tobi, 'OFFF222', new Date());
  assert.deepEqual(await findLiveCode(db, 'ab2cd3e'), { id, userId: ada });
  assert.equal(await findLiveCode(db, 'OFFF222'), null);
  assert.equal(await findLiveCode(db, 'NOPE222'), null);
  assert.equal(await findLiveCode(db, '!!'), null);
});

test('a second code with a valid cookie is kept out; the first stays', async (t) => {
  const { db, code, ada, tobi } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  const b = await code(tobi, 'BBBB222');
  const mark = (codeId, hadValidCookie, now = NOW) =>
    recordDeviceMark(db, { deviceHash: 'H', codeId, hadValidCookie, now });
  assert.equal(await mark(a, false), 'recorded');
  assert.equal(await mark(b, true), 'kept');
  assert.equal(await mark(a, false), 'kept');
  assert.deepEqual(
    await pendingCodeFor(db, { cookieCode: null, deviceHash: 'H', now: NOW }),
    { code: 'AAAA222', basis: 'device' },
  );
});

test('look-alike phones: two codes without a cookie leave no device answer', async (t) => {
  const { db, code, ada, tobi } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  const b = await code(tobi, 'BBBB222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: NOW,
  });
  assert.equal(
    await recordDeviceMark(db, {
      deviceHash: 'H',
      codeId: b,
      hadValidCookie: false,
      now: NOW,
    }),
    'recorded',
  );
  assert.equal(
    await pendingCodeFor(db, { cookieCode: null, deviceHash: 'H', now: NOW }),
    null,
  );
  // The cookie still answers.
  assert.deepEqual(
    await pendingCodeFor(db, {
      cookieCode: 'bbbb222',
      deviceHash: 'H',
      now: NOW,
    }),
    { code: 'BBBB222', basis: 'cookie' },
  );
});

test('after 31 days a new code replaces an expired mark', async (t) => {
  const { db, code, ada, tobi } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  const b = await code(tobi, 'BBBB222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: daysAgo(31),
  });
  assert.equal(
    await pendingCodeFor(db, { cookieCode: null, deviceHash: 'H', now: NOW }),
    null,
  );
  assert.equal(
    await recordDeviceMark(db, {
      deviceHash: 'H',
      codeId: b,
      hadValidCookie: true,
      now: NOW,
    }),
    'recorded',
  );
  assert.deepEqual(
    await pendingCodeFor(db, { cookieCode: null, deviceHash: 'H', now: NOW }),
    { code: 'BBBB222', basis: 'device' },
  );
});

test('a device mark attaches by device; a second account on a used mark raises mark_reused', async (t) => {
  const { db, code, ada, newUser, attach, attribution, flags } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: NOW,
  });
  const one = await newUser();
  const two = await newUser();
  assert.equal(await attach(one, { deviceHash: 'H' }), 'attached');
  assert.equal((await attribution(one)).basis, 'device');
  assert.deepEqual(await flags(one), []);
  assert.equal(await attach(two, { deviceHash: 'H' }), 'attached');
  assert.deepEqual(await flags(two), ['mark_reused']);
});

test('cookie beats device', async (t) => {
  const { db, code, ada, tobi, newUser, attach, attribution } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  await code(tobi, 'BBBB222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: NOW,
  });
  const user = await newUser();
  await attach(user, { cookieCode: 'BBBB222', deviceHash: 'H' });
  const row = await attribution(user);
  assert.equal(row.basis, 'cookie');
  assert.equal(row.referrer_user_id, tobi);
});

test('device collision with a cookie that attached raises device_collision', async (t) => {
  const { db, code, ada, tobi, newUser, attach, flags } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  const b = await code(tobi, 'BBBB222');
  for (const codeId of [a, b])
    await recordDeviceMark(db, {
      deviceHash: 'H',
      codeId,
      hadValidCookie: false,
      now: NOW,
    });
  const withCookie = await newUser();
  await attach(withCookie, { cookieCode: 'AAAA222', deviceHash: 'H' });
  assert.deepEqual(await flags(withCookie), ['device_collision']);
  // With nothing else to attach on, a collision gives no referral and records nothing.
  const bare = await newUser();
  assert.equal(await attach(bare, { deviceHash: 'H' }), 'none');
  const typed = await newUser();
  assert.equal(
    await attach(typed, { deviceHash: 'H', typedCode: 'bbbb222' }),
    'attached',
  );
  assert.deepEqual(await flags(typed), ['device_collision']);
});

test('a typed code is not trusted when a device mark exists', async (t) => {
  const { db, code, ada, tobi, newUser, attach, attribution } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  await code(tobi, 'BBBB222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: NOW,
  });
  const user = await newUser();
  await attach(user, { deviceHash: 'H', typedCode: 'BBBB222' });
  assert.equal((await attribution(user)).referrer_user_id, ada);
});

test('a code owned by the new account, or switched off, attaches nothing', async (t) => {
  const { code, ada, tobi, attach, attribution, newUser } = await fresh(t);
  await code(ada, 'AAAA222');
  await code(tobi, 'OFFF222', new Date());
  assert.equal(await attach(ada, { cookieCode: 'AAAA222' }), 'none');
  const user = await newUser();
  assert.equal(await attach(user, { cookieCode: 'OFFF222' }), 'none');
  assert.equal(await attribution(user), null);
});

test('a new account with a typed code is attached with basis typed', async (t) => {
  const { code, ada, signIn, attribution } = await fresh(t);
  await code(ada, 'AAAA222');
  const result = await signIn('typed@example.com', {
    ...none,
    typedCode: 'aaaa222',
  });
  assert.equal(result.created, true);
  const row = await attribution(result.userId);
  assert.equal(row.basis, 'typed');
  assert.equal(row.referrer_user_id, ada);
});

test('cookie and a different typed code: the cookie wins', async (t) => {
  const { code, ada, tobi, signIn, attribution, rows } = await fresh(t);
  await code(ada, 'AAAA222');
  const b = await code(tobi, 'BBBB222');
  const result = await signIn('both@example.com', {
    ...none,
    cookieCode: 'BBBB222',
    typedCode: 'AAAA222',
  });
  const row = await attribution(result.userId);
  assert.equal(row.basis, 'cookie');
  assert.equal(row.code_id, b);
  assert.equal(
    (await rows('SELECT count(*)::int AS n FROM referral_attributions'))[0].n,
    1,
  );
});

test('an existing account signing in with a cookie gets no attribution', async (t) => {
  const { code, ada, signIn, attribution } = await fresh(t);
  await code(ada, 'AAAA222');
  const first = await signIn('again@example.com');
  assert.equal(first.created, true);
  const second = await signIn('again@example.com', {
    ...none,
    cookieCode: 'AAAA222',
  });
  assert.equal(second.created, false);
  assert.equal(await attribution(first.userId), null);
});

test('a switched-off code still lets the account be created, with no referral', async (t) => {
  const { code, ada, signIn, attribution } = await fresh(t);
  await code(ada, 'OFFF222', new Date());
  const result = await signIn('off@example.com', {
    ...none,
    cookieCode: 'OFFF222',
    typedCode: 'OFFF222',
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.created, true);
  assert.equal(await attribution(result.userId), null);
});

test('a referral insert that errors still gives created: true and no attribution', async (t) => {
  const { code, ada, signIn, attribution, query, rows } = await fresh(t);
  await code(ada, 'AAAA222');
  await query(`CREATE FUNCTION referral_test_boom() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'boom'; END $$ LANGUAGE plpgsql`);
  await query(`CREATE TRIGGER referral_test_boom BEFORE INSERT ON referral_attributions
    FOR EACH ROW EXECUTE FUNCTION referral_test_boom()`);
  const warnings = [];
  const warn = console.warn;
  console.warn = (line) => warnings.push(String(line));
  try {
    const result = await signIn('boom@example.com', {
      ...none,
      cookieCode: 'AAAA222',
    });
    assert.equal(result.status, 'ok');
    assert.equal(result.created, true);
    assert.equal(await attribution(result.userId), null);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /referral\.attach_failed/);
    assert.doesNotMatch(warnings[0], /boom@example/);
    assert.equal(
      (
        await rows('SELECT count(*)::int AS n FROM users WHERE email = $1', [
          'boom@example.com',
        ])
      )[0].n,
      1,
    );
  } finally {
    console.warn = warn;
    await query('DROP TRIGGER referral_test_boom ON referral_attributions');
    await query('DROP FUNCTION referral_test_boom()');
  }
});

test('a browser hash equal to one of the referrer sessions raises same_browser', async (t) => {
  const { code, ada, query, newUser, attach, flags } = await fresh(t);
  await code(ada, 'AAAA222');
  await query(
    `INSERT INTO sessions (id, user_id, token_sha256, device_hash, created_at, last_seen_at, expires_at)
     VALUES ($1, $2, $3, 'BR', $4, $4, $5)`,
    [randomUUID(), ada, randomUUID(), NOW, new Date(NOW.getTime() + 1e9)],
  );
  const user = await newUser();
  await attach(user, { cookieCode: 'AAAA222', browserHash: 'BR' });
  assert.deepEqual(await flags(user), ['same_browser']);
});

test('a device hash equal to one of the referrer session fingerprints raises same_device', async (t) => {
  const { code, ada, query, newUser, attach, flags } = await fresh(t);
  await code(ada, 'AAAA222');
  await query(
    `INSERT INTO sessions (id, user_id, token_sha256, device_fingerprint, created_at, last_seen_at, expires_at)
     VALUES ($1, $2, $3, 'FP', $4, $4, $5)`,
    [randomUUID(), ada, randomUUID(), NOW, new Date(NOW.getTime() + 1e9)],
  );
  const user = await newUser();
  await attach(user, { cookieCode: 'AAAA222', deviceHash: 'FP' });
  assert.deepEqual(await flags(user), ['same_device']);
});

test('the sixth sign-up in 24 h from one hash on one code raises burst', async (t) => {
  const { code, ada, newUser, attach, flags } = await fresh(t);
  await code(ada, 'AAAA222');
  const users = [];
  for (let i = 0; i < 6; i += 1) {
    const user = await newUser();
    users.push(user);
    await attach(user, { cookieCode: 'AAAA222', browserHash: 'SAME' });
  }
  for (const user of users.slice(0, 5)) assert.deepEqual(await flags(user), []);
  assert.deepEqual(await flags(users[5]), ['burst']);
});

test('sign-ups more than a day apart do not make a burst', async (t) => {
  const { code, ada, newUser, attach, flags } = await fresh(t);
  await code(ada, 'AAAA222');
  for (let i = 0; i < 5; i += 1)
    await attach(
      await newUser(),
      { cookieCode: 'AAAA222', browserHash: 'SAME' },
      daysAgo(2),
    );
  const sixth = await newUser();
  await attach(sixth, { cookieCode: 'AAAA222', browserHash: 'SAME' });
  assert.deepEqual(await flags(sixth), []);
});

test('a cookie naming a switched-off code plus a typed live code attaches as typed', async (t) => {
  const { code, ada, tobi, newUser, attach, attribution } = await fresh(t);
  await code(ada, 'OFFF222', new Date());
  const live = await code(tobi, 'BBBB222');
  const user = await newUser();
  assert.equal(
    await attach(user, { cookieCode: 'OFFF222', typedCode: 'BBBB222' }),
    'attached',
  );
  const row = await attribution(user);
  assert.equal(row.basis, 'typed');
  assert.equal(row.code_id, live);
});

test('an unknown cookie code plus a typed live code attaches as typed', async (t) => {
  const { code, ada, newUser, attach, attribution } = await fresh(t);
  await code(ada, 'AAAA222');
  const user = await newUser();
  await attach(user, { cookieCode: 'NOPE222', typedCode: 'AAAA222' });
  assert.equal((await attribution(user)).basis, 'typed');
});

test('a device whose only live mark is switched off plus a typed live code attaches as typed', async (t) => {
  const { db, code, query, ada, tobi, newUser, attach, attribution } =
    await fresh(t);
  const off = await code(ada, 'OFFF222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: off,
    hadValidCookie: false,
    now: NOW,
  });
  await query('UPDATE referral_codes SET switched_off_at = $1 WHERE id = $2', [
    NOW,
    off,
  ]);
  await code(tobi, 'BBBB222');
  const user = await newUser();
  await attach(user, { deviceHash: 'H', typedCode: 'BBBB222' });
  const row = await attribution(user);
  assert.equal(row.basis, 'typed');
  assert.equal(row.referrer_user_id, tobi);
});

test('a user whose only code is switched off gets null and no new row', async (t) => {
  const { db, code, rows, ada } = await fresh(t);
  await code(ada, 'OFFF222', new Date());
  assert.equal(await ensureReferralCode(db, ada), null);
  const all = await rows('SELECT id FROM referral_codes WHERE user_id = $1', [
    ada,
  ]);
  assert.equal(all.length, 1);
});

test('the seventh sign-up in the window is flagged burst too', async (t) => {
  const { code, ada, newUser, attach, flags } = await fresh(t);
  await code(ada, 'AAAA222');
  let last;
  for (let i = 0; i < 7; i += 1) {
    last = await newUser();
    await attach(last, { cookieCode: 'AAAA222', browserHash: 'SAME' });
  }
  assert.deepEqual(await flags(last), ['burst']);
});

/**
 * Runs one sign-up per user in its own transaction, truly concurrent: every transaction has begun
 * (and run a first statement) before any calls attachReferral; each then pauses 0.2 s before it
 * commits, so without a per-code lock the transactions overlap and none sees the others' rows.
 */
async function parallelAttach(db, users, referral, { stagger = false } = {}) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return Promise.all(
    users.map((userId, index) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1`);
        arrived += 1;
        if (arrived === users.length) release();
        await gate;
        // Staggered: transaction i reaches the lock i x 100 ms after the first, with a `now` that
        // is 1 s EARLIER each time, so lock order and `now` order are opposite.
        if (stagger)
          await new Promise((resolve) => setTimeout(resolve, index * 100));
        const result = await attachReferral(tx, {
          userId,
          referral: {
            cookieCode: null,
            deviceHash: null,
            typedCode: null,
            browserHash: null,
            ...referral,
          },
          now: stagger ? new Date(NOW.getTime() - index * 1000) : NOW,
        });
        await tx.execute(sql`SELECT pg_sleep(0.2)`);
        return result;
      }),
    ),
  );
}

test('parallel sign-ups on one code from one browser still raise burst from the sixth', async (t) => {
  const { db, rows, code, ada, newUser } = await fresh(t);
  await code(ada, 'AAAA222');
  const users = [];
  for (let i = 0; i < 7; i += 1) users.push(await newUser());
  const results = await parallelAttach(db, users, {
    cookieCode: 'AAAA222',
    browserHash: 'SAME',
  });
  assert.deepEqual(results, Array(7).fill('attached'));
  const burst = await rows(
    `SELECT f.id FROM referral_flags f WHERE f.kind = 'burst'`,
  );
  assert.equal(burst.length, 2);
});

test('parallel sign-ups whose clocks run opposite to lock order still raise burst on the 6th and 7th', async (t) => {
  const { db, rows, code, ada, newUser } = await fresh(t);
  await code(ada, 'AAAA222');
  const users = [];
  for (let i = 0; i < 7; i += 1) users.push(await newUser());
  await parallelAttach(
    db,
    users,
    { cookieCode: 'AAAA222', browserHash: 'SAME' },
    { stagger: true },
  );
  const flagged = await rows(
    `SELECT a.user_id FROM referral_flags f
     JOIN referral_attributions a ON a.id = f.attribution_id WHERE f.kind = 'burst'`,
  );
  // Lock order is the user order, so the 6th and 7th users hold the flags.
  assert.deepEqual(
    flagged.map((r) => r.user_id).sort(),
    [users[5], users[6]].sort(),
  );
});

test('two parallel sign-ups on one device mark raise mark_reused on the later one', async (t) => {
  const { db, rows, code, ada, newUser } = await fresh(t);
  const a = await code(ada, 'AAAA222');
  await recordDeviceMark(db, {
    deviceHash: 'H',
    codeId: a,
    hadValidCookie: false,
    now: NOW,
  });
  const users = [await newUser(), await newUser()];
  const results = await parallelAttach(db, users, { deviceHash: 'H' });
  assert.deepEqual(results, ['attached', 'attached']);
  const reused = await rows(
    `SELECT f.id FROM referral_flags f WHERE f.kind = 'mark_reused'`,
  );
  assert.equal(reused.length, 1);
});

test('a mark for a cookie code runs from the cookie first-seen, and none is written once that is 30 days past', async (t) => {
  const { db, rows, code, ada, tobi } = await fresh(t);
  const a = await code(ada, 'AAAA333');
  const b = await code(tobi, 'BBBB333');
  assert.equal(
    await recordDeviceMark(db, {
      deviceHash: 'FS',
      codeId: a,
      hadValidCookie: true,
      firstSeenAt: daysAgo(29),
      now: NOW,
    }),
    'recorded',
  );
  const [mark] = await rows(
    'SELECT first_seen_at, expires_at FROM referral_device_marks WHERE device_hash = $1',
    ['FS'],
  );
  assert.equal(mark.first_seen_at.toISOString(), daysAgo(29).toISOString());
  assert.equal(mark.expires_at.toISOString(), daysAgo(-1).toISOString());
  // A first-seen 30 days ago or more: the mark would already be dead, so nothing is written.
  assert.equal(
    await recordDeviceMark(db, {
      deviceHash: 'FS2',
      codeId: b,
      hadValidCookie: true,
      firstSeenAt: daysAgo(30),
      now: NOW,
    }),
    'expired',
  );
  assert.deepEqual(
    await rows('SELECT 1 FROM referral_device_marks WHERE device_hash = $1', [
      'FS2',
    ]),
    [],
  );
});
