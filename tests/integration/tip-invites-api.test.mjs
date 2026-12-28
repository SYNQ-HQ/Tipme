import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  createSession,
  mailSealing,
} from '../../packages/database/dist/index.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import { REDIS } from '../../apps/api/dist/infra/infra.module.js';
import {
  browserHeaders,
  MAIL_SEAL_KEY,
  setSwitch,
  startStack,
} from './helpers.mjs';

// Invites to get a tip (owner, 28 Dec 2026) over HTTP: the switch, the two cookies, ownership, what is
// never said or logged, and the whole way from a link to the email that the page is ready.

const sealing = mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const GOOD = {
  recipientName: 'Tola Recipient',
  supporterName: 'Ngozi Supporter',
  amountMinor: '500000',
};
let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'tip_invites', true);
  // Every test calls from one address: start each with a fresh allowance.
  const redis = stack.app.get(REDIS);
  const keys = await redis.keys('rl:*:tip_invite*');
  if (keys.length > 0) await redis.del(...keys);
});

/** What `read` gives once it is something, within ten seconds. */
async function until(read) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('nothing came');
}
const rows = async (text, params) =>
  (await database.pool.query(text, params)).rows;
const call = async (method, path, { cookie, body, headers } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: headers ?? browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
    cookie: (name) =>
      response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ??
      null,
  };
};
const pair = (setCookie) => setCookie.split(';')[0];
/** Makes one signed out; returns the invite and the browser's cookie. */
async function make(cookie, extra = {}) {
  const made = await call('POST', '/v1/tip-invites', {
    cookie,
    body: { ...GOOD, ...extra },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return {
    invite: made.body.data,
    cookie: cookie ?? pair(made.cookie('tipme_invites')),
    made,
  };
}
async function person({ page = null, live = true } = {}) {
  const id = randomUUID();
  await rows(
    `INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())`,
    [id, `u-${id}@invite.example`],
  );
  if (page)
    await rows(
      `INSERT INTO profiles (id, user_id, handle, handle_lower, display_name, page_state)
       VALUES ($1, $2, $3, $3, $4, $5)`,
      [randomUUID(), id, page, `Page ${page}`, live ? 'live' : 'not_live'],
    );
  const { token } = await createSession(database.db, {
    userId: id,
    deviceLabel: 'Integration test',
  });
  return { id, cookie: `tipme_session=${token}` };
}

test('off: every route is a 404 and the web is told so', async () => {
  const { invite, cookie } = await make();
  await setSwitch(database.pool, 'tip_invites', false);
  for (const [method, path, body] of [
    ['GET', '/v1/tip-invites'],
    ['POST', '/v1/tip-invites', GOOD],
    ['POST', '/v1/tip-invites/open', { code: invite.code }],
    ['POST', '/v1/tip-invites/join', { code: invite.code }],
    ['POST', '/v1/tip-invites/report', { code: invite.code }],
    ['POST', `/v1/tip-invites/${invite.id}/cancel`],
    [
      'POST',
      `/v1/tip-invites/${invite.id}/email`,
      { email: 'ngozi@example.com' },
    ],
  ]) {
    const answer = await call(method, path, { cookie, body });
    assert.equal(answer.status, 404, path);
    assert.equal(answer.body.error.code, 'NOT_FOUND', path);
  }
  const flag = async () =>
    (await call('GET', '/health/release')).body.data.tipInvites;
  assert.equal(await flag(), false);
  await setSwitch(database.pool, 'tip_invites', true);
  assert.equal(await flag(), true);
});

test('the browser’s secret: httpOnly, thirty days, stored only as its hash, kept for the next invite', async () => {
  const { invite, cookie, made } = await make();
  const set = made.cookie('tipme_invites');
  assert.match(set, /^tipme_invites=[A-Za-z0-9_-]{43};/);
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Max-Age=2592000/);
  assert.match(made.headers.get('cache-control'), /no-store/);
  const secret = cookie.split('=')[1];
  const [stored] = await rows(`SELECT * FROM tip_invites WHERE id = $1`, [
    invite.id,
  ]);
  assert.equal(
    stored.browser_hash,
    createHash('sha256').update(secret).digest('hex'),
  );
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(secret));
  const second = await make(cookie, { recipientName: 'Kunle' });
  assert.equal(pair(second.made.cookie('tipme_invites')), cookie);
  const mine = await call('GET', '/v1/tip-invites', { cookie });
  assert.deepEqual(mine.body.data.invites.map((i) => i.recipientName).sort(), [
    'Kunle',
    'Tola Recipient',
  ]);
  // Reading never hands out a secret.
  const stranger = await call('GET', '/v1/tip-invites');
  assert.deepEqual(stranger.body.data.invites, []);
  assert.equal(stranger.cookie('tipme_invites'), null);
  // Another browser can't touch it, and learns nothing from trying.
  const other = await make();
  for (const path of ['cancel', 'email']) {
    const refused = await call('POST', `/v1/tip-invites/${invite.id}/${path}`, {
      cookie: other.cookie,
      ...(path === 'email' ? { body: { email: 'x@example.com' } } : {}),
    });
    assert.equal(refused.status, 404);
    assert.equal(refused.body.error.code, 'TIP_INVITE_NOT_FOUND');
  }
});

