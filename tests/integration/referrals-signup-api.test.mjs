import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { ensureReferralCode } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  referralKeys,
  signReferralCookie,
} from '../../apps/api/dist/referrals/referral-tokens.js';
import {
  AUTH_CODE_SECRET,
  browserHeaders,
  startStack,
  uniquePrefix,
} from './helpers.mjs';

// A referral reaches the new account at /v1/auth/verify: cookie, then typed code. Never fails sign-in.

let database;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
});
after(async () => {
  await database?.close();
});

const usedCodes = new Set();
const unique = () => `a@${uniquePrefix()}.example`;
const cookieValue = (code, firstSeenMs = Date.now()) =>
  signReferralCookie(referralKeys(AUTH_CODE_SECRET).cookieKey, {
    code,
    firstSeenMs,
  });
const SIGNALS = {
  userAgent: 'test-agent',
  platform: 'test',
  screen: '1x1',
  timezone: 'UTC',
  canvasHash: 'canvas-test',
};

/** A stack with the given switches; `run` gets helpers bound to it. */
async function withStack(apiEnv, run) {
  // Switch seeds are kept in the database, so each stack starts from an empty one.
  await database.reset();
  const stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { RATE_LIMIT_AUTH_PER_HOUR: '1000', ...apiEnv },
  });
  const sessions = new Map();
  const post = (path, body, cookie) =>
    fetch(`${stack.api}${path}`, {
      method: 'POST',
      headers: browserHeaders(cookie),
      body: JSON.stringify(body),
    });
  async function codeFor(email) {
    const [local, domain] = email.split('@');
    const hint = `${local[0]}•••@${domain}`;
    for (let i = 0; i < 100; i++) {
      const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
      const mail = data.find(
        (m) =>
          m.to === hint &&
          m.subject?.toLowerCase().includes('sign-in code') &&
          !usedCodes.has(m.id),
      );
      if (mail) {
        usedCodes.add(mail.id);
        return /\b(\d{6})\b/.exec(mail.body)[1];
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('no code arrived');
  }
  /** Signs `email` in with extra verify fields and cookies; returns the response data. */
  async function signIn(email, extra = {}, cookie) {
    assert.equal((await post('/v1/auth/code', { email })).status, 202);
    const code = await codeFor(email);
    const verify = await post(
      '/v1/auth/verify',
      { email, code, ...extra },
      cookie,
    );
    assert.equal(verify.status, 200);
    const data = (await verify.json()).data;
    const session = verify.headers
      .getSetCookie()
      .find((c) => c.startsWith('tipme_session='));
    sessions.set(data.userId, session?.split(';')[0]);
    return data;
  }
  /** The bell of a user signed in on this stack, as the app reads it. */
  async function bell(userId) {
    const res = await fetch(`${stack.api}/v1/me/notifications`, {
      headers: browserHeaders(sessions.get(userId)),
    });
    assert.equal(res.status, 200);
    return (await res.json()).data;
  }
  try {
    await run({ signIn, bell });
  } finally {
    await stack.stop();
  }
}

const attributionOf = async (userId) =>
  (
    await database.pool.query(
      'SELECT basis, code_id, referrer_user_id, browser_hash, device_hash FROM referral_attributions WHERE user_id = $1',
      [userId],
    )
  ).rows[0];
const fingerprintOf = async (userId) =>
  (
    await database.pool.query(
      'SELECT device_fingerprint FROM sessions WHERE user_id = $1',
      [userId],
    )
  ).rows[0].device_fingerprint;

/** A referrer who signed up on this stack, with a live code. */
async function referrer(signIn) {
  const { userId } = await signIn(unique());
  return { userId, link: await ensureReferralCode(database.db, userId) };
}

test('a sign-up with a valid tipme_ref cookie attaches the referral on the cookie basis', async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn }) => {
    const { userId: referrerId, link } = await referrer(signIn);
    const device = 'a-browser-device-cookie-value';
    const data = await signIn(
      unique(),
      {},
      `tipme_ref=${cookieValue(link.code)}; tipme_device=${device}`,
    );
    assert.equal(data.isNew, true);
    const row = await attributionOf(data.userId);
    assert.equal(row.basis, 'cookie');
    assert.equal(row.code_id, link.id);
    assert.equal(row.referrer_user_id, referrerId);
    // The browser hash is the device cookie's SHA-256, kept apart from the signal hash.
    assert.equal(
      row.browser_hash,
      createHash('sha256').update(device).digest('hex'),
    );
    assert.equal(row.device_hash, null);
  });
});

test('a typed code attaches on the typed basis when there is no cookie', async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn }) => {
    const { link } = await referrer(signIn);
    const data = await signIn(unique(), { referralCode: link.code });
    const row = await attributionOf(data.userId);
    assert.equal(row.basis, 'typed');
    assert.equal(row.code_id, link.id);
  });
});

test('a forged cookie and no typed code still creates the account, with no attribution', async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn }) => {
    const { link } = await referrer(signIn);
    const [body] = cookieValue(link.code).split('.');
    for (const forged of [`${body}.AAAA`, `${link.code}`, 'junk']) {
      const data = await signIn(unique(), {}, `tipme_ref=${forged}`);
      assert.equal(data.isNew, true);
      assert.equal(await attributionOf(data.userId), undefined);
    }
    // A cookie signed by another key is just as forged.
    const foreign = signReferralCookie(referralKeys('x'.repeat(32)).cookieKey, {
      code: link.code,
      firstSeenMs: Date.now(),
    });
    const data = await signIn(unique(), {}, `tipme_ref=${foreign}`);
    assert.equal(await attributionOf(data.userId), undefined);
  });
});

