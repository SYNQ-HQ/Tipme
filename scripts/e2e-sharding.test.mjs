import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { assign } from './ci-shard-reporter.mjs';
import { e2eShards } from './ci-studio.mjs';
import { SERIAL, pack } from './shard-plan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = join(root, 'node_modules/.bin/playwright');
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const job = (name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    ci,
  )?.[1] ?? '';

/** The environment for a listing: no step summary or ledger of the job running these tests. */
function listEnv(env) {
  const out = { ...process.env, ...env };
  delete out.GITHUB_STEP_SUMMARY;
  delete out.E2E_LEDGER;
  if (!env.E2E_ALONE) delete out.E2E_ALONE;
  if (!env.E2E_BROWSER) delete out.E2E_BROWSER;
  return out;
}

/**
 * "[project] › file › titles" for each test of a Playwright listing: its identity, without the
 * ":line:col" Playwright prints after the file. Several listings at once on a cold transform cache
 * can print a test's position in the compiled code rather than the source (run 48038602510 listed
 * business-page.spec.ts:65:16 in one process and :65:5 in another, for the same test).
 */
const lines = (output) =>
  output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('['))
    .map((line) => line.replace(/^(\[[^\]]+\] › [^ ]+?):\d+:\d+ › /, '$1 › '));