test('only the three things are taken, and only from the web app', async () => {
  for (const [body, field] of [
    [{ ...GOOD, recipientName: 'www.free-money.example' }, 'recipientName'],
    [{ ...GOOD, supporterName: '+234 803 123 4567' }, 'supporterName'],
    [{ ...GOOD, amountMinor: '500050' }, 'amountMinor'],
    [{ ...GOOD, message: 'hello' }, '(body)'],
  ]) {
    const refused = await call('POST', '/v1/tip-invites', { body });
    assert.equal(refused.status, 400);
    assert.deepEqual(refused.body.error.fields, [field]);
  }
  const small = await call('POST', '/v1/tip-invites', {
    body: { ...GOOD, amountMinor: '199900' },
  });
  assert.equal(small.status, 400);
  assert.deepEqual(small.body.error.fields, ['amountMinor']);
  const unnamed = await call('POST', '/v1/tip-invites', {
    body: { recipientName: 'Tola', amountMinor: '500000' },
  });
  assert.equal(unnamed.body.error.code, 'TIP_INVITE_NAME_NEEDED');
  const elsewhere = await call('POST', '/v1/tip-invites', {
    body: GOOD,
    headers: {
      ...browserHeaders(),
      origin: 'https://elsewhere.example',
    },
  });
  assert.equal(elsewhere.status, 403);
});

test('from the link, through signing up, to the supporter’s one email', async () => {
  const { invite, cookie: maker } = await make();
  const left = await call('POST', `/v1/tip-invites/${invite.id}/email`, {
    cookie: maker,
    body: { email: 'ngozi.supporter@example.com' },
  });
  assert.deepEqual(left.body, { data: { ok: true } });
  const mine = await call('GET', '/v1/tip-invites', { cookie: maker });
  assert.equal(mine.body.data.invites[0].willEmail, true);
  assert.doesNotMatch(JSON.stringify(mine.body), /@example\.com/);

  // The maker can't use it: their browser is told it is theirs.
  assert.equal(
    (
      await call('POST', '/v1/tip-invites/open', {
        cookie: maker,
        body: { code: invite.code },
      })
    ).body.data.state,
    'self',
  );

  // "Make my page", signed out: remembered for a day in this browser, used only after signing up.
  const start = await call('POST', '/v1/tip-invites/join', {
    body: { code: invite.code },
  });
  assert.deepEqual(start.body.data, { state: 'sign_up' });
  const remembered = start.cookie('tipme_invite_join');
  assert.match(remembered, /HttpOnly/);
  assert.match(remembered, /Max-Age=86400/);

  const email = `tola-${randomUUID().slice(0, 8)}@example.com`;
  assert.equal(
    (await call('POST', '/v1/auth/code', { body: { email } })).status,
    202,
  );
  const code = (await queuedMail(database.db, sealing, { limit: 5 })).find(
    (m) => m.to === email,
  ).data.code;
  const verified = await call('POST', '/v1/auth/verify', {
    cookie: pair(remembered),
    body: { email, code },
  });
  assert.equal(verified.status, 200);
  assert.deepEqual(verified.body.data.tipInvite, {
    code: invite.code,
    joined: true,
  });
  assert.match(
    verified.cookie('tipme_invite_join'),
    /tipme_invite_join=;.*Expires=Thu, 01 Jan 1970/,
  );
  const session = pair(verified.cookie('tipme_session'));

  // Nobody else can use it now, and the supporter waits.
  assert.equal(
    (
      await call('POST', '/v1/tip-invites/open', {
        body: { code: invite.code },
      })
    ).body.data.state,
    'used',
  );
  const handle = `tola_${randomUUID().slice(0, 6)}`;
  const claimed = await call('POST', '/v1/me/page', {
    cookie: session,
    body: { handle },
  });
  assert.ok(claimed.status < 300, JSON.stringify(claimed.body));
  const live = await call('PUT', '/v1/me/page/state', {
    cookie: session,
    body: { state: 'live' },
  });
  assert.equal(live.status, 200, JSON.stringify(live.body));
  const mail = await until(async () =>
    (await queuedMail(database.db, sealing, { limit: 20 })).find(
      (m) => m.type === 'tip_invite_ready',
    ),
  );
  assert.equal(mail.to, 'ngozi.supporter@example.com');
  assert.equal(mail.userId, null);
  assert.deepEqual(mail.data, {
    name: 'Tola Recipient',
    amount: '500000',
    handle,
  });
  const [stored] = await rows(`SELECT * FROM tip_invites WHERE id = $1`, [
    invite.id,
  ]);
  assert.equal(stored.status, 'ready');
  assert.equal(stored.email_sealed, null);
  const ready = (await call('GET', '/v1/tip-invites', { cookie: maker })).body
    .data.invites[0];
  assert.deepEqual([ready.status, ready.handle], ['ready', handle]);

  // Not a word of it in the logs.
  const logs = JSON.stringify(stack.logs);
  for (const secret of [
    invite.code,
    maker.split('=')[1],
    'ngozi.supporter',
    'Tola Recipient',
    'Ngozi Supporter',
  ])
    assert.ok(!logs.includes(secret), secret);
});

