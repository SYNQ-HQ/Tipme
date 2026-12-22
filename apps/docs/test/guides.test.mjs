import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
// Node strips the types: these two contract files import nothing, so the docs test the real lists.
import {
  PUBLIC_API_ERROR_CODES,
  PUBLIC_API_ERRORS,
  publicErrorDocUrl,
} from '../../../packages/contracts/src/public-api/errors.ts';
import {
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_NAMES,
  DEVELOPER_PLANS,
  PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE,
  TEST_MODE_REQUESTS_PER_MINUTE,
} from '../../../packages/contracts/src/public-api/limits.ts';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(docs, '..', '..');
const content = join(docs, 'content', 'docs');
const page = (slug) => readFileSync(join(content, `${slug}.mdx`), 'utf8');
const source = (path) => readFileSync(join(root, path), 'utf8');
const openapi = JSON.parse(source('docs/api/public-openapi.json'));
const n = (value) => value.toLocaleString('en-US');

/** Code blocks as { lang, meta, body }. */
const blocks = (text) =>
  [...text.matchAll(/^```(\w*)([^\n]*)\n([\s\S]*?)^```$/gm)].map(
    ([, lang, meta, body]) => ({ lang, meta: meta.trim(), body }),
  );

// ---------------------------------------------------------------- Errors

/** The errors page cut at each anchor: code -> the text up to the next anchor. */
const errorSections = () => {
  const text = page('errors');
  const parts = text.split(/^<a id="([A-Z_]+)" \/>$/m);
  const sections = new Map();
  for (let i = 1; i < parts.length; i += 2)
    sections.set(parts[i], parts[i + 1]);
  return sections;
};

test('the API links each error to /errors#CODE on the docs site', () => {
  assert.equal(
    publicErrorDocUrl('UNAUTHENTICATED'),
    'https://docs.usetipme.xyz/errors#UNAUTHENTICATED',
  );
});

test('every public error code has its own anchor and its status beside it', () => {
  const sections = errorSections();
  for (const code of PUBLIC_API_ERROR_CODES) {
    const section = sections.get(code);
    assert.ok(section, `no <a id="${code}" /> on the errors page`);
    assert.match(section, new RegExp(`^### \`${code}\`$`, 'm'), code);
    const status = /^Status (\d{3})\./m.exec(section)?.[1];
    assert.equal(Number(status), PUBLIC_API_ERRORS[code].status, code);
  }
});

test('the errors page names no code outside the public list', () => {
  const text = page('errors');
  const named = new Set(
    [...text.matchAll(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g)].map(([code]) => code),
  );
  for (const code of named)
    assert.ok(PUBLIC_API_ERROR_CODES.includes(code), code);
  assert.equal(errorSections().size, PUBLIC_API_ERROR_CODES.length);
});

test('the example error is a real code with its real doc_url', () => {
  const json = blocks(page('errors')).find((b) => b.lang === 'json');
  const { error } = JSON.parse(json.body.replace(/"req_…"/, '"req_x"'));
  assert.ok(PUBLIC_API_ERROR_CODES.includes(error.code), error.code);
  assert.equal(error.doc_url, publicErrorDocUrl(error.code));
  assert.equal(error.message, PUBLIC_API_ERRORS[error.code].message);
});

