import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026), against a pretend
// siteverify that behaves as Cloudflare documents: a token works once, and ages out.

const SITE_KEY = 'pretend-site-key';
const SECRET = 'pretend-turnstile-secret-never-logged';
const OTHER_WIDGETS_SECRET = 'pretend-secret-of-another-widget';
const RELEASE_TOKEN = 'integration-release-check-token-32-chars!';
let database;
let stack;
let bare;
/** Copies with the wrong keys, by what is wrong. */
const wrong = {};
let cloudflare;
let down = false;
/** A whole answer instead of Cloudflare's own, such as a 429. */
let instead = null;
let asked = 0;
const tokens = new Map();
/** A token as the widget would give it, spent on its first check. */
const token = (answer = {}) => {
  const value = `token-never-logged-${randomUUID()}`;
  tokens.set(value, {
    success: true,
    hostname: new URL(WEB).hostname,
    action: 'sign-in-code',
    'error-codes': [],
    ...answer,
  });
  return value;
};
const refusal = (code) => ({ success: false, 'error-codes': [code] });

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  cloudflare = createServer((request, response) => {
    asked += 1;
    if (down) return void request.socket.destroy();
    if (instead) {
      response.writeHead(instead.status, { 'content-type': 'text/html' });
      return void response.end('<html>no</html>');
    }
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { secret, response: given } = JSON.parse(body);
      const known = tokens.get(given);
      tokens.set(given, known && refusal('timeout-or-duplicate'));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify(
          secret !== SECRET && secret !== OTHER_WIDGETS_SECRET
            ? refusal('invalid-input-secret')
            : (known ?? refusal('invalid-input-response')),
        ),
      );
    });
  });
  await new Promise((resolve) => cloudflare.listen(0, '127.0.0.1', resolve));
  const env = {
    WEB_ORIGIN: WEB,
    RATE_LIMIT_AUTH_PER_HOUR: '1000',
    RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    TURNSTILE_VERIFY_URL: `http://127.0.0.1:${cloudflare.address().port}/siteverify`,
  };
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      ...env,
      TURNSTILE_SITE_KEY: SITE_KEY,
      TURNSTILE_SECRET_KEY: SECRET,
      RELEASE_KIND: 'test',
      RELEASE_CHECK_TOKEN: RELEASE_TOKEN,
    },
  });
  // The same copy before the owner adds the secret.
  bare = await startStack({
    databaseUrl: database.url,
    apiEnv: { ...env, TURNSTILE_SITE_KEY: SITE_KEY },
  });
  for (const [name, site, secret] of [
    ['swapped', SECRET, SITE_KEY],
    ['mistyped secret', SITE_KEY, `${SECRET}x`],
    ['another widget’s secret as the site key', OTHER_WIDGETS_SECRET, SECRET],
  ])
    wrong[name] = await startStack({
      databaseUrl: database.url,
      apiEnv: {
        ...env,
        TURNSTILE_SITE_KEY: site,
        TURNSTILE_SECRET_KEY: secret,
      },
    });
});
after(async () => {
  for (const copy of Object.values(wrong)) await copy.stop();
  await bare?.stop();
  await stack?.stop();
  cloudflare?.close();
  await database?.close();
});
beforeEach(async () => {
  down = false;
  instead = null;
  await database.pool.query('DELETE FROM issues');
  // The site key is proven on its first read, before the counting starts.
  await setSwitch(database.pool, 'sign_in_bot_check', true);
  await siteKey(stack.api);
  asked = 0;
});

