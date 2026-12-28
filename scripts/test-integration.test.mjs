import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRanFiles, pack } from './shard-plan.mjs';
import {
  INTEGRATION_FILES,
  LEDGER_REPORTER,
  finishShard,
  integrationFiles,
  nodeTestArgs,
  parseShard,
  planIntegration,
} from './test-integration.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
function withoutTestContext() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
}
const timings = () =>
  JSON.parse(
    readFileSync(join(root, 'scripts/timings/integration.json'), 'utf8'),
  );

test('a shard runs its own list of files in parallel, with no --test-shard and no globs', () => {
  const files = [
    'tests/integration/b.test.mjs',
    'tests/integration/a.test.mjs',
  ];
  const args = nodeTestArgs({
    concurrency: 3,
    files,
    ledger: 'integration-ledger/shard-2.jsonl',
  });
  assert.deepEqual(args.slice(0, 4), [
    '--import',
    './packages/observability/dist/register.js',
    '--test',
    '--test-concurrency=3',
  ]);
  // The files come last, in path order.
  assert.deepEqual(args.slice(-2), [
    'tests/integration/a.test.mjs',
    'tests/integration/b.test.mjs',
  ]);
  assert.ok(!args.some((arg) => arg.startsWith('--test-shard')));
  assert.ok(!args.some((arg) => arg.includes('*')));
  // node --test pairs each reporter with the destination that follows it.
  const pairs = args.join(' ');
  assert.match(
    pairs,
    /--test-reporter=spec --test-reporter-destination=stdout/,
  );
  assert.match(
    pairs,
    new RegExp(
      `--test-reporter=${LEDGER_REPORTER.replace(/[.]/g, '\\.')} --test-reporter-destination=integration-ledger/shard-2\\.jsonl`,
    ),
  );
});

test('the real plan deals every integration file to exactly one of eight shards', () => {
  const files = integrationFiles();
  const { plan, digest } = planIntegration({
    files,
    timings: timings(),
    bins: 8,
  });
  assert.equal(plan.length, 8);
  for (const [i, bin] of plan.entries())
    assert.ok(bin.length > 0, `shard ${i + 1} is empty`);
  const together = plan.flat();
  assert.equal(
    new Set(together).size,
    together.length,
    'a file is in two shards',
  );
  assert.deepEqual([...together].sort(), [...files].sort());
  const reversed = planIntegration({
    files: [...files].reverse(),
    timings: timings(),
    bins: 8,
  });
  assert.equal(reversed.digest, digest);
});

// Never path-filter this test: a glob that missed a folder would leave its tests unrun, green.
test('the integration globs find every integration test file, and each finds some', () => {
  const everywhere = globSync(
    [
      'packages/*/test/integration/**/*.test.mjs',
      'apps/*/test/integration/**/*.test.mjs',
      'tests/integration/**/*.test.mjs',
    ],
    { cwd: root },
  ).sort();
  assert.ok(everywhere.length > 300);
  assert.deepEqual(integrationFiles(), everywhere);
  for (const pattern of INTEGRATION_FILES)
    assert.ok(
      globSync(pattern, { cwd: root }).length > 0,
      `${pattern} finds nothing`,
    );
});

test('integration shards are balanced on the committed timings', (t) => {
  const recorded = timings();
  const files = integrationFiles().filter((file) => file in recorded.files);
  if (files.length === 0) {
    // The bootstrap commit has no recorded timings yet: every file weighs the same.
    t.skip('no recorded integration timings');
    return;
  }
  const { load } = planIntegration({ files, timings: recorded, bins: 8 });
  const mean = load.reduce((a, b) => a + b, 0) / load.length;
  assert.ok(Math.max(...load) <= mean * 1.05, `${Math.max(...load)} v ${mean}`);
  // On the live tree, unknown files included, the algorithm's own bound.
  const live = planIntegration({
    files: integrationFiles(),
    timings: recorded,
    bins: 8,
  });
  const liveMean = live.load.reduce((a, b) => a + b, 0) / live.load.length;
  const largest = Math.max(...Object.values(live.weights));
  assert.ok(Math.max(...live.load) <= liveMean + largest + 1e-9);
});

test('a plan that loses a file is refused before node starts', () => {
  const files = [
    'x/a.test.mjs',
    'x/b.test.mjs',
    'x/c.test.mjs',
    'x/d.test.mjs',
    'x/e.test.mjs',
  ];
  const dropLast = (units, bins) => {
    const out = pack(units, bins);
    out.plan[0].pop();
    return out;
  };
  assert.throws(
    () =>
      planIntegration({
        files,
        timings: { files: {} },
        bins: 2,
        packer: dropLast,
      }),
    /union/,
  );
});

test('the ledger reporter records each file’s top-level tests at the file that ran them, and a file that fails to load', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  const ledger = join(dir, 'ledger.jsonl');
  const fixtures = ['a', 'b', 'c', 'd'].map(
    (name) => `scripts/fixtures/integration-ledger/${name}.test.mjs`,
  );
  const run = spawnSync(
    process.execPath,
    [
      '--test',
      `--test-reporter=${LEDGER_REPORTER}`,
      `--test-reporter-destination=${ledger}`,
      ...fixtures,
    ],
    // Without NODE_TEST_CONTEXT, which this test's own runner sets and which turns a nested
    // node --test into a child of it (exit 0 whatever happens).
    { cwd: root, encoding: 'utf8', env: withoutTestContext() },
  );
  assert.equal(run.status, 1, 'c.test.mjs fails');
  const entries = readFileSync(ledger, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const seen = entries
    .map(({ file, name, ok, real }) => [file, name, ok, real])
    .sort();
  assert.deepEqual(seen, [
    [fixtures[0], 'grp', true, true],
    [fixtures[0], 'one', true, true],
    [fixtures[0], 'two', true, true],
    [fixtures[1], 'only', true, true],
    // Node's own entry for a file that reported no test: not one of the file's tests.
    [fixtures[2], fixtures[2], false, false],
    // Defined in cases.mjs, run by d.test.mjs: the shard's list names d.test.mjs (run 48038602510
    // failed P2 on packages/mail/test/fixtures/health-store-cases.mjs).
    [fixtures[3], 'shared case', true, true],
  ]);
  for (const entry of entries) assert.equal(typeof entry.ms, 'number');
});