test('every /errors# link in the docs is a real code', () => {
  const all = [
    'errors',
    'quick-start',
    'guides/api-keys',
    'guides/checkouts',
    'guides/idempotency',
    'guides/rate-limits',
    'guides/going-live',
    'guides/webhooks',
  ];
  for (const slug of all)
    for (const [, code] of page(slug).matchAll(/\/errors#([A-Za-z_]+)/g))
      assert.ok(PUBLIC_API_ERROR_CODES.includes(code), `${slug}: ${code}`);
});

test('the status page is linked from the errors that may be an outage, and from the top bar', () => {
  const sections = errorSections();
  for (const code of ['DEPENDENCY_UNAVAILABLE', 'INTERNAL_ERROR'])
    assert.match(sections.get(code), /https:\/\/status\.usetipme\.xyz/, code);
  const layout = readFileSync(join(docs, 'lib', 'layout.shared.tsx'), 'utf8');
  assert.match(layout, /url: 'https:\/\/status\.usetipme\.xyz'/);
});

// ---------------------------------------------------------------- Checkouts

const schemaOf = (route, method, part) => {
  const operation = openapi.paths[route][method];
  if (part === 'request')
    return operation.requestBody.content['application/json'].schema;
  const status = method === 'post' ? '201' : '200';
  return operation.responses[status].content['application/json'].schema;
};

/** Each key of `value` must be a property of `schema`; metadata keys are the developer's own. */
const assertFieldsIn = (value, schema, where) => {
  for (const [key, inner] of Object.entries(value)) {
    assert.ok(
      schema.properties?.[key],
      `${where}: ${key} is not in the schema`,
    );
    const child = schema.properties[key];
    if (key !== 'metadata' && inner && typeof inner === 'object')
      assertFieldsIn(inner, child, `${where}.${key}`);
  }
};

// JSON examples are tagged with the route they show: title="POST /v1/checkouts request" and so on.
test('every field in the checkouts examples is in the OpenAPI schema for its route', () => {
  const tagged = blocks(page('guides/checkouts'))
    .filter((b) => b.lang === 'json')
    .map((b) => ({
      ...b,
      tag: /title="(GET|POST) (\S+) (request|response)"/.exec(b.meta),
    }));
  assert.ok(tagged.length >= 3, 'request and both responses are shown');
  for (const { tag, body, meta } of tagged) {
    assert.ok(tag, `untagged JSON block: ${meta}`);
    const [, method, route, part] = tag;
    const schema = schemaOf(route, method.toLowerCase(), part);
    const value = JSON.parse(body);
    assertFieldsIn(value, schema, `${method} ${route} ${part}`);
    for (const required of schema.required ?? [])
      assert.ok(required in value, `${method} ${route} ${part}: ${required}`);
    if (part === 'response')
      for (const required of schema.properties.data.required ?? [])
        assert.ok(required in value.data, `${route} response: ${required}`);
  }
});

test('the checkouts guide shows curl, JavaScript, Python and PHP for both calls', () => {
  const code = blocks(page('guides/checkouts'));
  const calls = {
    create: (body) => body.includes('Idempotency-Key'),
    read: (body) => /\/v1\/checkouts\/[^\s'"]/.test(body),
  };
  for (const [call, shows] of Object.entries(calls))
    for (const tab of ['curl', 'JavaScript', 'Python', 'PHP'])
      assert.ok(
        code.some((b) => b.meta.includes(`tab="${tab}"`) && shows(b.body)),
        `${call} in ${tab}`,
      );
  for (const b of code.filter((b) => /tab="/.test(b.meta)))
    assert.match(b.body, /TIPME_SECRET_KEY/, b.meta);
});

test('the checkouts guide covers the rules that keep money right', () => {
  const text = page('guides/checkouts');
  // CHECKOUT_TTL_MS in packages/contracts/src/public-api/checkouts.ts (it imports zod, so read as text).
  assert.match(
    source('packages/contracts/src/public-api/checkouts.ts'),
    /CHECKOUT_TTL_MS = 60 \* 60 \* 1000;/,
  );
  assert.match(text, /60 minutes/);
  assert.match(text, /Idempotency-Key/);
  assert.match(text, /GET \/v1\/checkouts\/\{id\}/);
  assert.match(text, /checkout_id/);
  assert.match(text, /never proof|not proof/i);
  assert.match(text, /`tip\.paid`/);
  assert.match(text, /`checkout\.expired`/);
  assert.match(text, /tm_test_sk_/);
  assert.match(text, /RETURN_URL_NOT_ALLOWED/);
});

// ---------------------------------------------------------------- Rate limits

/** The plan table: a row label -> its three cells. */
const LIMIT_ROWS = {
  requests_per_minute: 'Requests a minute',
  requests_per_day: 'Requests a day',
  open_checkouts: 'Open checkouts per key',
  checkouts_per_hour: 'Live checkouts an hour',
  live_secret_keys: 'Live secret keys',
  live_publishable_keys: 'Live publishable keys',
  webhook_endpoints: 'Live webhook endpoints',
  oauth_apps: 'Apps you own',
};
// Not published: the number of failed payments that pauses a key would tell a card tester how far
// to go. The page describes the pause without it.
const UNPUBLISHED = ['failed_payments_per_hour'];

test('the rate limits table equals the contracts defaults, plan by plan', () => {
  const text = page('guides/rate-limits');
  assert.deepEqual(
    [...DEVELOPER_LIMIT_NAMES].sort(),
    [...Object.keys(LIMIT_ROWS), ...UNPUBLISHED].sort(),
    'a new limit needs a row (or a reason to leave it out)',
  );
  assert.deepEqual(DEVELOPER_PLANS, ['free', 'pro', 'business_pro']);
  for (const [name, label] of Object.entries(LIMIT_ROWS)) {
    const row = new RegExp(`^\\| ${label} +\\|([^\\n]+)\\|$`, 'm').exec(text);
    assert.ok(row, label);
    const cells = row[1].split('|').map((c) => c.trim());
    assert.deepEqual(
      cells,
      DEVELOPER_PLANS.map((plan) => n(DEVELOPER_LIMIT_DEFAULTS[plan][name])),
      label,
    );
  }
  for (const plan of DEVELOPER_PLANS)
    assert.doesNotMatch(
      text,
      new RegExp(
        `\\b${DEVELOPER_LIMIT_DEFAULTS[plan].failed_payments_per_hour} failed`,
      ),
    );
});

test('the rate limits guide names the headers, the codes and the test-mode limit', () => {
  const text = page('guides/rate-limits');
  for (const word of [
    'RateLimit-Limit',
    'RateLimit-Remaining',
    'RateLimit-Reset',
    'Retry-After',
    'RATE_LIMITED',
    'TOO_MANY_OPEN_CHECKOUTS',
    'KEY_PAUSED',
  ])
    assert.ok(text.includes(word), word);
  assert.match(
    text,
    new RegExp(`${TEST_MODE_REQUESTS_PER_MINUTE} requests a minute`),
  );
  assert.match(
    text,
    new RegExp(`${n(PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE)} requests a minute`),
  );
});

// ---------------------------------------------------------------- Idempotency

test('the idempotency guide gives the 24-hour window the store keeps', () => {
  // IDEMPOTENCY_KEEP_MS in packages/database/src/operations/api-idempotency.ts (it imports the
  // database client, so it is read as text).
  assert.match(
    source('packages/database/src/operations/api-idempotency.ts'),
    /IDEMPOTENCY_KEEP_MS = 24 \* 60 \* 60 \* 1000;/,
  );
  const text = page('guides/idempotency');
  assert.match(text, /24 hours/);
  assert.match(text, /IDEMPOTENCY_CONFLICT/);
  assert.match(text, /409/);
  assert.match(text, /IDEMPOTENCY_KEY_REQUIRED/);
  assert.match(text, /255/);
  assert.match(text, /Idempotent-Replayed/);
  assert.match(text, /POST \/v1\/checkouts/);
});

// ---------------------------------------------------------------- Going live

test('the going-live checklist covers each step and makes no legal claim', () => {
  const text = page('guides/going-live');
  for (const word of [
    /emailed code|code we email|six-digit code/i,
    /return URL/i,
    /GET \/v1\/checkouts\/\{id\}/,
    /TipMe-Signature/,
    /\/errors/,
    /\/guides\/rate-limits/,
    /roll/i,
    /https:\/\/status\.usetipme\.xyz/,
    /developer terms will be linked here/i,
  ])
    assert.match(text, word);
  assert.doesNotMatch(text, /<Callout/);
});

// ---------------------------------------------------------------- Quick start and keys

test('the quick start shows GET /v1/me in curl, JavaScript, Python and PHP', () => {
  const me = blocks(page('quick-start')).filter((b) =>
    b.body.includes('/v1/me'),
  );
  for (const tab of ['curl', 'JavaScript', 'Python', 'PHP'])
    assert.ok(
      me.some((b) => b.meta.includes(`tab="${tab}"`)),
      tab,
    );
  for (const b of me) assert.match(b.body, /TIPME_SECRET_KEY/, b.meta);
});

test('no guide shows a whole key', () => {
  for (const slug of [
    'quick-start',
    'guides/checkouts',
    'guides/idempotency',
    'guides/rate-limits',
    'guides/going-live',
  ])
    assert.doesNotMatch(page(slug), /tm_(test|live)_(sk|pk)_[A-Za-z0-9]/, slug);
});

// ownPageOf() in packages/database/src/operations/api-keys.ts reads profiles.userId only.
test('keys work for your own creator page; business pages are not supported yet', () => {
  const text = page('guides/api-keys');
  assert.doesNotMatch(text, /business you manage/i);
  assert.match(text, /business pages are not supported yet/i);
});

// ---------------------------------------------------------------- Order

test('the guides are in the agreed order', () => {
  const meta = JSON.parse(
    readFileSync(join(content, 'guides', 'meta.json'), 'utf8'),
  );
  assert.deepEqual(meta.pages, [
    'button-and-widget',
    'tip-links-and-qr',
    'api-keys',
    'test-mode',
    'checkouts',
    'idempotency',
    'webhooks',
    'rate-limits',
    'connect-with-tipme',
    'going-live',
  ]);
});