const newEmail = () => `check-${randomUUID()}@sign-in-check.test`;
async function ask(body, { api = stack.api, headers = {} } = {}) {
  const response = await fetch(`${api}/v1/auth/code`, {
    method: 'POST',
    headers: browserHeaders(undefined, headers),
    body: JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, code: json.error?.code ?? null };
}
const codesFor = async (email) =>
  Number(
    (
      await database.pool.query(
        `SELECT count(*) FROM email_codes WHERE email = $1`,
        [email],
      )
    ).rows[0].count,
  );
const siteKey = async (api) =>
  (await (await fetch(`${api}/health/release`)).json()).data.signInCheckSiteKey;

test('off: a code needs no token, a stray one is ignored, and Cloudflare is never asked', async () => {
  await setSwitch(database.pool, 'sign_in_bot_check', false);
  assert.equal(await siteKey(stack.api), null);
  const email = newEmail();
  assert.equal((await ask({ email })).status, 202);
  assert.equal((await ask({ email, checkToken: 'anything' })).status, 202);
  assert.equal(await codesFor(email), 2);
  assert.equal(asked, 0);
});

test('on: a good token sends the code, once', async () => {
  assert.equal(await siteKey(stack.api), SITE_KEY);
  const email = newEmail();
  const checkToken = token();
  assert.equal((await ask({ email, checkToken })).status, 202);
  assert.equal(await codesFor(email), 1);
  assert.deepEqual(await ask({ email, checkToken }), {
    status: 403,
    code: 'SIGN_IN_CHECK_FAILED',
  });
  assert.equal(await codesFor(email), 1, 'a used token sends nothing');
});

test('on: missing, expired, forged, wrong-hostname and wrong-action tokens send no code', async () => {
  const email = newEmail();
  assert.deepEqual(await ask({ email }), {
    status: 403,
    code: 'SIGN_IN_CHECK_REQUIRED',
  });
  for (const checkToken of [
    token(refusal('timeout-or-duplicate')),
    'forged-token',
    token({ hostname: 'evil.example' }),
    token({ action: 'something-else' }),
  ])
    assert.deepEqual(await ask({ email, checkToken }), {
      status: 403,
      code: 'SIGN_IN_CHECK_FAILED',
    });
  assert.equal(await codesFor(email), 0);
  // Phone codes go through the same request.
  assert.equal((await ask({ phone: '+2348031234567' })).status, 403);
});

test('on: the refusal is the same whether or not the address has an account', async () => {
  const owned = newEmail();
  await database.pool.query(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now())`,
    [owned],
  );
  const refused = await ask({ email: owned });
  assert.equal(refused.status, 403);
  assert.deepEqual(refused, await ask({ email: newEmail() }));
});

test('Cloudflare down: the code still goes, with or without a token, and it is logged', async () => {
  down = true;
  const before = stack.logs.length;
  // Not a reserved domain: those have no per-inbox limit on a test copy. The mail provider is pretend.
  const email = `check-${randomUUID()}@sign-in-check.ng`;
  assert.equal((await ask({ email, checkToken: token() })).status, 202);
  assert.equal((await ask({ email })).status, 202);
  assert.equal(await codesFor(email), 2);
  // Today's limits still hold: three codes an hour for one inbox.
  assert.equal((await ask({ email })).status, 202);
  assert.deepEqual(await ask({ email }), {
    status: 429,
    code: 'TOO_MANY_CODES',
  });
  assert.ok(
    stack.logs
      .slice(before)
      .some((l) => l.event === 'auth.sign_in_check_unreachable'),
  );
});

test('only sending a code is checked: entering it and recovery are not', async () => {
  for (const [path, body] of [
    ['/v1/auth/verify', { email: newEmail(), code: '000000' }],
    ['/v1/auth/email-recovery/start', { email: newEmail() }],
  ]) {
    const response = await fetch(`${stack.api}${path}`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify(body),
    });
    assert.notEqual(response.status, 403, path);
  }
  assert.equal(asked, 0);
});

test('the release check’s own sign-in passes with its token, on a test copy only', async () => {
  const email = newEmail();
  const headers = { authorization: `Bearer ${RELEASE_TOKEN}` };
  assert.equal((await ask({ email }, { headers })).status, 202);
  assert.equal(
    (await ask({ email }, { headers: { authorization: 'Bearer wrong' } }))
      .status,
    403,
  );
});

const openIssues = async () =>
  (
    await database.pool.query(
      `SELECT summary, subject FROM issues WHERE status = 'open'`,
    )
  ).rows;
/** Waits for `read` to give what `ok` accepts: the issue is written after the answer has gone. */
async function until(read, ok) {
  let last;
  for (let i = 0; i < 50; i += 1) {
    last = await read();
    if (ok(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`never came: ${JSON.stringify(last)}`);
}
let staff;
async function set(api, on) {
  staff ??= await opsSignIn(
    stack.api,
    database.db,
    `+23481${String(Date.now()).slice(-8)}`,
  );
  const response = await fetch(`${api}/v1/ops/switches/sign_in_bot_check`, {
    method: 'POST',
    headers: browserHeaders(staff.cookie),
    body: JSON.stringify({ on, reason: 'Bots are asking for codes today' }),
  });
  return { status: response.status, body: await response.json() };
}
const seen = async (api) => {
  const response = await fetch(`${api}/v1/ops/switches`, {
    headers: browserHeaders(staff.cookie),
  });
  return (await response.json()).data.signInCheck;
};
const isOn = async () =>
  (
    await database.pool.query(
      `SELECT enabled FROM feature_switches WHERE key = 'sign_in_bot_check'`,
    )
  ).rows[0].enabled;

test('staff can’t turn it on without both keys, and hear why; off always works', async () => {
  await setSwitch(database.pool, 'sign_in_bot_check', false);
  const refused = await set(bare.api, true);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'SIGN_IN_CHECK_NOT_SET_UP');
  assert.match(refused.body.error.message, /TURNSTILE_SECRET_KEY/);
  assert.equal(await siteKey(bare.api), null);
  assert.equal(await seen(stack.api), null, 'off: nothing to say');
  // One person, no second approval: it moves no money.
  const on = await set(stack.api, true);
  assert.equal(on.status, 200);
  assert.equal(
    on.body.data.switches.find((s) => s.key === 'sign_in_bot_check').on,
    true,
  );
  assert.equal(on.body.data.signInCheck.state, 'working');
  // On with a key gone (removed later): codes go as today, and staff are told.
  assert.equal(
    (await ask({ email: newEmail() }, { api: bare.api })).status,
    202,
  );
  assert.ok(bare.logs.some((l) => l.event === 'auth.sign_in_check_not_set_up'));
  await until(openIssues, (rows) => rows.length === 1);
  assert.equal((await seen(bare.api)).state, 'not_set_up');
  assert.equal((await set(bare.api, false)).status, 200);
  await until(openIssues, (rows) => rows.length === 0);
});

test('wrong keys: it can’t be turned on, and Ops hears why', async () => {
  await setSwitch(database.pool, 'sign_in_bot_check', false);
  for (const [name, copy] of Object.entries(wrong)) {
    const refused = await set(copy.api, true);
    assert.equal(refused.status, 409, name);
    assert.equal(refused.body.error.code, 'SIGN_IN_CHECK_KEYS_REFUSED', name);
    assert.match(refused.body.error.message, /swapped/);
    assert.equal(await isOn(), false, name);
  }
  assert.deepEqual(await openIssues(), [], 'off: nothing is unprotected');
});

test('Cloudflare can’t be reached, or won’t say: it can’t be turned on', async () => {
  await setSwitch(database.pool, 'sign_in_bot_check', false);
  for (const fault of [
    () => (down = true),
    () => ((down = false), (instead = { status: 429 })),
    () => (instead = { status: 200 }),
  ]) {
    fault();
    const refused = await set(stack.api, true);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'SIGN_IN_CHECK_UNREACHABLE');
    assert.equal(await isOn(), false);
  }
});

test('on but protecting nothing: codes go, staff get one issue, and it closes by itself', async () => {
  const copy = wrong.swapped;
  const emails = [newEmail(), newEmail(), newEmail()];
  for (const email of emails)
    assert.equal((await ask({ email }, { api: copy.api })).status, 202);
  const [issue] = await until(openIssues, (rows) => rows.length > 0);
  assert.equal((await seen(copy.api)).state, 'keys_refused');
  assert.equal((await openIssues()).length, 1);
  const told = JSON.stringify(issue);
  for (const hidden of [SECRET, SITE_KEY, ...emails])
    assert.ok(!told.includes(hidden));
  // The keys are put right: a copy whose checks work closes it at its next check.
  assert.equal((await set(stack.api, false)).status, 200);
  assert.equal((await set(stack.api, true)).status, 200);
  await until(openIssues, (rows) => rows.length === 0);
  assert.equal((await seen(stack.api)).state, 'working');
});

test('a secret in the site key’s place is never published, even with the switch already on', async () => {
  for (const [name, copy] of Object.entries(wrong)) {
    const answer = await (await fetch(`${copy.api}/health/release`)).text();
    assert.equal(JSON.parse(answer).data.signInCheckSiteKey, null, name);
    assert.ok(!answer.includes(SECRET), name);
    assert.ok(!answer.includes(OTHER_WIDGETS_SECRET), name);
  }
});

test('Cloudflare limits us or answers nonsense: the code goes, and the log says which', async () => {
  for (const status of [429, 403, 200]) {
    instead = { status };
    asked = 0;
    const from = stack.logs.length;
    assert.equal(
      (await ask({ email: newEmail(), checkToken: token() })).status,
      202,
    );
    // Asking again at once would only add to a limit.
    assert.equal(asked, status === 429 ? 1 : 2, String(status));
    const line = stack.logs
      .slice(from)
      .find((l) => l.event === 'auth.sign_in_check_unreachable');
    assert.equal(line.status, status);
  }
});

test('neither the secret nor a token is ever logged', () => {
  const logs = JSON.stringify(
    [stack, bare, ...Object.values(wrong)].flatMap((copy) => copy.logs),
  );
  assert.ok(logs.includes('auth.sign_in_check_refused'));
  assert.ok(!logs.includes(SECRET));
  assert.ok(!logs.includes(OTHER_WIDGETS_SECRET));
  assert.ok(!logs.includes('token-never-logged'));
  assert.ok(!logs.includes('forged-token'));
});
