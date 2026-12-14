import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ALONE_BUDGET,
  MAX_SHARDS,
  NORMAL_ENTRIES,
  RELEASE_MERGED_NOTE,
  RELEASE_SKIP_NOTE,
  SUITE_BUDGET,
  TRAIN_BUDGET,
  changedSpecs,
  codeTokens,
  hasAlone,
  isReleaseIntoDev,
  planBurnIn,
  releaseOwnSpecs,
} from './ci-burn-in.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = join(root, 'node_modules/.bin/playwright');
const TIMINGS = join(root, 'scripts/fixtures/burn-in-timings.json');
const timings = JSON.parse(readFileSync(TIMINGS, 'utf8'));
const readText = (file) => readFileSync(join(root, file), 'utf8');
const spec = (name) => `tests/e2e/${name}.spec.ts`;
const allSpecs = () => globSync('tests/e2e/*.spec.ts', { cwd: root }).sort();
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const job = (name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    ci,
  )?.[1] ?? '';

/** Runs `ci-burn-in.mjs plan` as CI does and returns its GITHUB_OUTPUT and step summary. */
function cliPlan(specs, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'burn-in-'));
  const out = join(dir, 'output');
  const summary = join(dir, 'summary');
  execFileSync('node', [join(root, 'scripts/ci-burn-in.mjs'), 'plan'], {
    cwd: root,
    env: {
      ...process.env,
      SPECS: specs.join(' '),
      CI_TIMINGS: TIMINGS,
      GITHUB_OUTPUT: out,
      GITHUB_STEP_SUMMARY: summary,
      ...extra,
    },
  });
  const read = (f) => {
    try {
      return readFileSync(f, 'utf8');
    } catch {
      return '';
    }
  };
  return { out: read(out), summary: read(summary) };
}

test('the budgets: 4 entries on a normal pull request, at most the e2e count on a merge train', () => {
  assert.equal(MAX_SHARDS, 12);
  assert.equal(NORMAL_ENTRIES, 4);
  assert.equal(SUITE_BUDGET, 600);
  assert.equal(TRAIN_BUDGET, 1500);
  assert.equal(ALONE_BUDGET, 1200);
});

test('no changed spec plans nothing; one small file one entry', () => {
  assert.deepEqual(planBurnIn({ specs: [], timings, readText }).entries, []);
  const one = planBurnIn({ specs: [spec('ops-collect')], timings, readText });
  assert.deepEqual(one.entries, ['1']);
  assert.equal(one.suite, 1);
  assert.equal(one.alone, 0);
});

test('a file with @alone tests adds an alone entry; heavy files more suite entries, within 4', () => {
  // 5 × (246.9 + 21.5 + 11.2) = 1,398 test-seconds: ceil(1,398 / 600) = 3 suite entries, which
  // with you-collect's @alone test (5 × 35.5 s, one alone entry) is the normal cap of 4.
  const plan = planBurnIn({
    specs: [
      spec('you-collect'),
      spec('ops-collect'),
      spec('you-collect-journey'),
    ],
    timings,
    readText,
  });
  assert.equal(plan.suite, 3);
  assert.equal(plan.alone, 1);
  assert.equal(plan.entries.length, 4);
  // Longest first: suite entries carry about 466 test-s each, the alone entry 178.
  assert.deepEqual(plan.entries, ['1', '2', '3', 'alone-1']);
});

test('a merge train gets one suite entry per 1,500 test-s and alone entries per 1,200, within 12', () => {
  const specs = allSpecs().slice(0, 41);
  const plan = planBurnIn({ specs, timings, readText });
  assert.ok(
    plan.est > (NORMAL_ENTRIES - plan.alone) * TRAIN_BUDGET,
    `${plan.est}`,
  );
  assert.equal(
    plan.suite,
    Math.min(MAX_SHARDS - plan.alone, Math.ceil(plan.est / TRAIN_BUDGET)),
  );
  assert.equal(
    plan.alone,
    Math.min(4, Math.ceil(plan.aloneEst / ALONE_BUDGET)),
  );
  assert.ok(plan.entries.length <= MAX_SHARDS);
  // Every spec in the suite: still at most 12.
  const all = planBurnIn({ specs: allSpecs(), timings, readText });
  assert.ok(all.entries.length <= MAX_SHARDS);
  assert.ok(all.alone >= 1);
});