/** Playwright's own --list, one "[project] › file › title" per test. */
function listed(args, env = {}) {
  return lines(
    execFileSync(playwright, ['test', '--list', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: listEnv(env),
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
}

/** The same, with the shard reporter's stderr line ("time-shard i/N: …"). */
async function listedWithPlan(args, env = {}) {
  const { stdout, stderr } = await promisify(execFile)(
    playwright,
    ['test', '--list', ...args],
    { cwd: root, env: listEnv(env), maxBuffer: 64 * 1024 * 1024 },
  );
  return {
    tests: lines(stdout),
    plan: stderr.split('\n').find((line) => line.startsWith('time-shard ')),
  };
}

/**
 * The numbered e2e shards' Playwright arguments, read from the e2e job's command in ci.yml with
 * `${{ matrix.shard }}` filled in, so these tests list exactly what CI runs.
 */
function numberedShards() {
  const command =
    /run: pnpm test:e2e (--shard=\$\{\{ matrix\.shard \}\}\/(\d+)[^\n]*)/.exec(
      job('e2e'),
    );
  assert.ok(
    command,
    'the e2e job runs pnpm test:e2e --shard=${{ matrix.shard }}/N',
  );
  const total = Number(command[2]);
  const template = command[1].trim();
  return Array.from({ length: total }, (_, i) =>
    template.replace('${{ matrix.shard }}', String(i + 1)).split(/\s+/),
  );
}

let shardsOnce;
/** Every numbered shard listed as its own process, as on CI's runners. */
function ciShards() {
  shardsOnce ??= Promise.all(
    numberedShards().map((args) => listedWithPlan(args)),
  );
  return shardsOnce;
}

/** "time-shard 3/10: 141 of 1454 tests, est 732 s; bins 733,…; largest unit 305 s; plan …" */
function parsePlan(line) {
  const match =
    /^time-shard (\d+)\/(\d+): (\d+) of (\d+) tests, est (\d+) s; bins ([\d,]+); largest unit (\d+) s; plan ([0-9a-f]{12});/.exec(
      line ?? '',
    );
  assert.ok(match, `a plan line: ${line}`);
  return {
    current: Number(match[1]),
    total: Number(match[2]),
    kept: Number(match[3]),
    corpus: Number(match[4]),
    bins: match[6].split(',').map(Number),
    largest: Number(match[7]),
    digest: match[8],
  };
}

// Never path-filter this test (or skip it for pull requests that do not touch e2e): a planner bug
// would leave CI green with ledger, payout and withdrawal tests never run.
test('CI numbered shards, each its own process: every test exactly once, no shard empty, one plan', async () => {
  const shards = await ciShards();
  const whole = listed(['--grep-invert', '@studio-lab']);
  const together = shards.flatMap((shard) => shard.tests);
  assert.equal(
    new Set(together).size,
    together.length,
    'a test is in two shards',
  );
  assert.deepEqual([...together].sort(), [...whole].sort());
  const plans = shards.map((shard) => parsePlan(shard.plan));
  for (const [i, shard] of shards.entries()) {
    assert.ok(shard.tests.length > 0, `shard ${i + 1} is empty`);
    assert.equal(plans[i].current, i + 1);
    assert.equal(plans[i].kept, shard.tests.length);
    assert.equal(plans[i].corpus, whole.length);
  }
  assert.equal(
    new Set(plans.map((plan) => plan.digest)).size,
    1,
    `digests: ${plans.map((plan) => plan.digest)}`,
  );
});

test('CI numbered shards are balanced by recorded time', async (t) => {
  const { bins, largest } = parsePlan((await ciShards())[0].plan);
  const mean = bins.reduce((a, b) => a + b, 0) / bins.length;
  // The algorithm's bound (bins are printed rounded, hence the 1 s).
  assert.ok(
    Math.max(...bins) <= mean + largest + 1,
    `slowest ${Math.max(...bins)} s, mean ${mean} s, largest unit ${largest} s`,
  );
  // Stale timings make shards uneven, never incomplete, so this only warns: it must never turn an
  // unrelated pull request red. docs/runbooks/ci-shard-timings.md says when to refresh.
  if (Math.max(...bins) > mean * 1.15)
    t.diagnostic(
      `WARNING: slowest shard ${Math.max(...bins)} s against a mean of ${Math.round(mean)} s: refresh scripts/timings/e2e.json`,
    );
});

test('a serial spec file stays whole: all its tests in one project sit in one shard', async () => {
  const shards = await ciShards();
  const where = new Map();
  for (const [index, shard] of shards.entries())
    for (const line of shard.tests) {
      const [, project, file] = /^\[([^\]]+)\] › (\S+) › /.exec(line) ?? [];
      const key = `${project}|${file}`;
      if (!where.has(key)) where.set(key, new Set());
      where.get(key).add(index);
    }
  const serial = [...where.keys()].filter((key) =>
    SERIAL.test(
      readFileSync(join(root, 'tests/e2e', key.split('|')[1]), 'utf8'),
    ),
  );
  assert.ok(serial.length > 0, 'the suite has serial files');
  for (const key of serial)
    assert.equal(where.get(key).size, 1, `${key} is split over shards`);
});

test('the shard reporter changes nothing without --shard', () => {
  // --reporter=list replaces the config's reporters, so the shard reporter is not loaded at all.
  assert.equal(
    listed(['--grep-invert', '@studio-lab']).length,
    listed(['--grep-invert', '@studio-lab', '--reporter=list']).length,
  );
});

test('a plan that loses a unit is refused before any test runs', () => {
  const tests = ['a', 'b', 'c', 'd'].map((name) => ({
    fileKey: `desktop|${name}.spec.ts`,
    file: `/nowhere/${name}.spec.ts`,
    title: name,
  }));
  const timings = { files: {} };
  const ok = assign({ tests, timings, total: 2, isSerial: () => false });
  assert.equal(ok.plan.flat().length, 4);
  const dropLast = (units, bins) => {
    const { plan, load } = pack(units, bins);
    const longest = plan.reduce((a, b) => (b.length > a.length ? b : a));
    longest.pop();
    return { plan, load };
  };
  assert.throws(
    () =>
      assign({
        tests,
        timings,
        total: 2,
        isSerial: () => false,
        packer: dropLast,
      }),
    /time-shard: plan holds 3 of 4 tests/,
  );
});

test('@alone tests are never in a sharded run, and have a run of their own', () => {
  const alone = listed([], { E2E_ALONE: '1' });
  assert.ok(alone.length > 0);
  for (const line of alone) assert.match(line, /^\[desktop-alone\].*@alone/);
  for (const line of listed([])) assert.doesNotMatch(line, /@alone/);
});

test('CI gives @alone jobs of their own in the matrix, not behind a shard', () => {
  const total = numberedShards().length;
  // Ten numbered shards dealt by recorded time (Dec 2026). The matrix comes from the changes job
  // (scripts/ci-studio.mjs): the @alone jobs (scripts/ci-alone.mjs, 1 to 4) follow them, and
  // studio joins only when needed.
  assert.equal(total, 10);
  assert.match(
    job('e2e'),
    /\n {8}shard: \$\{\{ fromJSON\(needs\.changes\.outputs\.e2e_shards\) \}\}\n/,
  );
  const numbered = Array.from({ length: total }, (_, i) => i + 1);
  assert.deepEqual(e2eShards(true, 2), [
    ...numbered,
    'alone-1',
    'alone-2',
    'studio',
  ]);
  assert.deepEqual(e2eShards(false, 1), [...numbered, 'alone-1']);
  // The Page Studio render property (~4 minutes, @studio-lab) has a shard of its own, so it never
  // lands in a numbered shard's 20 minutes.
  assert.match(
    job('e2e'),
    /--shard=\$\{\{ matrix\.shard \}\}\/10 --grep-invert @studio-lab/,
  );
  assert.match(job('e2e'), /timeout-minutes: 20\n/);
  assert.match(
    job('e2e'),
    /!startsWith\(matrix\.shard, 'alone-'\) && matrix\.shard != 'studio'/,
  );
  // Each @alone job runs its share of the @alone tests, k of N, N from the changes job.
  assert.match(job('e2e'), /if: startsWith\(matrix\.shard, 'alone-'\)\n/);
  assert.match(
    job('e2e'),
    /ALONE_SHARDS: \$\{\{ needs\.changes\.outputs\.alone_shards \}\}/,
  );
  assert.match(
    job('e2e'),
    /run: pnpm test:e2e --alone --shard="\$\{SHARD#alone-\}\/\$ALONE_SHARDS"\n/,
  );
  assert.match(
    job('e2e'),
    /test:e2e tests\/e2e\/studio-styles-random\.spec\.ts --grep @studio-lab/,
  );
  // scripts/test-integration.mjs only takes numbered shards; eight of them.
  assert.match(job('integration'), /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(
    job('integration'),
    /TEST_SHARD: \$\{\{ matrix\.shard \}\}\/8\n/,
  );
  assert.match(job('integration'), /timeout-minutes: 20\n/);
  assert.match(ci, /fail-fast: false/);
});

test('each @alone job runs its share of whole files, one test at a time: every @alone test exactly once, a serial file whole', () => {
  const shards = 3;
  const whole = listed([], { E2E_ALONE: '1' });
  const parts = Array.from({ length: shards }, (_, i) =>
    listed([`--shard=${i + 1}/${shards}`], { E2E_ALONE: '1' }),
  );
  const together = parts.flat();
  assert.equal(new Set(together).size, together.length, 'a test in two jobs');
  assert.deepEqual([...together].sort(), [...whole].sort());
  // Whole files only (the reporter never splits an @alone file), so a serial file stays whole.
  const fileOf = (line) => /^\[[^\]]+\] › (\S+) › /.exec(line)?.[1];
  const where = new Map();
  parts.forEach((part, i) =>
    part.forEach((line) => {
      if (!where.has(fileOf(line))) where.set(fileOf(line), new Set());
      where.get(fileOf(line)).add(i);
    }),
  );
  for (const [file, jobs] of where)
    assert.equal(jobs.size, 1, `${file} is split over @alone jobs`);
  const config = readFileSync(join(root, 'playwright.config.ts'), 'utf8');
  assert.match(
    config,
    /name: 'desktop-alone',\n\s+grep: \/@alone\/,\n\s+fullyParallel: false,\n\s+workers: 1,/,
  );
});

test('no CI e2e command replaces the shard reporter or filters after the split', () => {
  const commands = ci.split('\n').filter((line) => line.includes('test:e2e'));
  assert.ok(commands.length >= 3);
  for (const line of commands) {
    // --reporter drops the config's reporters, and with them the time split and its checks.
    assert.doesNotMatch(line, /--reporter/, line);
    // --last-failed is the one filter Playwright applies after a shard is chosen.
    assert.doesNotMatch(line, /--last-failed/, line);
  }
});

test('the e2e and integration jobs keep their ledgers, pass or fail, for the timing refresh', () => {
  for (const [name, artifact, path] of [
    ['e2e', 'e2e-ledger', 'e2e-ledger/'],
    ['integration', 'integration-ledger', 'integration-ledger/'],
  ]) {
    const upload = new RegExp(
      `- name: [^\\n]*\\n\\s+if: \\$\\{\\{ !cancelled\\(\\) \\}\\}\\n\\s+uses: actions/upload-artifact@v4\\n\\s+with:\\n\\s+name: ${artifact}-\\$\\{\\{ matrix\\.shard \\}\\}\\n\\s+path: ${path}\\n`,
    );
    assert.match(job(name), upload, `${name} uploads ${artifact}`);
  }
});

test('test:e2e checks each sharded stage’s ledger after it runs', () => {
  const script = readFileSync(join(root, 'scripts/run-e2e.mjs'), 'utf8');
  assert.match(script, /E2E_ALONE/);
  assert.match(
    script,
    /import \{[^}]*\bcheckLedger\b[^}]*\} from '\.\/shard-plan\.mjs'/,
  );
  assert.match(script, /E2E_LEDGER/);
  const config = readFileSync(join(root, 'playwright.config.ts'), 'utf8');
  assert.match(
    config,
    /reporter: \[\['list'\], \['\.\/scripts\/ci-shard-reporter\.mjs'\]\]/,
  );
});

