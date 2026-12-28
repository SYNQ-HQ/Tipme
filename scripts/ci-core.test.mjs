import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CORE_SPECS,
  MAX_CORE_SHARDS,
  coreFiles,
  coreShards,
  fullRun,
} from './ci-core.mjs';

// The owner, 28 Dec 2026: the checks ran 16 to 60 minutes and most could be done without. A pull
// request into dev runs the browser tests of money and sign-in, and the ones it changes itself;
// everything runs on the way into main, and every night on dev (e2e-nightly.yml).

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const job = (name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    ci,
  )?.[1] ?? '';

test('everything runs on the way into main and in the staging deploy’s own run; the quick set anywhere else', () => {
  const pr = (baseRef) => fullRun({ event: 'pull_request', baseRef });
  assert.equal(pr('main'), true);
  assert.equal(pr('dev'), false);
  assert.equal(pr('feat/x'), false);
  const push = (ref) => fullRun({ event: 'push', ref });
  assert.equal(push('refs/heads/main'), true);
  assert.equal(push('refs/heads/dev'), false);
  assert.equal(fullRun({ event: 'workflow_dispatch', ref: 'x' }), true);
});

test('the core browser tests are real files: paying, withdrawing, and signing in and up', () => {
  assert.equal(new Set(CORE_SPECS).size, CORE_SPECS.length);
  for (const file of CORE_SPECS) assert.ok(existsSync(join(root, file)), file);
  for (const name of ['checkout', 'own-checkout-pay', 'withdraw', 'accounts'])
    assert.ok(CORE_SPECS.includes(`tests/e2e/${name}.spec.ts`), name);
});

test('a pull request adds the browser tests it changed: ones on disk, once each, and nothing that is not a spec', () => {
  const on = (file) => !file.includes('gone');
  assert.deepEqual(
    coreFiles(
      [
        'tests/e2e/zebra.spec.ts',
        'tests/e2e/checkout.spec.ts',
        'tests/e2e/gone.spec.ts',
        'tests/e2e/helpers.ts',
        'tests/e2e/$(id).spec.ts',
        'apps/web/src/x.test.ts',
      ],
      on,
    ),
    [...CORE_SPECS, 'tests/e2e/zebra.spec.ts'],
  );
  // The changed files couldn't be read: the core tests still run.
  assert.deepEqual(coreFiles(null, on), CORE_SPECS);
});

test('more recorded time makes more jobs, within the limit; a file with no record weighs the median', () => {
  const timings = {
    files: {
      'desktop|a.spec.ts': { seconds: 300, tests: 3 },
      'mobile|a.spec.ts': { seconds: 300, tests: 3 },
      'desktop|b.spec.ts': { seconds: 20, tests: 1 },
      'desktop-alone|b.spec.ts': { seconds: 900, tests: 9 },
    },
  };
  const of = (...names) => names.map((n) => `tests/e2e/${n}.spec.ts`);
  assert.equal(coreShards(of('b'), timings), 1);
  assert.equal(coreShards(of('a'), timings), 2);
  assert.equal(coreShards(of('b', 'new'), timings), 1);
  assert.equal(
    coreShards(of(...Array.from({ length: 40 }, () => 'a')), timings),
    MAX_CORE_SHARDS,
  );
});

test('today’s core tests fit four jobs', () => {
  const timings = JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  );
  assert.ok(coreShards(CORE_SPECS, timings) <= 4);
});

test('CI prints the files again from its checkout, checked, before they reach Playwright', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-core-'));
  const list = join(dir, 'files');
  writeFileSync(list, CORE_SPECS.join(' '));
  const print = (files) =>
    execFileSync('node', [join(root, 'scripts/ci-core.mjs'), 'files'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, CORE_FILES: files },
    });
  assert.equal(print(CORE_SPECS.join(' ')), `${CORE_SPECS.join('\n')}\n`);
  assert.throws(() => print('--reporter=list'));
  assert.throws(() => print(''));
});

test('the workflow: core jobs run their share of those files; the load test and the repeat check only when asked or on the way into main', () => {
  const e2e = job('e2e');
  assert.match(
    e2e,
    /CORE_FILES: \$\{\{ needs\.changes\.outputs\.core_files \}\}/,
  );
  assert.match(e2e, /node scripts\/ci-core\.mjs files/);
  assert.match(e2e, /core-alone\) pnpm test:e2e --alone "\$\{files\[@\]\}" ;;/);
  assert.match(
    e2e,
    /pnpm test:e2e "\$\{files\[@\]\}" --grep-invert @studio-lab --shard="\$\{SHARD#core-\}\/\$CORE_SHARDS" ;;/,
  );
  assert.match(job('load'), /needs\.changes\.outputs\.full == 'true'/);
  assert.match(
    job('e2e-burn-in-plan'),
    /BURN_IN: \$\{\{ contains\(github\.event\.pull_request\.labels\.\*\.name, 'burn-in'\) \}\}/,
  );
});

test('one check says whether the run may merge: it always reports, and a skipped job is not a failure', () => {
  const all = job('all-checks');
  assert.match(all, /\n {4}if: always\(\)\n/);
  for (const name of [
    'changes',
    'static',
    'unit',
    'security',
    'integration',
    'load',
    'e2e',
  ])
    assert.match(all, new RegExp(`needs:[\\s\\S]*\\b${name}\\b`), name);
  assert.match(all, /contains\(needs\.\*\.result, 'failure'\)/);
  assert.match(all, /contains\(needs\.\*\.result, 'cancelled'\)/);
});

test('every night: the whole browser suite and the load test on dev, and a word in Slack when it fails', () => {
  const nightly = readFileSync(
    join(root, '.github/workflows/e2e-nightly.yml'),
    'utf8',
  );
  assert.match(nightly, /\n {2}schedule:\n/);
  assert.match(nightly, /\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(nightly, /\n {2}(pull_request|push):/);
  assert.match(nightly, /\npermissions:\n {2}contents: read\n/);
  assert.equal(
    (
      nightly.match(/uses: actions\/checkout@v5\n\s+with:\n\s+ref: dev\n/g) ??
      []
    ).length,
    (nightly.match(/uses: actions\/checkout@v5/g) ?? []).length,
  );
  assert.match(
    nightly,
    /shard: \[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, alone-1, alone-2\]/,
  );
  assert.match(nightly, /--shard="\$SHARD\/10" --grep-invert @studio-lab/);
  assert.match(nightly, /--alone --shard="\$\{SHARD#alone-\}\/2"/);
  assert.match(nightly, /pnpm test:load/);
  assert.match(nightly, /if: failure\(\)/);
  assert.match(nightly, /secrets\.ALERT_WEBHOOK_URL/);
});