test('within the normal budget a plan never has more than 4 entries', () => {
  const specs = allSpecs();
  for (let n = 1; n <= specs.length; n += 3) {
    const plan = planBurnIn({ specs: specs.slice(0, n), timings, readText });
    if (plan.est <= (NORMAL_ENTRIES - plan.alone) * TRAIN_BUDGET)
      assert.ok(
        plan.entries.length <= NORMAL_ENTRIES,
        `${n} specs: ${plan.entries}`,
      );
  }
});

test('an unknown file counts as the median file, and its @alone tests still get an entry', () => {
  const known = planBurnIn({ specs: [spec('ops-collect')], timings, readText });
  const unknown = planBurnIn({
    specs: [spec('ops-collect')],
    timings: { files: {} },
    readText,
  });
  assert.ok(unknown.est > 0);
  assert.notEqual(unknown.est, known.est);
  // An @alone file with no alone timing still gets its entry.
  const lone = planBurnIn({
    specs: [spec('ops-alone')],
    timings: { files: {} },
    readText,
  });
  assert.equal(lone.alone, 1);
  assert.ok(lone.entries.includes('alone-1'));
});

test('a changed spec never plans 0 entries outside a release PR, whatever its recorded time says', () => {
  // A refresh writes 0 s for a file whose tests were all skipped (skipped counts as passing), and
  // a file under 0.05 s rounds to 0.0. The PR that brings such a file back must still burn it in:
  // e2e-burn-in passes when the plan has 0 entries (review of #395).
  const file = spec('profile-cover');
  const unrecorded = structuredClone(timings.files);
  for (const key of Object.keys(unrecorded))
    if (key.endsWith('|profile-cover.spec.ts')) delete unrecorded[key];
  const unknown = planBurnIn({
    specs: [file],
    timings: { files: unrecorded },
    readText,
  });
  for (const bad of [0, -3, null, 'x', undefined]) {
    const files = structuredClone(timings.files);
    for (const key of Object.keys(files))
      if (key.endsWith('|profile-cover.spec.ts')) {
        if (bad === undefined) delete files[key].seconds;
        else files[key].seconds = bad;
      }
    const plan = planBurnIn({ specs: [file], timings: { files }, readText });
    assert.ok(plan.entries.length >= 1, `seconds ${bad}: ${plan.entries}`);
    assert.ok(plan.suite >= 1, `seconds ${bad}: suite ${plan.suite}`);
    assert.ok(
      Number.isFinite(plan.est) && plan.est > 0,
      `seconds ${bad}: ${plan.est}`,
    );
    // An unusable recorded time weighs the median, as a file with no record does; the median
    // itself leaves the bad value out.
    const others = planBurnIn({
      specs: [spec('ops-collect')],
      timings: { files },
      readText,
    });
    assert.equal(
      others.est,
      planBurnIn({
        specs: [spec('ops-collect')],
        timings,
        readText,
      }).est,
    );
    assert.equal(plan.est, unknown.est, `seconds ${bad}`);
  }
  // Every spec on its own, with the fixture times, today's times and none: at least one entry.
  const today = JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  );
  for (const t of [timings, today, { files: {} }])
    for (const one of allSpecs())
      assert.ok(
        planBurnIn({ specs: [one], timings: t, readText }).entries.length >= 1,
        one,
      );
  // Through the CLI, as CI runs it.
  const dir = mkdtempSync(join(tmpdir(), 'burn-in-zero-'));
  const zero = structuredClone(timings);
  for (const key of Object.keys(zero.files))
    if (key.endsWith('|profile-cover.spec.ts')) zero.files[key].seconds = 0;
  writeFileSync(join(dir, 'e2e.json'), JSON.stringify(zero));
  assert.equal(
    cliPlan([file], { CI_TIMINGS: join(dir, 'e2e.json') }).out,
    'count=1\nshards=["1"]\nsuite_shards=1\nalone_shards=0\n',
  );
});

test('the CLI prints the entries, longest first, with the suite and alone counts', () => {
  const { out, summary } = cliPlan([
    spec('you-collect'),
    spec('ops-collect'),
    spec('you-collect-journey'),
  ]);
  assert.equal(
    out,
    'count=4\nshards=["1","2","3","alone-1"]\nsuite_shards=3\nalone_shards=1\n',
  );
  assert.match(summary, /Burn-in plan: 4 entries/);
  assert.equal(
    cliPlan([' ']).out,
    'count=0\nshards=[]\nsuite_shards=0\nalone_shards=0\n',
  );
  const listed = execFileSync(
    'node',
    [join(root, 'scripts/ci-burn-in.mjs'), 'files'],
    {
      cwd: root,
      env: {
        ...process.env,
        SPECS: `${spec('you-collect')} ${spec('ops-collect')} `,
      },
      encoding: 'utf8',
    },
  );
  assert.deepEqual(listed.trim().split('\n'), [
    spec('you-collect'),
    spec('ops-collect'),
  ]);
  // A name that is not a spec file under tests/e2e is refused, not passed to Playwright.
  for (const bad of [
    '--reporter=dot',
    'tests/e2e/../x.spec.ts',
    'tests/other.spec.ts',
  ])
    assert.throws(() =>
      execFileSync('node', [join(root, 'scripts/ci-burn-in.mjs'), 'files'], {
        cwd: root,
        env: { ...process.env, SPECS: bad },
        stdio: 'pipe',
      }),
    );
});