test('@studio-lab picks exactly the render property; --grep-invert leaves everything else', () => {
  const whole = listed([]);
  const studio = listed(['--grep', '@studio-lab']);
  const rest = listed(['--grep-invert', '@studio-lab']);
  assert.ok(studio.length > 0);
  for (const line of studio)
    assert.match(line, /studio-styles-random\.spec\.ts.*@studio-lab/);
  assert.deepEqual([...studio, ...rest].sort(), [...whole].sort());
});

/** Each project's name, engine (from its metadata) and test count, from Playwright's JSON listing. */
function projectsListed(env = {}) {
  const report = JSON.parse(
    execFileSync(playwright, ['test', '--list', '--reporter=json'], {
      cwd: root,
      encoding: 'utf8',
      env: listEnv(env),
      maxBuffer: 256 * 1024 * 1024,
    }),
  );
  const counts = {};
  const walk = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests)
        counts[t.projectName] = (counts[t.projectName] ?? 0) + 1;
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report.suites) walk(suite);
  return report.config.projects.map((project) => ({
    name: project.name,
    browser: project.metadata.browser,
    timeout: project.timeout,
    tests: counts[project.name] ?? 0,
  }));
}

// The nightly WebKit job (.github/workflows/webkit-nightly.yml) sets E2E_BROWSER=webkit; pull request
// CI never does, so its projects, tests and shards stay Chromium's.
test('Chromium unless E2E_BROWSER=webkit, which swaps each project for a WebKit twin of the same tests', () => {
  for (const alone of [{}, { E2E_ALONE: '1' }]) {
    const chromium = projectsListed(alone);
    assert.ok(chromium.length > 0);
    for (const project of chromium) {
      assert.equal(project.browser, 'chromium');
      // Pull request CI keeps Playwright's 30 s per test.
      assert.equal(project.timeout, 30_000);
    }
    assert.deepEqual(
      projectsListed({ ...alone, E2E_BROWSER: 'chromium' }),
      chromium,
    );
    assert.deepEqual(
      projectsListed({ ...alone, E2E_BROWSER: 'webkit' }),
      // WebKit runs slower on CI's runners: twice the time for every test.
      chromium.map((project) => ({
        ...project,
        browser: 'webkit',
        timeout: 60_000,
      })),
    );
  }
  assert.deepEqual(
    listed(['--grep-invert', '@studio-lab'], { E2E_BROWSER: 'webkit' }),
    listed(['--grep-invert', '@studio-lab']),
  );
  assert.ok(ci.length > 0);
  assert.doesNotMatch(ci, /E2E_BROWSER/, 'pull request CI stays Chromium');
  assert.throws(
    () => listed([], { E2E_BROWSER: 'safari' }),
    /E2E_BROWSER must be chromium or webkit/,
  );
});

