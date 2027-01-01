import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  DEMO_PROFILES,
  invalidateFeatureSwitches,
  lastFinishedMonth,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  seedBusiness,
  seedManager,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  AUTH_CODE_SECRET,
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// A business's accountant through the API (ADR-0028). The database tests prove what a link may show;
// this proves the routes: who may add one, the browser's checks, the code, the cookie and the file.

const [ADA, TOBI] = DEMO_PROFILES;
const SWITCHES = ['business', 'business_pro', 'business_pro_extras'];
const BOOKS = 'accounts@okonbooks.example';
const NOBODY = '00000000-0000-4000-8000-000000000000';
let database;
let stack;
let ada;
let tobi;
let business;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_CODES_PER_NUMBER_PER_HOUR: '50',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  business = await seedBusiness(database, {
    name: 'Mama Put',
    locations: [{ slug: 'vi', name: 'Victoria Island' }],
  });
});
beforeEach(async () => {
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  invalidateFeatureSwitches();
  await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [
    business.businessId,
  ]);
  await q('DELETE FROM business_accountants');
  await q('DELETE FROM business_accountant_visits');
  await q('DELETE FROM email_codes');
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const own = (method, body, person = ada, headers) =>
  fetch(
    `${stack.api}/v1/me/businesses/${business.businessId}/report/accountant`,
    {
      method,
      headers: headers ?? browserHeaders(person.cookie),
      ...(body && { body: JSON.stringify(body) }),
    },
  );
/** What the accountant's own browser sends: no account, only the cookie a right code gave it. */
const theirs = (method, path, { cookie, body, headers } = {}) =>
  fetch(`${stack.api}/v1/report-links/${path}`, {
    method,
    headers: {
      ...(method !== 'GET' &&
        (headers ?? {
          origin: WEB,
          'x-tipme-csrf': '1',
          'content-type': 'application/json',
        })),
      ...(cookie && { cookie }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
async function refused(response, status, code) {
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.equal(response.status, status, code);
}
const add = async (email = BOOKS) => {
  assert.equal((await own('PUT', { email })).status, 200);
  return (await q('SELECT link_id FROM business_accountants'))[0].link_id;
};
/** Asks for a code through the route, then replaces the stored hash so the test knows it. */
async function codeFor(link, code = '123456') {
  const sent = await theirs('POST', `${link}/code`);
  assert.equal(sent.status, 202);
  assert.deepEqual(await sent.json(), { data: { sent: true } });
  await q(
    `UPDATE email_codes SET code_hmac = $1 WHERE purpose = 'business_accountant'`,
    [
      createHmac('sha256', AUTH_CODE_SECRET)
        .update(`email:${BOOKS}:business_accountant:${code}`)
        .digest('hex'),
    ],
  );
  return code;
}
async function opened(link) {
  const response = await theirs('POST', `${link}/open`, {
    body: { code: await codeFor(link) },
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  return { response, set: cookie, cookie: cookie.split(';')[0] };
}

/** Three paid pretend tips, moved into the middle of the last finished month. */
async function threeTipsLastMonth() {
  const post = async (path, body, headers = {}) =>
    (
      await fetch(`${stack.api}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    ).json();
  const { memberId } = await seedMember(database, {
    locationId: business.locations[0].id,
    profileId: TOBI.id,
  });
  for (let i = 0; i < 3; i += 1) {
    const quote = await post('/v1/tip-quotes', {
      handle: 'tobi',
      amountMinor: '234500',
      currency: 'NGN',
    });
    const intent = await post(
      '/v1/tip-intents',
      { quoteId: quote.data.quoteId, businessMemberId: memberId },
      { 'idempotency-key': randomUUID() },
    );
    const reference = intent.data.checkoutUrl.split('/mock-checkout/')[1];
    await post(`/v1/mock-provider/checkout/${reference}`, {
      outcome: 'succeed',
    });
  }
  const [row] = await q(
    `UPDATE tips SET completed_at = ($2 || '-15 12:00')::timestamp AT TIME ZONE 'Africa/Lagos'
      WHERE business_member_id = $1
      RETURNING to_char(completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS month`,
    [memberId, lastFinishedMonth(new Date())],
  );
  return row.month;
}

test('an owner adds, sees and removes their accountant; nobody else can', async () => {
  const added = await own('PUT', { email: ` ${BOOKS.toUpperCase()} ` });
  assert.equal(added.status, 200);
  assert.deepEqual(await added.json(), {
    data: { accountant: { email: BOOKS, stopped: false } },
  });
  const report = `${stack.api}/v1/me/businesses/${business.businessId}/report`;
  const seen = await fetch(report, { headers: { cookie: ada.cookie } });
  assert.deepEqual((await seen.json()).data.accountant, {
    email: BOOKS,
    stopped: false,
  });
  await refused(await own('PUT', { email: 'nope' }), 400, 'VALIDATION_FAILED');
  for (const method of ['PUT', 'DELETE']) {
    const body = method === 'PUT' ? { email: BOOKS } : undefined;
    await refused(await own(method, body, tobi), 404, 'BUSINESS_NOT_FOUND');
    await refused(
      await own(method, body, ada, {
        origin: WEB,
        'content-type': 'application/json',
        cookie: ada.cookie,
      }),
      403,
      'FORBIDDEN_ORIGIN',
    );
  }
  const removed = await own('DELETE');
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { data: { accountant: null } });
  assert.deepEqual(await q('SELECT 1 FROM business_accountants'), []);
});

test('a manager of one place can’t add one, and isn’t told who it is', async () => {
  await add();
  await seedManager(database, {
    businessId: business.businessId,
    userId: TOBI.userId,
    locationId: business.locations[0].id,
  });
  assert.notEqual((await own('PUT', { email: BOOKS }, tobi)).status, 200);
  const seen = await fetch(
    `${stack.api}/v1/me/businesses/${business.businessId}/report`,
    { headers: { cookie: tobi.cookie } },
  );
  assert.equal((await seen.json()).data.accountant, null);
});

test('the link alone shows a name and half an email; a code opens the list, in that browser only', async () => {
  const link = await add();
  const closed = await theirs('GET', link);
  assert.equal(closed.status, 200);
  assert.equal(closed.headers.get('cache-control'), 'private, no-store');
  const { data } = await closed.json();
  assert.equal(data.business, 'Mama Put');
  assert.equal(data.months, null);
  assert.equal(JSON.stringify(data).includes(BOOKS), false);

  await codeFor(link);
  await refused(
    await theirs('POST', `${link}/open`, { body: { code: '654321' } }),
    400,
    'CODE_INVALID',
  );
  const { response, set, cookie } = await opened(link);
  assert.match(set, /^tipme_reports=[\w-]{43};/);
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.deepEqual(await response.json(), { data: { open: true } });
  const list = await (await theirs('GET', link, { cookie })).json();
  assert.deepEqual(list.data.months, []);
  assert.equal((await (await theirs('GET', link)).json()).data.months, null);
});

test('a file needs the code, and a month on the list', async () => {
  const link = await add();
  await refused(
    await theirs('GET', `${link}/report.pdf?month=2026-11`),
    404,
    'NOT_FOUND',
  );
  const { cookie } = await opened(link);
  await refused(
    await theirs('GET', `${link}/report.pdf?month=2026-11`, { cookie }),
    404,
    'NOT_FOUND',
  );
  await refused(
    await theirs('GET', `${link}/report.pdf?month=11`, { cookie }),
    400,
    'VALIDATION_FAILED',
  );
  const month = await threeTipsLastMonth();
  const list = await (await theirs('GET', link, { cookie })).json();
  assert.deepEqual(list.data.months, [{ month, tips: { n: 3 } }]);
  const pdf = await theirs('GET', `${link}/report.pdf?month=${month}`, {
    cookie,
  });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
  assert.match(
    pdf.headers.get('content-disposition'),
    new RegExp(`^attachment; filename="tipme-mama-put-${month}\\.pdf"$`),
  );
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  );
});

test('a link that isn’t one, was removed, or whose business left Business Pro is the same 404', async () => {
  const link = await add();
  const { cookie } = await opened(link);
  const all = async (id) => {
    for (const response of [
      await theirs('GET', id, { cookie }),
      await theirs('POST', `${id}/code`),
      await theirs('POST', `${id}/open`, { body: { code: '123456' } }),
      await theirs('GET', `${id}/report.pdf?month=2026-11`, { cookie }),
    ])
      await refused(response, 404, 'NOT_FOUND');
  };
  await all(NOBODY);
  await all('nope');
  await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [
    business.businessId,
  ]);
  await all(link);
  await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [
    business.businessId,
  ]);
  assert.equal((await own('DELETE')).status, 200);
  await all(link);
});

test('a code is asked for and sent only from TipMe’s own page', async () => {
  const link = await add();
  const headers = { origin: 'https://evil.example', 'x-tipme-csrf': '1' };
  for (const path of ['code', 'open'])
    await refused(
      await theirs('POST', `${link}/${path}`, { headers }),
      403,
      'FORBIDDEN_ORIGIN',
    );
});

test('TipMe’s own page may read every answer, a refusal too, and another site may not', async () => {
  const allowed = async (origin, method = 'GET', path = NOBODY) => {
    const { headers } = await fetch(`${stack.api}/v1/report-links/${path}`, {
      method,
      headers: {
        origin,
        ...(method === 'OPTIONS' && {
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type,x-tipme-csrf',
        }),
      },
    });
    return {
      origin: headers.get('access-control-allow-origin'),
      cookies: headers.get('access-control-allow-credentials'),
      headers: headers.get('access-control-allow-headers') ?? '',
    };
  };
  const read = await allowed(WEB);
  assert.equal(read.origin, WEB);
  assert.equal(read.cookies, 'true');
  const asked = await allowed(WEB, 'OPTIONS', `${NOBODY}/open`);
  assert.equal(asked.origin, WEB);
  assert.match(asked.headers, /x-tipme-csrf/);
  assert.notEqual(
    (await allowed('https://other.example')).origin,
    'https://other.example',
  );
});

test('with any switch off every route is an unknown path', async () => {
  const link = await add();
  for (const key of SWITCHES) {
    await setSwitch(database.pool, key, false);
    for (const response of [
      await own('PUT', { email: BOOKS }),
      await own('DELETE'),
      await theirs('GET', link),
      await theirs('POST', `${link}/code`),
      await theirs('GET', `${link}/report.pdf?month=2026-11`),
    ])
      await refused(response, 404, 'NOT_FOUND');
    await setSwitch(database.pool, key, true);
  }
});