test('a release PR into main plans 0 entries with a clear summary; a PR into dev is unchanged', () => {
  assert.equal(
    RELEASE_SKIP_NOTE,
    'Release PR into main: burn-in skipped; specs were burnt in on dev',
  );
  const specs = [spec('ops-collect'), spec('you-collect-journey')];
  const main = cliPlan(specs, { BASE_REF: 'main' });
  assert.equal(
    main.out,
    'count=0\nshards=[]\nsuite_shards=0\nalone_shards=0\n',
  );
  assert.ok(main.summary.includes(RELEASE_SKIP_NOTE));
  for (const base of ['dev', 'feat/x', '']) {
    const other = cliPlan(specs, { BASE_REF: base });
    assert.equal(
      other.out,
      'count=1\nshards=["1"]\nsuite_shards=1\nalone_shards=0\n',
      `base ${base}`,
    );
    assert.ok(!other.summary.includes(RELEASE_SKIP_NOTE));
  }
});

/** "[project] › file:line:col › titles" lines of a listing, with the plan line from stderr. */
async function list(args, env = {}) {
  const clean = { ...process.env, ...env };
  delete clean.GITHUB_STEP_SUMMARY;
  delete clean.E2E_LEDGER;
  if (!env.E2E_ALONE) delete clean.E2E_ALONE;
  const { stdout, stderr } = await promisify(execFile)(
    playwright,
    ['test', '--list', ...args],
    { cwd: root, env: clean, maxBuffer: 64 * 1024 * 1024 },
  );
  return {
    // Without ":line:col": listings at once on a cold transform cache can print compiled-code
    // positions (see scripts/e2e-sharding.test.mjs).
    tests: stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('['))
      .map((line) =>
        line.replace(/^(\[[^\]]+\] › [^ ]+?):\d+:\d+ › /, '$1 › '),
      ),
    plan: stderr.split('\n').find((line) => line.startsWith('time-shard ')),
  };
}
const fileOf = (line) =>
  /^\[([^\]]+)\] › (\S+) › /.exec(line).slice(1).join('|');
const digestOf = (plan) => /plan ([0-9a-f]{12})/.exec(plan ?? '')?.[1];

test('the @alone text check agrees with Playwright', async () => {
  const { tests } = await list([], { E2E_ALONE: '1' });
  const withAlone = new Set(tests.map((line) => fileOf(line).split('|')[1]));
  const byText = allSpecs()
    .filter((file) => hasAlone(readText(file)))
    .map((file) => basename(file));
  assert.deepEqual([...withAlone].sort(), byText.sort());
});

test('suite entries: each test’s 5 repeats in one entry, a serial file whole, nothing lost', async () => {
  const files = ['you-collect', 'studio-page', 'studio-templates-editor'].map(
    spec,
  );
  const whole = await list([...files, '--repeat-each=5']);
  const shards = await Promise.all(
    [1, 2, 3].map((i) => list([...files, '--repeat-each=5', `--shard=${i}/3`])),
  );
  assert.equal(new Set(shards.map((s) => digestOf(s.plan))).size, 1);
  assert.deepEqual(
    shards.flatMap((s) => s.tests).sort(),
    [...whole.tests].sort(),
  );
  const where = new Map();
  shards.forEach((shard, i) =>
    shard.tests.forEach((line) => {
      if (!where.has(line)) where.set(line, { shards: new Set(), count: 0 });
      where.get(line).shards.add(i);
      where.get(line).count += 1;
    }),
  );
  for (const [line, { shards: inShards, count }] of where) {
    assert.equal(count, 5, line);
    assert.equal(inShards.size, 1, `${line} is in two entries`);
  }
  const studioPage = new Map();
  for (const [line, { shards: inShards }] of where)
    if (line.includes('studio-page.spec.ts')) {
      const key = fileOf(line);
      if (!studioPage.has(key)) studioPage.set(key, new Set());
      for (const i of inShards) studioPage.get(key).add(i);
    }
  assert.ok(studioPage.size > 0);
  for (const [key, inShards] of studioPage) assert.equal(inShards.size, 1, key);
});

