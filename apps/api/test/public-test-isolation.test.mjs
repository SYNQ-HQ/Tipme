import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Public API test mode (step 2, decision 3): test keys reach money only through the test tables. The
// rules below are read from the source, and each is shown to fail on a deliberately bad fixture.

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (path) => readFileSync(join(root, path), 'utf8');

// --- Rules ---------------------------------------------------------------------------------------

/** The names a file imports from a module (type imports included). */
function importsFrom(text, module) {
  const names = [];
  const pattern = new RegExp(
    `import(?:\\s+type)?\\s*\\{([^}]*)\\}\\s*from\\s*'${module.replace(/[/.@-]/g, '\\$&')}'`,
    'g',
  );
  for (const match of text.matchAll(pattern))
    for (const part of match[1].split(','))
      if (part.trim()) names.push(part.trim().replace(/^type\s+/, ''));
  return names;
}

/** Every module a file imports from. */
const modulesOf = (text) =>
  [...text.matchAll(/from\s*'([^']+)'/g)].map((m) => m[1]);

/** `@tipme/database` names outside the allowed list. */
const unexpectedDatabaseImports = (text, allowed) =>
  importsFrom(text, '@tipme/database').filter(
    (name) => !allowed.includes(name),
  );

/**
 * Modules that hold or move live money: checkout (but its rate-limit guard), ledger, payments, the
 * partner's or mock's webhooks, the outbox, payouts.
 */
const LIVE_MODULE =
  /(^@tipme\/payments)|(\/checkout\/(?!rate-limit\.guard\.js$))|ledger|webhooks|outbox|payout/;
const liveModules = (text) =>
  modulesOf(text).filter((m) => LIVE_MODULE.test(m));

/** The live write operations (each checked to exist, so the list can't rot). */
const LIVE_OPERATIONS = [
  'createQuote',
  'createPaymentIntent',
  'claimAttemptStart',
  'markAttemptInitiated',
  'postLedgerTransaction',
  'enqueueOutbox',
  'createPayout',
  'requestWithdrawal',
  'startPayout',
  'recordPayoutOutcome',
  'askTipRefund',
];
const liveOperationsNamed = (text) =>
  LIVE_OPERATIONS.filter((name) => new RegExp(`\\b${name}\\b`).test(text));

/** What the test mode operations may read or write: the test tables, pages and plan fee settings. */
const OPERATIONS_SCHEMA = [
  'apiKeys',
  'devTestCheckouts',
  'devTestEvents',
  'devTestTips',
  // Step 9, round 4 (board F5): read only, for the app's name on an app's test checkout.
  'oauthApps',
  'oauthGrants',
  'profiles',
];
const OPERATIONS_MODULES = [
  'node:crypto',
  '@tipme/contracts',
  '@tipme/domain',
  'drizzle-orm',
  '../client.js',
  '../schema.js',
  './ids.js',
  './plan-fee-rates.js',
  './profiles.js',
];
const OPERATIONS_HELPERS = {
  './plan-fee-rates.js': ['planFeeRatesInForce'],
  './profiles.js': ['tipAmountsOf'],
};
const LIVE_TABLE_SQL =
  /\b(tips|tip_quotes|tip_messages|payment_attempts|ledger_\w+|outbox_events|payouts|payout_items|profiles_balance)\b/;