test('the nightly WebKit job runs on dev with WebKit, every test once, and keeps its report on failure', () => {
  const nightly = readFileSync(
    join(root, '.github/workflows/webkit-nightly.yml'),
    'utf8',
  );
  assert.match(nightly, /\n {2}schedule:\n/);
  assert.match(nightly, /\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(nightly, /\n {2}(pull_request|push):/);
  assert.match(nightly, /\npermissions:\n {2}contents: read\n/);
  assert.match(nightly, /\nconcurrency:\n/);
  assert.match(nightly, /ref: dev\n/);
  assert.match(nightly, /E2E_BROWSER: webkit\n/);
  assert.match(
    nightly,
    /uses: \.\/\.github\/actions\/e2e-setup\n\s+with:\n\s+browser: webkit\n/,
  );
  // Its own job id: the setup saves the turbo cache under it, apart from ci.yml's `e2e`.
  assert.doesNotMatch(nightly, /\n {2}e2e:\n/);
  // Pull request CI installs Chromium, as before.
  assert.doesNotMatch(ci, /browser: webkit/);
  // The numbered shards; `alone` runs the @alone stage on its own.
  const total = (/shard: \[([^\]]+)\]/.exec(nightly)?.[1] ?? '')
    .split(',')
    .filter((s) => /^\s*\d+\s*$/.test(s)).length;
  assert.ok(total > 0, 'a numbered shard matrix');
  assert.match(
    nightly,
    new RegExp(
      `pnpm test:e2e --shard=\\$\\{\\{ matrix\\.shard \\}\\}/${total} --grep-invert @studio-lab\\n`,
    ),
  );
  assert.match(nightly, /pnpm test:e2e --alone\n/);
  assert.match(
    nightly,
    /if: failure\(\)\n\s+uses: actions\/upload-artifact@v4/,
  );
  for (const line of nightly
    .split('\n')
    .filter((l) => l.includes('test:e2e'))) {
    assert.doesNotMatch(line, /--reporter|--last-failed/, line);
  }
});

test('test:e2e runs both stages through the stage script', () => {
  const script = readFileSync(join(root, 'scripts/run-e2e.mjs'), 'utf8');
  assert.match(script, /E2E_ALONE/);
});