test('alone entries: whole files, every @alone test 5 times', async () => {
  const files = allSpecs().filter((file) => hasAlone(readText(file)));
  const env = { E2E_ALONE: '1' };
  const whole = await list([...files, '--repeat-each=5'], env);
  const shards = await Promise.all(
    [1, 2].map((i) =>
      list([...files, '--repeat-each=5', `--shard=${i}/2`], env),
    ),
  );
  assert.deepEqual(
    shards.flatMap((s) => s.tests).sort(),
    [...whole.tests].sort(),
  );
  const fileShards = new Map();
  shards.forEach((shard, i) =>
    shard.tests.forEach((line) => {
      const key = fileOf(line);
      if (!fileShards.has(key)) fileShards.set(key, new Set());
      fileShards.get(key).add(i);
    }),
  );
  for (const [key, inShards] of fileShards) assert.equal(inShards.size, 1, key);
});

test('CI runs each burn-in entry as its share of the suite or of the @alone tests', () => {
  const shard = job('e2e-burn-in-shard');
  assert.match(shard, /needs: \[changes, e2e-burn-in-plan\]/);
  assert.match(shard, /needs\.e2e-burn-in-plan\.outputs\.count != '0'/);
  assert.match(
    shard,
    /\n {8}shard: \$\{\{ fromJSON\(needs\.e2e-burn-in-plan\.outputs\.shards\) \}\}\n/,
  );
  assert.match(shard, /fail-fast: false/);
  // Numbered entries are a share of the suite; alone-N entries a share of the @alone tests
  // (scripts/run-e2e.mjs runs only that stage for --alone --shard). Both run every changed file:
  // the projects choose the tests.
  assert.match(
    shard,
    /alone-\*\) pnpm test:e2e --alone "\$\{files\[@\]\}" --repeat-each=5 --retries=0 --shard="\$\{SHARD#alone-\}\/\$ALONE_SHARDS"/,
  );
  assert.match(
    shard,
    /\*\) +pnpm test:e2e "\$\{files\[@\]\}" --repeat-each=5 --retries=0 --shard="\$SHARD\/\$SUITE_SHARDS"/,
  );
  assert.match(
    shard,
    /SUITE_SHARDS: \$\{\{ needs\.e2e-burn-in-plan\.outputs\.suite_shards \}\}/,
  );
  assert.match(
    shard,
    /ALONE_SHARDS: \$\{\{ needs\.e2e-burn-in-plan\.outputs\.alone_shards \}\}/,
  );
  assert.doesNotMatch(shard, /--reporter|--last-failed/);
  assert.match(
    shard,
    /name: e2e-burn-in-png-diagnostics-\$\{\{ matrix\.shard \}\}/,
  );
  assert.match(
    shard,
    /- name: [^\n]*\n\s+if: \$\{\{ !cancelled\(\) \}\}\n\s+uses: actions\/upload-artifact@v4\n\s+with:\n\s+name: e2e-burn-in-ledger-\$\{\{ matrix\.shard \}\}\n\s+path: e2e-ledger\/\n/,
  );
  const minutes = Number(/timeout-minutes: (\d+)/.exec(shard)?.[1]);
  assert.ok(minutes > 0 && minutes <= 40, `shard timeout ${minutes}`);

  const plan = job('e2e-burn-in-plan');
  for (const output of ['count', 'shards', 'suite_shards', 'alone_shards'])
    assert.match(
      plan,
      new RegExp(
        `${output}: \\$\\{\\{ steps\\.plan\\.outputs\\.${output} \\}\\}`,
      ),
    );
  // A burn-in entry's turbo cache exists only inside its pull request; the e2e jobs' is shared.
  const setup = readFileSync(
    join(root, '.github/actions/e2e-setup/action.yml'),
    'utf8',
  );
  assert.match(
    setup,
    /restore-keys: \|\n\s+turbo-\$\{\{ github\.job \}\}-\n\s+turbo-e2e-\n/,
  );
});

test('CI keeps one e2e-burn-in result that fails when any entry did', () => {
  const result = job('e2e-burn-in');
  assert.match(
    result,
    /needs: \[changes, e2e-burn-in-plan, e2e-burn-in-shard\]/,
  );
  assert.match(result, /!cancelled\(\)/);
  assert.match(result, /PLAN: \$\{\{ needs\.e2e-burn-in-plan\.result \}\}/);
  assert.match(result, /SHARDS: \$\{\{ needs\.e2e-burn-in-shard\.result \}\}/);
  assert.match(job('record-tested-tree'), /needs:[\s\S]*\be2e-burn-in\b/);
});