function operationsProblems(text) {
  const problems = [];
  for (const name of importsFrom(text, '../schema.js'))
    if (!OPERATIONS_SCHEMA.includes(name)) problems.push(`schema ${name}`);
  for (const module of modulesOf(text))
    if (!OPERATIONS_MODULES.includes(module)) problems.push(`module ${module}`);
  for (const [module, allowed] of Object.entries(OPERATIONS_HELPERS))
    for (const name of importsFrom(text, module))
      if (!allowed.includes(name)) problems.push(`${module} ${name}`);
  for (const match of text.matchAll(/sql`([^`]*)`/g))
    if (LIVE_TABLE_SQL.test(match[1]))
      problems.push(`sql ${match[1].trim().slice(0, 40)}`);
  problems.push(...liveOperationsNamed(text).map((n) => `operation ${n}`));
  return problems;
}

/** The pages route's test branch: no readiness read and an answer that skips every live check. */
const pagesTestBranchHolds = (text) =>
  /\.\.\.\(test \? \{\} : tipReadiness\(/.test(text) &&
  /const open =\s*test \|\|/.test(text);

// --- The rules fail on bad fixtures ----------------------------------------------------------------

test('each rule catches a deliberately bad fixture', () => {
  const bad = `import { createQuote, findTestCheckout, type TestCheckoutRecord } from '@tipme/database';
import { postLedgerTransaction } from '../ledger/post.js';
import { liveCheckoutOpenFor } from '@tipme/payments';
import { CheckoutService } from '../checkout/checkout.service.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';`;
  assert.deepEqual(
    unexpectedDatabaseImports(bad, ['findTestCheckout', 'TestCheckoutRecord']),
    ['createQuote'],
  );
  assert.deepEqual(liveModules(bad), [
    '../ledger/post.js',
    '@tipme/payments',
    '../checkout/checkout.service.js',
  ]);
  assert.deepEqual(liveOperationsNamed(bad), [
    'createQuote',
    'postLedgerTransaction',
  ]);

  const badOperations = `import { devTestCheckouts, tips, ledgerEntries } from '../schema.js';
import { enqueueOutbox } from './outbox.js';
import { planFeeRatesInForce, setPlanFeeRates } from './plan-fee-rates.js';
const x = sql\`DELETE FROM tips WHERE id = 1\`;`;
  assert.deepEqual(operationsProblems(badOperations).sort(), [
    './plan-fee-rates.js setPlanFeeRates',
    'module ./outbox.js',
    'operation enqueueOutbox',
    'schema ledgerEntries',
    'schema tips',
    'sql DELETE FROM tips WHERE id = 1',
  ]);

  const badPages = `...tipReadiness(db, this.config.PAYMENT_PROVIDER),
    const open = page.acceptingTips !== false && liveCheckoutOpenFor(x);`;
  assert.equal(pagesTestBranchHolds(badPages), false);
});

test('the live operations named here are real exports of the database package', () => {
  const dir = join(root, 'packages/database/src/operations');
  const source = readdirSync(dir)
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');
  for (const name of LIVE_OPERATIONS)
    assert.match(
      source,
      new RegExp(`export (async )?function ${name}\\b|export const ${name}\\b`),
      name,
    );
});

// --- The rules hold on the real files --------------------------------------------------------------

const TEST_MODE_FILES = {
  'apps/api/src/public/checkouts.controller.ts': [
    'createTestCheckout',
    'developerLimits',
    'developerPlanOf',
    // Step 9, round 4 (board F5): the app fee switch, and the app's fee on a test checkout as test
    // money (api-checkouts.ts): reads the app's setting, the allowed fee, the cap and the card rate;
    // writes nothing, and no quote, intent, ledger or partner.
    'featureOn',
    'findTestCheckout',
    'normaliseHandle',
    // Step 8: an OAuth app's open test checkouts, counted per grant (developer-test.ts).
    'openGrantTestCheckoutsOf',
    'openTestCheckoutsOf',
    'pageHandleExists',
    // The shared public view of a test checkout (api-event-views.ts): no query, no table.
    'publicTestCheckout',
    'testCheckoutAppFee',
    'testCheckoutPage',
    'withIdempotency',
  ],
  'apps/api/src/developer-test/test-checkout.controller.ts': [
    'decideTestCheckout',
    'featureOn',
    'findTestCheckout',
    'TestCheckoutRecord',
  ],
  'apps/api/src/public/test-mode-sweep.service.ts': [
    'API_EVENT_DAYS',
    'expireApiCheckouts',
    'expireTestCheckouts',
    'IDEMPOTENCY_KEEP_MS',
    'purgeApiEvents',
    'purgeDeveloperTestData',
    'purgeIdempotencyKeys',
    // Step 8, fix round 1 (M-7): expired OAuth codes and tokens and unused app logos. Retention
    // only: no money, no live checkout or tip.
    'purgeOAuthLeftovers',
    // Step 10: key-leak alerts a year old. Retention only: no money, no live checkout or tip.
    'purgeKeyAlerts',
    'releaseStaleApiCheckoutClaims',
  ],
};

test('test mode routes and the sweep use only test mode operations', () => {
  for (const [file, allowed] of Object.entries(TEST_MODE_FILES)) {
    const text = read(file);
    assert.deepEqual(unexpectedDatabaseImports(text, allowed), [], file);
    assert.deepEqual(liveModules(text), [], file);
    assert.deepEqual(liveOperationsNamed(text), [], file);
  }
});

