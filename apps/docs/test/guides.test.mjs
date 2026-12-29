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
    'guides/reading-tips',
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
const assertExamplesMatch = (slug, atLeast) => {
  const tagged = blocks(page(slug))
    .filter((b) => b.lang === 'json')
    .map((b) => ({
      ...b,
      tag: /title="(GET|POST) (\S+) (request|response)"/.exec(b.meta),
    }));
  assert.ok(tagged.length >= atLeast, `${slug}: its examples are shown`);
  for (const { tag, body, meta } of tagged) {
    assert.ok(tag, `untagged JSON block: ${meta}`);
    const [, method, route, part] = tag;
    const schema = schemaOf(route, method.toLowerCase(), part);
    const value = JSON.parse(body);
    for (const required of schema.required ?? [])
      assert.ok(required in value, `${method} ${route} ${part}: ${required}`);
    if (part === 'request') {
      assertFieldsIn(value, schema, `${method} ${route} ${part}`);
      continue;
    }
    // A list answers with an array: each item is held to the item's schema.
    const { data } = schema.properties;
    const one = data.type === 'array' ? data.items : data;
    for (const item of [value.data].flat()) {
      assertFieldsIn(item, one, `${method} ${route} ${part}`);
      for (const required of one.required ?? [])
        assert.ok(required in item, `${route} response: ${required}`);
    }
  }
};

test('every field in the checkouts examples is in the OpenAPI schema for its route', () => {
  assertExamplesMatch('guides/checkouts', 3);
});

// ---------------------------------------------------------------- Reading tips and balance

test('every field in the reading guide examples is in the OpenAPI schema for its route', () => {
  assertExamplesMatch('guides/reading-tips', 3);
});

test('the example tip adds up: what they keep is the tip less the fee and the share', () => {
  const list = blocks(page('guides/reading-tips')).find((b) =>
    b.meta.includes('GET /v1/tips response'),
  );
  for (const tip of JSON.parse(list.body).data)
    assert.equal(
      BigInt(tip.net),
      BigInt(tip.amount) - BigInt(tip.fee) - BigInt(tip.business_share),
    );
});

test('the reading guide names every status, source, scope and page rule there is', () => {
  const text = page('guides/reading-tips');
  const tip = openapi.paths['/v1/tips'].get;
  const fields =
    tip.responses['200'].content['application/json'].schema.properties.data
      .items.properties;
  const payout =
    openapi.paths['/v1/payouts'].get.responses['200'].content[
      'application/json'
    ].schema.properties.data.items.properties;
  for (const word of [
    ...fields.status.enum,
    ...fields.source.enum,
    ...payout.status.enum,
    'tips:read',
    'tips.messages:read',
    'balance:read',
    'payouts:read',
    'events:read',
    'next_cursor',
  ])
    assert.ok(text.includes(`\`${word}\``), word);
  const reads = source('packages/contracts/src/public-api/reads.ts');
  const constant = (name) =>
    new RegExp(`${name} = (\\d+);`).exec(reads)?.[1] ?? assert.fail(name);
  assert.match(
    text,
    new RegExp(
      `${constant('PUBLIC_LIST_LIMIT_DEFAULT')} at a time[^\\n]*up to ${constant('PUBLIC_LIST_LIMIT_MAX')}`,
    ),
  );
});

/** Every language the examples come in, in the order of their tabs. */
const LANGUAGES = [
  'curl',
  'JavaScript',
  'TypeScript',
  'Python',
  'PHP',
  'Go',
  'Java',
  'C#',
  'Ruby',
  'Rust',
  'Swift',
  'Kotlin',
  'Dart',
];

// One choice of language for the whole site (tab-group), so every example has them all. The webhook
// check has no curl: there is nothing to call. scripts/check-samples.mjs runs the samples themselves.
test('every example comes in every language, in one order, and shares the reader’s choice', () => {
  for (const [slug, groups, tabs] of [
    ['quick-start', 1, LANGUAGES],
    ['guides/checkouts', 2, LANGUAGES],
    ['guides/idempotency', 1, LANGUAGES],
    ['guides/webhooks', 1, LANGUAGES.slice(1)],
    ['guides/reading-tips', 1, LANGUAGES],
    ['guides/rate-limits', 1, LANGUAGES],
  ]) {
    const tabbed = blocks(page(slug)).filter((b) => /tab="/.test(b.meta));
    assert.deepEqual(
      tabbed.map((b) => /tab="([^"]+)"/.exec(b.meta)[1]),
      Array.from({ length: groups }, () => tabs).flat(),
      slug,
    );
    for (const b of tabbed)
      assert.match(b.meta, /tab-group="language"/, `${slug}: ${b.meta}`);
  }
});