test('CI passes the base ref to the plan, and e2e-burn-in passes with 0 shards', () => {
  assert.match(
    job('e2e-burn-in-plan'),
    /BASE_REF: \$\{\{ github\.base_ref \}\}\n\s+run: node scripts\/ci-burn-in\.mjs plan/,
  );
  // 0 shards (skipped or no spec): the aggregate exits 0 before looking at the shard result.
  assert.match(job('e2e-burn-in'), /if \[ "\$COUNT" = 0 \]; then exit 0; fi/);
});

// A spec whose edit is only comments or whitespace runs exactly as before, so burning it in five
// times proves nothing (draft #393 changed only comments in three specs and planned about 2,890
// test-seconds). `ci-burn-in.mjs changed` drops such files; anything it is unsure of is burnt in.

/** A throwaway repository with `files` committed as the base; returns a git runner and the base. */
function fixtureRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'burn-in-diff-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'ci@example.com');
  git('config', 'user.name', 'CI');
  git('config', 'commit.gpgsign', 'false');
  const write = (name, text) => {
    execFileSync('mkdir', ['-p', dirname(join(dir, name))]);
    writeFileSync(join(dir, name), text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  const commit = () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
  };
  return { dir, git, base, write, commit };
}

const BASE_SPEC = `import { expect, test } from '@playwright/test';

// The page greets a visitor.
test('greets', async ({ page }) => {
  /**
   * Opens the page.
   */
  await page.goto('/');
  await expect(page.getByText('Hello  there')).toBeVisible(); // two spaces on purpose
  await expect(page.locator('main')).toHaveText(/Last 24 hours: \\d+ sent/);
  const note = \`
  * a line in a template
  // not a comment either\`;
  expect(note).toContain('template');
});
`;

const editions = {
  comment: BASE_SPEC.replace(
    '// The page greets a visitor.',
    '// The page greets a visitor, signed out.\n// A second line of comment.',
  ).replace('* Opens the page.', '* Opens the home page.'),
  whitespace: BASE_SPEC.replace(
    "await page.goto('/');",
    "await page.goto(\n    '/'\n  );",
  ).replace("test('greets', async", "test('greets',   async"),
  code: BASE_SPEC.replace("page.goto('/')", "page.goto('/about')"),
  mixed: BASE_SPEC.replace(
    '// The page greets a visitor.',
    '// The page greets a visitor on /about.',
  ).replace("page.goto('/')", "page.goto('/about')"),
  // Whitespace inside a string, a regex or a template is part of what the test checks.
  stringSpace: BASE_SPEC.replace("'Hello  there'", "'Hello there'"),
  regexSpace: BASE_SPEC.replace('hours: \\d+', 'hours:  \\d+'),
  templateLine: BASE_SPEC.replace(
    '  * a line in a template',
    '  * a changed line in a template',
  ),
  templateComment: BASE_SPEC.replace(
    '  // not a comment either',
    '  // still not a comment',
  ),
  // A comment added after code on the same line: a comment, but not a comment line; burnt in.
  trailing: BASE_SPEC.replace(
    "expect(note).toContain('template');",
    "expect(note).toContain('template'); // checks the template",
  ),
};

test('comment and whitespace edits are told from code edits, by tokens outside literals', () => {
  assert.deepEqual(codeTokens(editions.comment), codeTokens(BASE_SPEC));
  assert.deepEqual(codeTokens(editions.whitespace), codeTokens(BASE_SPEC));
  for (const name of [
    'code',
    'mixed',
    'stringSpace',
    'regexSpace',
    'templateLine',
    'templateComment',
  ])
    assert.notDeepEqual(
      codeTokens(editions[name]),
      codeTokens(BASE_SPEC),
      name,
    );
  // `//` in a string or a template, and a `/` that divides, are not comments.
  assert.deepEqual(codeTokens("const a = '//x'; // y"), [
    'const',
    'a',
    '=',
    "'//x'",
    ';',
  ]);
  assert.deepEqual(codeTokens('const r = a / b / c;'), [
    'const',
    'r',
    '=',
    'a',
    '/',
    'b',
    '/',
    'c',
    ';',
  ]);
  assert.deepEqual(codeTokens('x(/a\\/\\/b/, `${1 + /* c */ 2}`)'), [
    'x',
    '(',
    '/a\\/\\/b/',
    ',',
    '`${',
    '1',
    '+',
    '2',
    '}`',
    ')',
  ]);
  // TypeScript's non-null `!` before a division is not the start of a regex.
  assert.deepEqual(codeTokens('a! / 255 / b'), [
    'a',
    '!',
    '/',
    '255',
    '/',
    'b',
  ]);
  assert.deepEqual(codeTokens('if (!/x/.test(s)) f()').slice(0, 4), [
    'if',
    '(',
    '!',
    '/x/',
  ]);
  // Every e2e file reads to the end: none is left unsure (each would be burnt in for any edit).
  for (const file of globSync('tests/e2e/**/*.ts', { cwd: root }))
    assert.ok(codeTokens(readText(file)), file);
  // An unterminated string, template, regex or comment: unsure, so no tokens to compare.
  for (const broken of ["const a = 'x", 'const t = `x', '/* open', 'x(/ab'])
    assert.equal(codeTokens(broken), null, broken);
});