/** Runs the ledger reporter over fixture files as a shard does; returns node's exit and the ledger. */
function ledgerOf(names) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  const ledger = join(dir, 'ledger.jsonl');
  const files = names.map(
    (name) => `scripts/fixtures/integration-ledger/${name}.test.mjs`,
  );
  const run = spawnSync(
    process.execPath,
    [
      '--test',
      `--test-reporter=${LEDGER_REPORTER}`,
      `--test-reporter-destination=${ledger}`,
      ...files,
    ],
    { cwd: root, encoding: 'utf8', env: withoutTestContext() },
  );
  const entries = readFileSync(ledger, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  return { files, status: run.status, entries };
}

test('a file with no tests, or whose process exits part-way, fails a passing shard (P2)', () => {
  // Node exits 0 and reports a pass named after each of e and f, so every file "reported".
  const { files, status, entries } = ledgerOf(['b', 'e', 'f']);
  assert.equal(status, 0);
  const lines = [];
  const code = finishShard({
    assigned: files,
    entries,
    exitCode: status,
    log: (line) => lines.push(line),
  });
  assert.equal(code, 1);
  const report = lines.join('\n');
  assert.match(report, /no test of its own/);
  assert.match(report, /e\.test\.mjs/);
  assert.match(report, /f\.test\.mjs/);
  assert.doesNotMatch(report, /b\.test\.mjs/);
});

test('finishShard: the shard’s exit code from node’s and the ledger check (P2)', () => {
  const { files, status, entries } = ledgerOf(['a', 'b', 'd']);
  assert.equal(status, 0);
  const lines = [];
  const log = (line) => lines.push(line);
  assert.equal(finishShard({ assigned: files, entries, exitCode: 0, log }), 0);
  assert.deepEqual(lines, []);
  // A file assigned but never reported, or reported but not assigned: red, though node passed.
  assert.equal(
    finishShard({
      assigned: [...files, 'x/missing.test.mjs'],
      entries,
      exitCode: 0,
      log,
    }),
    1,
  );
  assert.equal(
    finishShard({ assigned: files.slice(1), entries, exitCode: 0, log }),
    1,
  );
  // No ledger at all (the reporter never ran): red.
  assert.equal(
    finishShard({ assigned: files, entries: [], exitCode: 0, log }),
    1,
  );
  // A run that already failed keeps node's exit code; the differences are only reported.
  lines.length = 0;
  assert.equal(
    finishShard({ assigned: files, entries: [], exitCode: 7, log }),
    7,
  );
  assert.ok(lines.some((line) => line.includes('never reported')));
});

test('the integration runner exits with finishShard’s verdict', () => {
  const script = readFileSync(
    join(root, 'scripts/test-integration.mjs'),
    'utf8',
  );
  const main = script.slice(script.indexOf('async function main('));
  assert.match(main, /return finishShard\(\{/);
  assert.doesNotMatch(main, /checkRanFiles/);
});

test('checkRanFiles: every assigned file reported a test of its own, and no other file reported', () => {
  const assigned = ['x/a.test.mjs', 'x/b.test.mjs'];
  const real = (file) => ({ file, name: 't', ok: true, real: true });
  assert.deepEqual(
    checkRanFiles({ assigned, entries: assigned.map(real), exitCode: 0 }),
    [],
  );
  assert.throws(
    () =>
      checkRanFiles({
        assigned,
        entries: [real('x/a.test.mjs')],
        exitCode: 0,
      }),
    /never reported.*x\/b\.test\.mjs/,
  );
  assert.throws(
    () =>
      checkRanFiles({
        assigned,
        entries: [...assigned, 'x/c.test.mjs'].map(real),
        exitCode: 0,
      }),
    /not assigned.*x\/c\.test\.mjs/,
  );
  // Only node's own entry for b (no tests, or the process ended early): not a test of b's.
  assert.throws(
    () =>
      checkRanFiles({
        assigned,
        entries: [
          real('x/a.test.mjs'),
          { file: 'x/b.test.mjs', name: 'x/b.test.mjs', ok: true, real: false },
        ],
        exitCode: 0,
      }),
    /no test of its own.*x\/b\.test\.mjs/,
  );
  // A run that already failed keeps its own exit code: the difference is only reported.
  const report = checkRanFiles({
    assigned,
    entries: [real('x/a.test.mjs')],
    exitCode: 1,
  });
  assert.ok(report.some((line) => line.includes('x/b.test.mjs')));
});

test('a malformed shard or concurrency is refused rather than running everything', () => {
  for (const shard of ['3', '0/3', '4/3', '5/4', 'a/b'])
    assert.throws(() => parseShard(shard), /shard/);
  for (const shard of ['1/4', '4/4', '12/12'])
    assert.doesNotThrow(() => parseShard(shard));
  assert.deepEqual(parseShard('2/4'), { index: 2, total: 4 });
  for (const concurrency of [0, -1, 1.5, Number.NaN])
    assert.throws(
      () => nodeTestArgs({ concurrency, files: [], ledger: 'x' }),
      /concurrency/,
    );
});