test('the checkouts guide shows every language for both calls', () => {
  const code = blocks(page('guides/checkouts'));
  const calls = {
    create: (body) => body.includes('Idempotency-Key'),
    read: readsCheckout,
  };
  for (const [call, shows] of Object.entries(calls))
    for (const tab of LANGUAGES)
      assert.ok(
        code.some((b) => b.meta.includes(`tab="${tab}"`) && shows(b.body)),
        `${call} in ${tab}`,
      );
  for (const b of code.filter((b) => /tab="/.test(b.meta)))
    assert.match(b.body, /TIPME_SECRET_KEY|tipMeRequest\(/, b.meta);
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

test('the quick start shows GET /v1/me in every language', () => {
  const me = blocks(page('quick-start')).filter((b) =>
    b.body.includes('/v1/me'),
  );
  for (const tab of LANGUAGES)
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
    'reading-tips',
    'rate-limits',
    'connect-with-tipme',
    'app-fees',
    'going-live',
  ]);
});

// ---------------------------------------------------------------- Review of #562

/** A guide's code blocks for one tab, by what their body shows. */
const tabBlocks = (slug, tab, shows) =>
  blocks(page(slug)).filter(
    (b) => b.meta.includes(`tab="${tab}"`) && shows(b.body),
  );
// The id is in the address itself, or joined on after it (Go, Java).
const readsCheckout = (body) => /\bcheckouts\/([^\s'"]|" ?\+)/.test(body);

// M1: a replay is the first answer as it was, and the key is forgotten after 24 hours
// (packages/database/src/operations/api-idempotency.ts), so a key per order can replay a dead checkout
// or, a day later, make a second payable one.
test('idempotency: replays are a snapshot; read the saved checkout before making another', () => {
  const text = page('guides/idempotency');
  assert.match(text, /as it was/i);
  assert.match(text, /GET \/v1\/checkouts\/\{id\}/);
  assert.match(text, /\*\*`paid`\*\*[^\n]*stop/i);
  assert.match(text, /\*\*`paying`\*\*[^\n]*wait/i);
  assert.match(text, /\*\*`pending`\*\*[^\n]*`url`/i);
  assert.match(text, /\*\*`failed` or `expired`\*\*[^\n]*order-1042-2/i);
  assert.match(text, /never reuse an old key after 24 hours/i);
  assert.match(text, /changed amount|change the amount/i);
  for (const slug of ['guides/idempotency', 'guides/checkouts'])
    assert.doesNotMatch(
      page(slug),
      /`order-\$\{order\.id\}`|f"order-\{order_id\}"|'Idempotency-Key: order-' \. \$orderId/,
      slug,
    );
});

// M2: a publishable key lets anyone set amount and metadata, so "paid" checks the saved id too.
test('checkouts: the paid check compares the saved id, the amount and the currency', () => {
  for (const tab of LANGUAGES.slice(1)) {
    const [read] = tabBlocks('guides/checkouts', tab, readsCheckout);
    assert.ok(read, tab);
    assert.match(
      read.body,
      /saved|checkout_id\]|checkoutId ===|== order/i,
      tab,
    );
    assert.match(read.body, /\.id\b|\.ID\b|\["id"\]|\['id'\]|\("id"\)/, tab);
    assert.match(read.body, /amount/i, tab);
    assert.match(read.body, /currency/i, tab);
  }
  const browser =
    page('guides/checkouts').split('## From the browser')[1] ?? '';
  assert.match(browser, /untrusted|can't trust|not trust/i);
  assert.match(browser, /amount/);
  assert.match(browser, /metadata/);
  assert.match(page('guides/going-live'), /saved on the order/i);
});

// M3: one payment sends checkout.paid and tip.paid, with different event ids.
test('fulfil on checkout.paid only, once per checkout', () => {
  for (const slug of ['guides/checkouts', 'guides/going-live']) {
    const text = page(slug);
    assert.match(text, /fulfil[^\n]*`checkout\.paid`[^\n]*only/i, slug);
    assert.match(text, /once per checkout/i, slug);
  }
});

// M4: GET /v1/pages/{handle} reads your own page only (pages.controller.ts), and new pages start
// not live (profiles.page_state defaults to not_live), which answers NOT_FOUND.
test('pages: your own page, put live first, NOT_FOUND when it is not live', () => {
  assert.doesNotMatch(page('quick-start'), /any public tip page/i);
  assert.match(page('quick-start'), /put your page live/i);
  assert.doesNotMatch(
    page('guides/api-keys'),
    /read a public tip page|Read public tip pages/i,
  );
  assert.match(
    page('guides/checkouts'),
    /\[`NOT_FOUND`\]\(\/errors#NOT_FOUND\)/,
  );
  assert.match(errorSections().get('NOT_FOUND'), /not live/);
});

// M5: the message is pre-filled and editable on the live pay page (hosted-checkout-view.tsx).
test('checkouts: the message is shown on the pay page; private notes go in metadata', () => {
  const text = page('guides/checkouts');
  assert.doesNotMatch(text, /never shown on the pay page/i);
  assert.match(
    text,
    /`message`\*\*[^\n]*shown on the pay page[^\n]*`metadata`/i,
  );
  assert.doesNotMatch(
    source('packages/contracts/src/public-api/checkouts.ts'),
    /Never shown on the pay page\. \*\/\n\s*message:/,
  );
});

// M6: metadata is capped at 4,096 characters as JSON (METADATA_MAX_CHARACTERS).
test('checkouts: the metadata total cap', () => {
  assert.match(
    source('packages/contracts/src/public-api/checkouts.ts'),
    /METADATA_MAX_CHARACTERS = 4_096;/,
  );
  assert.match(page('guides/checkouts'), /4,096 characters/);
});

// M7: `fields` is left out when there are none (apps/api/src/public/errors.ts).
test('the example error has no empty fields', () => {
  const json = blocks(page('errors')).find((b) => b.lang === 'json');
  assert.equal('fields' in JSON.parse(json.body).error, false);
});

test('retry samples honour Retry-After, stop, and save the key first', () => {
  const [retry] = blocks(page('guides/idempotency')).filter((b) =>
    b.body.includes('for (let attempt'),
  );
  assert.ok(retry);
  assert.match(retry.body, /Retry-After/);
  assert.match(retry.body, /throw /);
  assert.ok(
    retry.body.indexOf('save') < retry.body.indexOf('fetch('),
    'the key is saved before the request',
  );
  const limits = page('guides/rate-limits');
  const [wait] = blocks(limits).filter(
    (b) => b.lang === 'js' && b.body.includes('Retry-After'),
  );
  assert.match(wait.body, /RATE_LIMITED/);
  assert.match(wait.body, /Math\.min|maxWait/);
  assert.match(limits, /503[^\n]*`Retry-After`|`Retry-After`[^\n]*503/);
  assert.match(limits, /standard limits/i);
});

test('revoking a key stops its open live checkouts being paid', () => {
  for (const slug of ['guides/api-keys', 'guides/going-live'])
    assert.match(
      page(slug),
      /open live checkouts can no longer be paid/i,
      slug,
    );
});

test('going live checks tipping_open with pages:read', () => {
  assert.match(page('guides/going-live'), /`tipping_open`[^\n]*`pages:read`/);
});

test('apps are marked as not open, and APP_LIMIT_REACHED comes from the dashboard', () => {
  assert.match(
    page('errors').split('## Apps')[1],
    /isn’t open yet|isn't open yet/,
  );
  assert.match(errorSections().get('APP_LIMIT_REACHED'), /dashboard/);
  assert.match(
    errorSections().get('APP_LIMIT_REACHED'),
    /make an app|making an app/i,
  );
  assert.match(
    page('guides/rate-limits'),
    /Connect with TipMe isn’t open yet|Connect with TipMe isn't open yet/,
  );
});

test('PHP samples handle curl_exec failing', () => {
  for (const slug of [
    'quick-start',
    'guides/checkouts',
    'guides/idempotency',
    'guides/reading-tips',
    'guides/rate-limits',
  ])
    for (const b of blocks(page(slug)).filter((b) => b.lang === 'php'))
      assert.match(b.body, /[=!]== false/, `${slug}: ${b.meta}`);
});