test('changed specs: comment-only and whitespace-only edits skip the burn-in; code, mixed, new and renamed files are burnt in', () => {
  const names = Object.fromEntries(
    [
      'comment',
      'whitespace',
      'code',
      'mixed',
      'stringSpace',
      'regexSpace',
      'templateLine',
      'templateComment',
      'trailing',
      'renamed',
    ].map((name) => [name, `tests/e2e/${name}.spec.ts`]),
  );
  const repo = fixtureRepo(
    Object.fromEntries(Object.values(names).map((file) => [file, BASE_SPEC])),
  );
  for (const [name, text] of Object.entries(editions))
    repo.write(names[name], text);
  repo.write('tests/e2e/new.spec.ts', BASE_SPEC);
  execFileSync('mkdir', ['-p', join(repo.dir, 'tests/e2e/moved')]);
  repo.git('mv', names.renamed, 'tests/e2e/moved/renamed.spec.ts');
  repo.commit();
  const run = (...args) =>
    execFileSync('git', args, { cwd: repo.dir, encoding: 'utf8' });
  const specs = repo
    .git(
      'diff',
      '--name-only',
      '--diff-filter=AMR',
      repo.base,
      'HEAD',
      '--',
      'tests/e2e/*.spec.ts',
    )
    .trim()
    .split('\n');
  const { burn, skipped } = changedSpecs({ base: repo.base, specs, git: run });
  assert.deepEqual(skipped.sort(), [names.comment, names.whitespace].sort());
  assert.deepEqual(
    burn.sort(),
    [
      names.code,
      names.mixed,
      names.stringSpace,
      names.regexSpace,
      names.templateLine,
      names.templateComment,
      names.trailing,
      'tests/e2e/moved/renamed.spec.ts',
      'tests/e2e/new.spec.ts',
    ].sort(),
  );
  assert.equal(burn.length + skipped.length, specs.length);
});

