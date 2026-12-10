import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { get as httpGet } from 'node:http';
import { after, before, test } from 'node:test';
import { ensureReferralCode } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Referral links behind one shared address. Nigerian mobile carriers put many people behind one
// public address (carrier-grade NAT), and a venue's wifi does the same: a BRM's link posted in a
// WhatsApp group, or shown at an event, is opened by many people from one address in a minute.
// Every request in this file comes from 127.0.0.1, so each test is that one address.

const NAVIGATE = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

let database;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
});
after(async () => {
  await database.close();
});

/** A stack with its own rate-limit counters, ready to count. */
async function readyStack(apiEnv = {}) {
  const started = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, ...apiEnv },
  });
  const deadline = Date.now() + 10_000;
  while ((await fetch(`${started.api}/health/ready`)).status !== 200) {
    if (Date.now() > deadline) throw new Error('API never became ready');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return started;
}

/**
 * The fixed one-minute window a burst runs in. Every burst below must land in one window
 * (sameWindow checks), or a new window's fresh allowance would hide a refusal. Each takes a few
 * seconds, so it waits for the next window only when less than `needMs` of this one is left.
 */
async function freshWindow(needMs = 20_000) {
  const into = Date.now() % 60_000;
  if (60_000 - into < needMs)
    await new Promise((resolve) => setTimeout(resolve, 60_050 - into));
  return Math.floor(Date.now() / 60_000);
}
const sameWindow = (window) =>
  assert.equal(
    Math.floor(Date.now() / 60_000),
    window,
    'the burst finished inside one window',
  );

/** Runs `work(1..count)`, `width` at a time: people on one address do not wait for each other. */
async function burst(count, width, work) {
  const results = new Array(count);
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < count) {
        const n = ++next;
        results[n - 1] = await work(n);
      }
    }),
  );
  return results;
}

async function newCode() {
  const { rows } = await database.pool.query(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`r-${randomUUID()}@referral.example`],
  );
  return ensureReferralCode(database.db, rows[0].id);
}

// node:http, not fetch: fetch writes its own Sec-Fetch-Mode, and the link must see a navigation.
const get = (api, path, headers = {}) =>
  new Promise((resolve, reject) => {
    const request = httpGet(`${api}${path}`, { headers }, (response) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () =>
        resolve({
          status: response.statusCode,
          setCookies: response.headers['set-cookie'] ?? [],
          json: () => JSON.parse(text),
        }),
      );
    });
    request.on('error', reject);
  });
const post = (api, path, body, cookie) =>
  fetch(`${api}${path}`, {
    method: 'POST',
    headers: browserHeaders(cookie, { 'sec-fetch-mode': 'cors' }),
    body: JSON.stringify(body),
  });
const hasRefCookie = (setCookies) =>
  setCookies.some((c) => c.startsWith('tipme_ref='));

/**
 * One person opening the link in a fresh browser, as the web's /r page does (runReferralVisit in
 * apps/web/src/lib/referral-flow.ts): read the config, post the visit, and when either did not
 * answer ok, go through the API's own link. True when the browser ends up holding the code.
 */
async function openLink(api, code) {
  const config = await get(api, '/v1/referrals/config');
  if (config.status === 200) {
    const visit = await post(api, '/v1/referrals/visit', { code });
    await visit.arrayBuffer();
    if (visit.status === 200) return hasRefCookie(visit.headers.getSetCookie());
  }
  const link = await get(api, `/v1/referrals/r/${code}?next=/sign-up`, {
    ...NAVIGATE,
  });
  assert.equal(link.status, 302, 'the link always sends the person on');
  return hasRefCookie(link.setCookies);
}

test('400 people opening one BRM link from one address in a minute all keep the referral', async (t) => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const link = await newCode();
    const people = 400;
    const window = await freshWindow(30_000);
    const results = await burst(people, 20, () =>
      openLink(stack.api, link.code),
    );
    sameWindow(window);
    const kept = results.filter(Boolean).length;
    t.diagnostic(`kept ${kept} of ${people}`);
    assert.equal(kept, people);
  } finally {
    await stack.stop();
  }
});

test('signed-in people reading the switches on that address do not use up the link', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const link = await newCode();
    const window = await freshWindow();
    // Every dashboard load and every sign-in form reads the config once.
    const reads = await burst(
      300,
      20,
      async () => (await get(stack.api, '/v1/referrals/config')).status,
    );
    assert.deepEqual(new Set(reads), new Set([200]));
    assert.equal(await openLink(stack.api, link.code), true);
    sameWindow(window);
  } finally {
    await stack.stop();
  }
});