test('a cookie older than 30 days is not trusted', async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn }) => {
    const { link } = await referrer(signIn);
    const old = cookieValue(link.code, Date.now() - 31 * 86_400_000);
    const data = await signIn(unique(), {}, `tipme_ref=${old}`);
    assert.equal(data.isNew, true);
    assert.equal(await attributionOf(data.userId), undefined);
  });
});

test('with the referrals switch off, a valid cookie and a typed code attach nothing', async () => {
  await withStack({}, async ({ signIn }) => {
    const { link } = await referrer(signIn);
    const data = await signIn(
      unique(),
      { referralCode: link.code },
      `tipme_ref=${cookieValue(link.code)}`,
    );
    assert.equal(data.isNew, true);
    assert.equal(await attributionOf(data.userId), undefined);
  });
});

test('with device matching off, sent signals store no fingerprint', async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn }) => {
    const data = await signIn(unique(), { deviceSignals: SIGNALS });
    assert.equal(await fingerprintOf(data.userId), null);
  });
});

test('with device matching on, the session stores the signal hash and the attribution keeps it', async () => {
  await withStack(
    { REFERRALS: 'on', REFERRAL_DEVICE_MATCH: 'on' },
    async ({ signIn }) => {
      const { link } = await referrer(signIn);
      const data = await signIn(
        unique(),
        { deviceSignals: SIGNALS },
        `tipme_ref=${cookieValue(link.code)}`,
      );
      const fingerprint = await fingerprintOf(data.userId);
      assert.match(fingerprint, /^[0-9a-f]{64}$/);
      assert.equal((await attributionOf(data.userId)).device_hash, fingerprint);
      // No signals sent: nothing to store.
      const bare = await signIn(unique());
      assert.equal(await fingerprintOf(bare.userId), null);
    },
  );
});

test('with device matching on but referrals off, sent signals store no fingerprint', async () => {
  await withStack({ REFERRAL_DEVICE_MATCH: 'on' }, async ({ signIn }) => {
    const data = await signIn(unique(), { deviceSignals: SIGNALS });
    assert.equal(await fingerprintOf(data.userId), null);
  });
});

test('weak signals ({} or a near-empty set) store no fingerprint and no device hash', async () => {
  await withStack(
    { REFERRALS: 'on', REFERRAL_DEVICE_MATCH: 'on' },
    async ({ signIn }) => {
      const { link } = await referrer(signIn);
      for (const weak of [
        {},
        { userAgent: 'x' },
        { platform: 'p', screen: '1x1' },
      ]) {
        const data = await signIn(
          unique(),
          { deviceSignals: weak },
          `tipme_ref=${cookieValue(link.code)}`,
        );
        assert.equal(await fingerprintOf(data.userId), null);
        assert.equal((await attributionOf(data.userId)).device_hash, null);
      }
    },
  );
});

test('malformed device signals never fail sign-in: they count as no signals, and the referral still attaches', async () => {
  await withStack(
    { REFERRALS: 'on', REFERRAL_DEVICE_MATCH: 'on' },
    async ({ signIn }) => {
      const { link } = await referrer(signIn);
      for (const bad of [
        { ...SIGNALS, newerSignal: 'from a newer web build' },
        { ...SIGNALS, userAgent: 'x'.repeat(600) },
        { ...SIGNALS, languages: Array.from({ length: 30 }, () => 'en') },
        {
          ...SIGNALS,
          canvasHash: 'c'.repeat(500),
          webglHash: 'w'.repeat(500),
          audioHash: 'a'.repeat(500),
          platform: 'p'.repeat(500),
          screen: 's'.repeat(500),
          timezone: 't'.repeat(500),
          userAgent: 'u'.repeat(500),
          languages: Array.from({ length: 20 }, () => 'l'.repeat(100)),
        },
        'not an object',
        42,
        ['a list'],
      ]) {
        const data = await signIn(
          unique(),
          { deviceSignals: bad },
          `tipme_ref=${cookieValue(link.code)}`,
        );
        assert.equal(data.isNew, true);
        assert.equal(await fingerprintOf(data.userId), null);
        const row = await attributionOf(data.userId);
        assert.equal(row.basis, 'cookie');
        assert.equal(row.device_hash, null);
      }
    },
  );
});

test("a sign-up through a link puts a signed-up notice in the referrer's bell, and none with referrals off", async () => {
  await withStack({ REFERRALS: 'on' }, async ({ signIn, bell }) => {
    const { userId: referrerId, link } = await referrer(signIn);
    assert.deepEqual(
      (await bell(referrerId)).filter((n) => n.kind === 'referral_signed_up'),
      [],
    );
    await signIn(unique(), {}, `tipme_ref=${cookieValue(link.code)}`);
    const notes = (await bell(referrerId)).filter(
      (n) => n.kind === 'referral_signed_up',
    );
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, 'Someone signed up with your link');
  });
  await withStack({}, async ({ signIn, bell }) => {
    const { userId: referrerId, link } = await referrer(signIn);
    await signIn(unique(), {}, `tipme_ref=${cookieValue(link.code)}`);
    assert.deepEqual(
      (await bell(referrerId)).filter((n) => n.kind.startsWith('referral_')),
      [],
    );
  });
});
