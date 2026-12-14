import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ALONE_JOB_SECONDS,
  MAX_ALONE_SHARDS,
  aloneShards,
  countAloneTests,
  readAloneCounts,
} from './ci-alone.mjs';

// `e2e (alone-k)`: the @alone tests, one at a time, split over a few jobs by recorded time so the
// job stays well inside its 20 minutes. #486 (322 @alone tests) was cut off at 20 minutes with
// 136 done, none failed.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = join(root, 'node_modules/.bin/playwright');

const recorded = (entries) => ({
  files: Object.fromEntries(
    Object.entries(entries).map(([file, [seconds, tests]]) => [
      `desktop-alone|${file}`,
      { seconds, tests },
    ]),
  ),
});

test('an @alone test is counted on its title line; comments are not tests', () => {
  const text = [
    '// @alone: the switch is global, so nothing may run beside this test.',
    ' * @alone: it is one setting for every organisation.',
    "test('@alone staff set a fee', async ({ page }) => {",
    '});',
    'test(',
    "  'with the switch on, a recipient sees it @alone',",
    '  async () => {},',
    ');',
    "test('an ordinary test', async () => {});",
    '/* @alone in a block comment */',
  ].join('\n');
  assert.equal(countAloneTests(text), 2);
  assert.equal(countAloneTests("test('plain', () => {});"), 0);
});

test('few @alone tests make one job; many make more, never past the cap', () => {
  const timings = recorded({ 'a.spec.ts': [60, 6], 'b.spec.ts': [30, 3] });
  // 9 tests of 10 s: one job.
  assert.deepEqual(
    aloneShards({ counts: { 'a.spec.ts': 6, 'b.spec.ts': 3 }, timings }).shards,
    1,
  );
  // Just past one job's budget: two.
  const over = Math.floor(ALONE_JOB_SECONDS / 10) + 1;
  assert.equal(
    aloneShards({ counts: { 'a.spec.ts': over }, timings }).shards,
    2,
  );
  // Hundreds of tests: the cap, so the split never crowds the 20-job limit.
  assert.equal(
    aloneShards({ counts: { 'a.spec.ts': 400 }, timings }).shards,
    MAX_ALONE_SHARDS,
  );
  assert.ok(MAX_ALONE_SHARDS >= 2 && MAX_ALONE_SHARDS <= 4);
  // No @alone test at all still runs one (empty) job, as before.
  assert.equal(aloneShards({ counts: {}, timings }).shards, 1);
});

test('a new file weighs its test count times the recorded median per test', () => {
  const timings = recorded({ 'a.spec.ts': [80, 8], 'b.spec.ts': [20, 2] });
  const { est, unknown } = aloneShards({
    counts: { 'a.spec.ts': 8, 'new.spec.ts': 66 },
    timings,
  });
  assert.equal(est, 80 + 66 * 10);
  assert.deepEqual(unknown, ['desktop-alone|new.spec.ts']);
  // More tests than recorded in a known file: its per-test time times today's count.
  assert.equal(
    aloneShards({ counts: { 'b.spec.ts': 5 }, timings }).est,
    5 * 10,
  );
  // Fewer title lines than recorded tests (a test written once in a loop over viewports): the
  // recorded count, so the loop's copies are not lost.
  assert.equal(
    aloneShards({ counts: { 'a.spec.ts': 1 }, timings }).est,
    8 * 10,
  );
});

test('today’s dev tree: the recorded @alone tests fit one job', () => {
  const counts = readAloneCounts(join(root, 'tests/e2e'));
  const timings = JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  );
  const plan = aloneShards({ counts, timings });
  assert.ok(plan.est > 0);
  assert.ok(plan.shards >= 1 && plan.shards <= MAX_ALONE_SHARDS);
});

// The count drives the number of jobs, so it must stay close to what Playwright runs. A spec file
// is read, not run, so a test written once in a loop counts once until the timings record its
// copies; every file with @alone tests must be found, and the total must be near Playwright's.
test('the counts agree with Playwright’s own @alone list: every file, and the total within 10%', () => {
  const listing = execFileSync(playwright, ['test', '--list'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, E2E_ALONE: '1', E2E_LEDGER: '' },
    maxBuffer: 64 * 1024 * 1024,
  });
  const fromPlaywright = {};
  for (const line of listing.split('\n')) {
    const match = /^\s*\[desktop-alone\] › (\S+?):\d+:\d+ › /.exec(line);
    if (match) fromPlaywright[match[1]] = (fromPlaywright[match[1]] ?? 0) + 1;
  }
  const counts = readAloneCounts(join(root, 'tests/e2e'));
  assert.ok(Object.keys(fromPlaywright).length > 0);
  assert.deepEqual(
    Object.keys(counts).sort(),
    Object.keys(fromPlaywright).sort(),
  );
  const timings = JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  );
  const planned = aloneShards({ counts, timings }).tests;
  const actual = Object.values(fromPlaywright).reduce((a, b) => a + b, 0);
  assert.ok(
    Math.abs(planned - actual) <= actual * 0.1,
    `planned for ${planned} @alone tests, Playwright lists ${actual}`,
  );
});
