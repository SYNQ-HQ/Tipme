import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Public API test mode (step 2, decision 3): the test tables are reached only through the test mode
// operations, and the public checkouts route imports nothing that holds or moves live money.

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

const ALLOWED = new Set([
  'packages/database/src/schema.ts',
  'packages/database/src/operations/developer-test.ts',
]);

test('only the schema and the test mode operations name the test tables', () => {
  const files = ['apps', 'packages'].flatMap((dir) => sources(join(root, dir)));
  const naming = files
    .map((file) => relative(root, file))
    .filter((file) =>
      /dev_test_|devTest(Checkouts|Tips|Events)\b/.test(
        readFileSync(join(root, file), 'utf8'),
      ),
    );
  assert.deepEqual(naming.sort(), [...ALLOWED].sort());
});

test('the public checkouts route imports no live checkout, ledger or payment code', () => {
  const text = readFileSync(
    join(root, 'apps/api/src/public/checkouts.controller.ts'),
    'utf8',
  );
  const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  for (const path of imports) {
    assert.doesNotMatch(
      path,
      /checkout\/|ledger|payments|webhooks|outbox/,
      path,
    );
  }
  for (const name of [
    'createQuote',
    'createTipIntent',
    'postLedger',
    'enqueueOutbox',
  ])
    assert.ok(!text.includes(name), name);
});