test('a spec git cannot compare is burnt in', () => {
  const repo = fixtureRepo({ 'tests/e2e/a.spec.ts': BASE_SPEC });
  const failing = () => {
    throw new Error('git broke');
  };
  assert.deepEqual(
    changedSpecs({
      base: repo.base,
      specs: ['tests/e2e/a.spec.ts'],
      git: failing,
    }),
    { burn: ['tests/e2e/a.spec.ts'], skipped: [] },
  );
  // An unknown base commit, too.
  const run = (...args) =>
    execFileSync('git', args, {
      cwd: repo.dir,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  assert.deepEqual(
    changedSpecs({
      base: 'f'.repeat(40),
      specs: ['tests/e2e/a.spec.ts'],
      git: run,
    }).burn,
    ['tests/e2e/a.spec.ts'],
  );
});

test('the CLI prints the specs to burn in and names the skipped ones in the summary', () => {
  const repo = fixtureRepo({
    'tests/e2e/a.spec.ts': BASE_SPEC,
    'tests/e2e/b.spec.ts': BASE_SPEC,
  });
  repo.write('tests/e2e/a.spec.ts', editions.comment);
  repo.write('tests/e2e/b.spec.ts', editions.code);
  repo.commit();
  const dir = mkdtempSync(join(tmpdir(), 'burn-in-changed-'));
  const summary = join(dir, 'summary');
  const out = execFileSync(
    'node',
    [join(root, 'scripts/ci-burn-in.mjs'), 'changed'],
    {
      cwd: repo.dir,
      env: {
        ...process.env,
        BASE: repo.base,
        SPECS: 'tests/e2e/a.spec.ts tests/e2e/b.spec.ts ',
        GITHUB_STEP_SUMMARY: summary,
      },
      encoding: 'utf8',
    },
  );
  assert.equal(out, 'tests/e2e/b.spec.ts\n');
  assert.match(
    readFileSync(summary, 'utf8'),
    /Not burnt in \(only comments or whitespace changed\): tests\/e2e\/a\.spec\.ts/,
  );
  // Nothing changed at all: nothing printed, and the plan then plans 0 entries.
  assert.equal(
    execFileSync('node', [join(root, 'scripts/ci-burn-in.mjs'), 'changed'], {
      cwd: repo.dir,
      env: { ...process.env, BASE: repo.base, SPECS: '' },
      encoding: 'utf8',
    }),
    '',
  );
});

test('CI drops comment-only spec edits before planning, and still burns in every other changed spec', () => {
  const plan = job('e2e-burn-in-plan');
  assert.match(
    plan,
    /git diff --name-only --diff-filter=AMR "\$base" HEAD -- 'tests\/e2e\/\*\.spec\.ts'/,
  );
  assert.match(
    plan,
    /specs=\$\(BASE="\$base" SPECS="\$specs" node scripts\/ci-burn-in\.mjs changed \| tr '\\n' ' '\)/,
  );
  // The filter runs before the files output is written, so the plan and every entry see the same list.
  assert.ok(
    plan.indexOf('ci-burn-in.mjs changed') <
      plan.indexOf('echo "files=$specs"'),
  );
});

test('a release branch into dev is release/* into dev, and nothing else', () => {
  assert.equal(isReleaseIntoDev('release/dashboard-poster', 'dev'), true);
  assert.equal(isReleaseIntoDev('release/x/y', 'dev'), true);
  for (const [head, base] of [
    ['release/dashboard-poster', 'main'],
    ['release/dashboard-poster', ''],
    ['release', 'dev'],
    ['release-x', 'dev'],
    ['feat/release/x', 'dev'],
    ['feat/x', 'dev'],
    ['dev', 'main'],
    ['', ''],
    [undefined, undefined],
  ])
    assert.equal(isReleaseIntoDev(head, base), false, `${head} -> ${base}`);
});

/**
 * A release branch as #486 is built: pull requests merged in with merge commits (already burnt in
 * on their own), plus the release branch's own commits. Returns the repo, the release head and a
 * synthetic merge of it into main, as actions/checkout gives a pull_request run.
 */
function releaseRepo() {
  const files = Object.fromEntries(
    ['merged', 'own', 'both', 'deleted', 'mergedLate'].map((n) => [
      n,
      `tests/e2e/${n}.spec.ts`,
    ]),
  );
  const repo = fixtureRepo({
    [files.merged]: BASE_SPEC,
    [files.own]: BASE_SPEC,
    [files.both]: BASE_SPEC,
    [files.deleted]: BASE_SPEC,
    [files.mergedLate]: BASE_SPEC,
  });
  const g = repo.git;
  // A feature PR, merged into the release branch with a merge commit.
  g('checkout', '-q', '-b', 'feat/a', repo.base);
  repo.write(files.merged, editions.code);
  repo.write(files.both, editions.code);
  repo.write('tests/e2e/added.spec.ts', BASE_SPEC);
  repo.commit();
  g('checkout', '-q', '-b', 'release/x', repo.base);
  g('merge', '-q', '--no-ff', '-m', 'Merge feat/a', 'feat/a');
  // The release branch's own fixes: one new spec edit, one on top of a merged spec, a deletion.
  repo.write(files.own, editions.code);
  repo.write(files.both, editions.mixed);
  g('rm', '-q', files.deleted);
  repo.commit();
  // A local-only batch branch merged in later, also with a merge commit.
  g('checkout', '-q', '-b', 'fix/batch', 'release/x');
  repo.write(files.mergedLate, editions.stringSpace);
  repo.commit();
  g('checkout', '-q', 'release/x');
  g('merge', '-q', '--no-ff', '-m', 'Merge fix/batch', 'fix/batch');
  const head = g('rev-parse', 'HEAD').trim();
  // main moves on, then CI's synthetic merge commit (main first, the PR head second).
  g('checkout', '-q', 'main');
  repo.write('README.md', 'dev moved on\n');
  repo.commit();
  const baseTip = g('rev-parse', 'HEAD').trim();
  g('checkout', '-q', '--detach', 'main');
  g('merge', '-q', '--no-ff', '-m', 'Merge head into base', head);
  const specs = g(
    'diff',
    '--name-only',
    '--diff-filter=AMR',
    repo.base,
    'HEAD',
    '--',
    'tests/e2e/*.spec.ts',
  )
    .trim()
    .split('\n');
  return { repo, files, head, baseTip, specs };
}

test('a release branch burns in only the specs its own non-merge commits changed', () => {
  const { repo, files, head, specs } = releaseRepo();
  assert.deepEqual(
    specs.sort(),
    [
      'tests/e2e/added.spec.ts',
      files.both,
      files.merged,
      files.mergedLate,
      files.own,
    ].sort(),
  );
  const run = (...args) =>
    execFileSync('git', args, {
      cwd: repo.dir,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  const { burn, skipped } = releaseOwnSpecs({
    base: repo.base,
    head,
    specs,
    git: run,
  });
  assert.deepEqual(burn.sort(), [files.both, files.own].sort());
  assert.deepEqual(
    skipped.sort(),
    ['tests/e2e/added.spec.ts', files.merged, files.mergedLate].sort(),
  );
  // git failing, or an unknown head: unsure, so every spec is burnt in.
  const failing = () => {
    throw new Error('git broke');
  };
  assert.deepEqual(
    releaseOwnSpecs({ base: repo.base, head, specs, git: failing }),
    { burn: specs, skipped: [] },
  );
  assert.deepEqual(
    releaseOwnSpecs({ base: repo.base, head: 'f'.repeat(40), specs, git: run }),
    { burn: specs, skipped: [] },
  );
});

test('the CLI narrows a release branch into dev to its own commits; every other PR is unchanged', () => {
  const { repo, files, head, specs } = releaseRepo();
  const changed = (env) => {
    const dir = mkdtempSync(join(tmpdir(), 'burn-in-release-'));
    const summary = join(dir, 'summary');
    const clean = { ...process.env };
    for (const key of ['HEAD_REF', 'BASE_REF', 'HEAD_SHA']) delete clean[key];
    const out = execFileSync(
      'node',
      [join(root, 'scripts/ci-burn-in.mjs'), 'changed'],
      {
        cwd: repo.dir,
        env: {
          ...clean,
          BASE: repo.base,
          SPECS: specs.join(' '),
          GITHUB_STEP_SUMMARY: summary,
          ...env,
        },
        encoding: 'utf8',
      },
    );
    let text = '';
    try {
      text = readFileSync(summary, 'utf8');
    } catch {}
    return { out: out.split('\n').filter(Boolean).sort(), summary: text };
  };
  const release = changed({
    HEAD_REF: 'release/x',
    BASE_REF: 'dev',
    HEAD_SHA: head,
  });
  assert.deepEqual(release.out, [files.both, files.own].sort());
  assert.ok(release.summary.includes(RELEASE_MERGED_NOTE), release.summary);
  for (const file of [
    'tests/e2e/added.spec.ts',
    files.merged,
    files.mergedLate,
  ])
    assert.ok(release.summary.includes(file), file);
  // Every other PR: the same list as before this change (here every spec has a code edit).
  for (const env of [
    { HEAD_REF: 'feat/x', BASE_REF: 'dev', HEAD_SHA: head },
    { HEAD_REF: 'release/x', BASE_REF: 'main', HEAD_SHA: head },
    { HEAD_REF: 'release/x', BASE_REF: 'feat/y', HEAD_SHA: head },
    {},
  ]) {
    const other = changed(env);
    assert.deepEqual(other.out, [...specs].sort(), JSON.stringify(env));
    assert.ok(!other.summary.includes(RELEASE_MERGED_NOTE));
  }
  // No head SHA given: the checked-out HEAD (CI's merge commit) has no own commits on its first
  // parent line, so the narrowing would drop everything; unsure, so it burns in every spec.
  assert.deepEqual(
    changed({ HEAD_REF: 'release/x', BASE_REF: 'dev' }).out,
    [...specs].sort(),
  );
});

test('CI passes the head branch, base branch and head commit to the changed-spec filter', () => {
  const plan = job('e2e-burn-in-plan');
  assert.match(plan, /HEAD_REF: \$\{\{ github\.head_ref \}\}/);
  assert.match(plan, /BASE_REF: \$\{\{ github\.base_ref \}\}/);
  assert.match(
    plan,
    /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/,
  );
  // In the specs step, before `changed` runs.
  const specsStep = plan.slice(
    plan.indexOf('- id: specs'),
    plan.indexOf('- id: plan'),
  );
  assert.match(specsStep, /HEAD_SHA:/);
  assert.match(specsStep, /HEAD_REF:/);
});