test('signing in to an account that has a page asks first, and a dead invite never stops a sign-in', async () => {
  const { invite } = await make();
  const known = await person({ page: `kemi_${randomUUID().slice(0, 6)}` });
  const { email } = (
    await rows(`SELECT email FROM users WHERE id = $1`, [known.id])
  )[0];
  const signIn = async (cookie) => {
    await rows(`DELETE FROM email_codes WHERE email = $1`, [email]);
    await call('POST', '/v1/auth/code', { body: { email } });
    const code = (await queuedMail(database.db, sealing, { limit: 5 })).find(
      (m) => m.to === email,
    ).data.code;
    return call('POST', '/v1/auth/verify', { cookie, body: { email, code } });
  };
  const asked = await signIn(`tipme_invite_join=${invite.code}`);
  assert.equal(asked.status, 200);
  assert.deepEqual(asked.body.data.tipInvite, {
    code: invite.code,
    joined: false,
  });
  const session = pair(asked.cookie('tipme_session'));
  const opened = await call('POST', '/v1/tip-invites/open', {
    cookie: session,
    body: { code: invite.code },
  });
  assert.equal(opened.body.data.state, 'mine');
  const yes = await call('POST', '/v1/tip-invites/join', {
    cookie: session,
    body: { code: invite.code },
  });
  assert.deepEqual(yes.body.data, { state: 'ready' });

  const nothing = await signIn(`tipme_invite_join=not-a-code`);
  assert.equal(nothing.status, 200);
  assert.equal(nothing.body.data.tipInvite, undefined);
  await setSwitch(database.pool, 'tip_invites', false);
  const off = await signIn(`tipme_invite_join=${invite.code}`);
  assert.equal(off.status, 200);
  assert.equal(off.body.data.tipInvite, undefined);
});

test('a supporter with an account hears in the bell, and only they do', async () => {
  const ngozi = await person({ page: `ngozi_${randomUUID().slice(0, 6)}` });
  const tola = await person({ page: `tola_${randomUUID().slice(0, 6)}` });
  const made = await call('POST', '/v1/tip-invites', {
    cookie: ngozi.cookie,
    body: { recipientName: 'Tola', amountMinor: '200000' },
  });
  assert.equal(made.status, 201);
  assert.equal(made.cookie('tipme_invites'), null);
  const { code } = made.body.data;
  const own = await call('POST', '/v1/tip-invites/join', {
    cookie: ngozi.cookie,
    body: { code },
  });
  assert.equal(own.body.error.code, 'TIP_INVITE_OWN');
  await call('POST', '/v1/tip-invites/join', {
    cookie: tola.cookie,
    body: { code },
  });
  const bell = async (cookie) =>
    (await call('GET', '/v1/me/notifications', { cookie })).body.data;
  assert.match(
    JSON.stringify(await bell(ngozi.cookie)),
    /Tola’s page is ready/,
  );
  assert.doesNotMatch(JSON.stringify(await bell(tola.cookie)), /is ready/);
});

test('the counters: by a keyed hash of the address, and per email address left', async () => {
  const { invite, cookie } = await make();
  const redis = stack.app.get(REDIS);
  const keys = await redis.keys('rl:*:tip_invites_make:*');
  assert.equal(keys.length, 1);
  assert.match(keys[0], /:tip_invites_make:h:[A-Za-z0-9_-]{43}:\d+$/);
  assert.doesNotMatch(keys[0], /127\.0\.0\.1|::1/);
  const leave = () =>
    call('POST', `/v1/tip-invites/${invite.id}/email`, {
      cookie,
      body: { email: 'Victim@example.com' },
    });
  for (let i = 0; i < 10; i++) assert.equal((await leave()).status, 200);
  assert.equal((await leave()).status, 429);
  for (const key of await redis.keys('rl:*:tip_invite_email:*'))
    assert.doesNotMatch(key, /victim/i);
});

test('reporting: the same answer for any code, and staff see the names only by Reveal', async () => {
  const { invite } = await make();
  for (const code of ['A'.repeat(22), invite.code])
    assert.deepEqual(
      (await call('POST', '/v1/tip-invites/report', { body: { code } })).body,
      { data: { ok: true } },
    );
  const [issue] = await rows(
    `SELECT id, summary FROM issues WHERE kind = 'invite_reported'`,
  );
  assert.doesNotMatch(issue.summary, /Tola|Ngozi/);
  const { issueEvidence, revealPrivate } =
    await import('../../packages/database/dist/index.js');
  const evidence = await issueEvidence(database.db, issue.id);
  assert.equal(evidence.invite.amountMinor, '500000');
  assert.equal(evidence.private.inviteNames, true);
  assert.doesNotMatch(JSON.stringify(evidence), /Tola|Ngozi/);
  assert.deepEqual((await revealPrivate(database.db, issue.id)).inviteNames, {
    supporterName: 'Ngozi Supporter',
    recipientName: 'Tola Recipient',
  });
});