test('the test mode operations reach only the test tables, pages and plan fee settings', () => {
  assert.deepEqual(
    operationsProblems(
      read('packages/database/src/operations/developer-test.ts'),
    ),
    [],
  );
});

test('the pages route reads no live state for a test key', () => {
  assert.ok(
    pagesTestBranchHolds(read('apps/api/src/public/pages.controller.ts')),
  );
});

function sources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.next', '.turbo'].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

test('only the schema and the test mode operations name the test tables', () => {
  const files = ['apps', 'packages'].flatMap((dir) => sources(join(root, dir)));
  const naming = files
    .map((file) => relative(root, file))
    .filter((file) =>
      /dev_test_|devTest(Checkouts|Tips|Events)\b/.test(read(file)),
    );
  assert.deepEqual(naming.sort(), [
    'packages/database/src/operations/developer-test.ts',
    'packages/database/src/operations/webhooks.ts',
    'packages/database/src/schema.ts',
  ]);
});

// Step 5: webhooks read the test events table only as test mode's outbox, chosen by the endpoint's
// mode in one place; nothing else there names a test table.
test('webhooks name the test events table only in their mode-to-table map', () => {
  const text = read('packages/database/src/operations/webhooks.ts');
  const uses = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !/^(\*|\/\/|\/\*)/.test(line))
    .filter((line) => /dev_test_|devTest/.test(line));
  assert.deepEqual(uses, [
    'devTestEvents,',
    'const EVENT_TABLES = { test: devTestEvents, live: apiEvents } as const;',
  ]);
});

// --- Step 3: the live side never reaches test mode, and its Pay is today's checkout --------------

/** Names that belong to test mode: its operations, records and tables. */
const TEST_MODE_NAME = /TestCheckout|purgeDeveloperTestData|devTest|dev_test_/;
const testModeNamed = (text) =>
  [...text.matchAll(new RegExp(TEST_MODE_NAME.source, 'g'))].map((m) => m[0]);

test('the live rules catch a deliberately bad fixture', () => {
  const bad = `import { findTestCheckout, createApiCheckout } from '@tipme/database';
const x = sql\`SELECT * FROM dev_test_checkouts\`;`;
  assert.deepEqual(testModeNamed(bad), ['TestCheckout', 'dev_test_']);
});

test('live checkout code names nothing from test mode', () => {
  for (const file of [
    'apps/api/src/public/live-checkouts.service.ts',
    'apps/api/src/api-checkout/hosted-checkout.controller.ts',
    'packages/database/src/operations/api-checkouts.ts',
  ])
    assert.deepEqual(testModeNamed(read(file)), [], file);
});

test('making a live checkout reaches no money code: no quote, intent, ledger or partner', () => {
  const text = read('apps/api/src/public/live-checkouts.service.ts');
  assert.deepEqual(liveModules(text), []);
  assert.deepEqual(liveOperationsNamed(text), []);
});

test('the hosted page’s Pay is today’s checkout service, nothing else that moves money', () => {
  const text = read('apps/api/src/api-checkout/hosted-checkout.controller.ts');
  // The tip page's own service and its per-address rate limit; no other money module.
  assert.deepEqual(liveModules(text).sort(), [
    '../checkout/checkout.service.js',
  ]);
  assert.match(text, /this\.checkout\.quote\(/);
  assert.match(text, /this\.checkout\.createIntent\(/);
  assert.deepEqual(liveOperationsNamed(text), []);
});

// --- Step 4: reads -------------------------------------------------------------------------------

const READ_CONTROLLERS = [
  'apps/api/src/public/tips.controller.ts',
  'apps/api/src/public/balance.controller.ts',
  'apps/api/src/public/payouts.controller.ts',
  'apps/api/src/public/events.controller.ts',
  'apps/api/src/public/reads.ts',
];

test('the read routes reach no money module and name no live write operation', () => {
  for (const file of READ_CONTROLLERS) {
    const text = read(file);
    assert.deepEqual(liveModules(text), [], file);
    assert.deepEqual(liveOperationsNamed(text), [], file);
  }
});

test('the live reads and the live event catalogue name nothing from test mode', () => {
  for (const file of [
    'packages/database/src/operations/api-reads.ts',
    'packages/database/src/operations/api-events.ts',
  ])
    assert.deepEqual(testModeNamed(read(file)), [], file);
});