test('code guessing is still limited per address: check past 120, visit and the link past 600', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const link = await newCode();
    const statusOf = async (response) => {
      await response.arrayBuffer();
      return response.status;
    };
    const window = await freshWindow();
    const checks = await burst(120, 20, async () =>
      statusOf(
        await post(stack.api, '/v1/referrals/check', { code: 'ABCD234' }),
      ),
    );
    assert.deepEqual(new Set(checks), new Set([200]));
    assert.equal(
      (await post(stack.api, '/v1/referrals/check', { code: link.code }))
        .status,
      429,
    );
    // pending has its own allowance: a full check bucket does not stop the sign-up form's read.
    assert.equal(
      (await post(stack.api, '/v1/referrals/pending', {})).status,
      200,
    );
    // Visits have their own, larger allowance (guesses made through them still stop).
    const visits = await burst(600, 20, async () =>
      statusOf(
        await post(stack.api, '/v1/referrals/visit', { code: 'ABCD234' }),
      ),
    );
    assert.deepEqual(new Set(visits), new Set([200]));
    assert.equal(
      (await post(stack.api, '/v1/referrals/visit', { code: link.code }))
        .status,
      429,
    );
    // The link shares the visits' allowance; past it the person is still sent on, without a code.
    const past = await get(
      stack.api,
      `/v1/referrals/r/${link.code}?next=/sign-up`,
      NAVIGATE,
    );
    assert.equal(past.status, 302);
    assert.equal(hasRefCookie(past.setCookies), false);
    sameWindow(window);
  } finally {
    await stack.stop();
  }
});

test('a hundred and fifty sign-up forms opening on one address in a minute all get their remembered code', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const window = await freshWindow();
    // Each form that opens asks once; a drive on one carrier address opens more than 120 a minute.
    const reads = await burst(150, 20, async () => {
      const response = await post(stack.api, '/v1/referrals/pending', {});
      await response.arrayBuffer();
      return response.status;
    });
    sameWindow(window);
    assert.deepEqual(new Set(reads), new Set([200]));
  } finally {
    await stack.stop();
  }
});

test('code checks from one address are still capped at 120 a minute', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const window = await freshWindow();
    const checks = await burst(120, 20, async () => {
      const response = await post(stack.api, '/v1/referrals/check', {
        code: 'ABCD234',
      });
      await response.arrayBuffer();
      return response.status;
    });
    assert.deepEqual(new Set(checks), new Set([200]));
    assert.equal(
      (await post(stack.api, '/v1/referrals/check', { code: 'ABCD234' }))
        .status,
      429,
    );
    sameWindow(window);
  } finally {
    await stack.stop();
  }
});

test('a person’s own referrals page counts per person, not per address', async () => {
  const stack = await readyStack({ RATE_LIMIT_AUTH_PER_HOUR: '1000' });
  try {
    await setSwitch(database.pool, 'referrals', true);
    const me = (cookie) =>
      fetch(`${stack.api}/v1/referrals/me`, { headers: { cookie } });
    const first = await signIn(stack.api, '+2348031500001');
    const second = await signIn(stack.api, '+2348031500002');
    const window = await freshWindow();
    const reads = await burst(60, 10, async () => {
      const response = await me(first.cookie);
      await response.arrayBuffer();
      return response.status;
    });
    assert.deepEqual(new Set(reads), new Set([200]));
    assert.equal((await me(first.cookie)).status, 429);
    // Someone else on the same address still sees their own page.
    assert.equal((await me(second.cookie)).status, 200);
    sameWindow(window);
  } finally {
    await stack.stop();
  }
});

test('with the switch on, /me without a session answers 401 (the session check runs before the limit)', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    const response = await fetch(`${stack.api}/v1/referrals/me`);
    assert.equal(response.status, 401);
  } finally {
    await stack.stop();
  }
});

test('requests that are not a real visit do not use up a shared address’s link allowance', async () => {
  const stack = await readyStack();
  try {
    await setSwitch(database.pool, 'referrals', true);
    await setSwitch(database.pool, 'referral_device_match', false);
    const link = await newCode();
    const window = await freshWindow();
    // Another site's <img src=".../v1/referrals/r/X"> tags, past the 600 visits allowance.
    const images = await burst(
      601,
      20,
      async () =>
        (
          await get(stack.api, '/v1/referrals/r/ABCD234', {
            'sec-fetch-mode': 'no-cors',
            'sec-fetch-dest': 'image',
          })
        ).status,
    );
    assert.deepEqual(new Set(images), new Set([302]));
    // Cross-site form posts carry no CSRF header: refused, and not counted either (visit past its
    // 600, pending past its 600 and check past 120).
    const forge = (path) => async () => {
      const response = await fetch(`${stack.api}/v1/referrals/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          origin: 'https://evil.example',
        },
        body: JSON.stringify({ code: 'ABCD234' }),
      });
      await response.arrayBuffer();
      return response.status;
    };
    const forged = [
      ...(await burst(601, 20, forge('visit'))),
      ...(await burst(601, 20, forge('pending'))),
      ...(await burst(61, 20, forge('check'))),
    ];
    assert.deepEqual(new Set(forged), new Set([403]));
    const check = await post(stack.api, '/v1/referrals/check', {
      code: link.code,
    });
    assert.equal(check.status, 200);
    // A real person on that address still keeps the referral, through the visit and the link.
    const visit = await post(stack.api, '/v1/referrals/visit', {
      code: link.code,
    });
    assert.equal(visit.status, 200);
    assert.equal(hasRefCookie(visit.headers.getSetCookie()), true);
    const through = await get(
      stack.api,
      `/v1/referrals/r/${link.code}?next=/sign-up`,
      NAVIGATE,
    );
    assert.equal(hasRefCookie(through.setCookies), true);
    sameWindow(window);
  } finally {
    await stack.stop();
  }
});
