import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  globSync,
  mkdtempSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { aloneShards, readAloneCounts } from './ci-alone.mjs';
import { CORE_SPECS, coreShards, readTimings } from './ci-core.mjs';
import {
  NUMBERED_SHARDS,
  SHARED_PATHS,
  STUDIO_PATHS,
  e2eShards,
  studioNeeded,
  touchesStudio,
} from './ci-studio.mjs';

// The Page Studio render property (`e2e (studio)`, about 6.5 runner-minutes) runs only when it can
// find something new: on a pull request or push that changes Studio code, on main and release runs,
// on the staging deploy's run, and nightly on dev with more pages (studio-nightly.yml). The owner
// approved this on 8 Dec 2026 ("work on the bigger wins").

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const nightly = readFileSync(
  join(root, '.github/workflows/studio-nightly.yml'),
  'utf8',
);
const job = (name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    ci,
  )?.[1] ?? '';
const SPEC = 'tests/e2e/studio-styles-random.spec.ts';

/**
 * Every repository file the random-page job's code is built from, by following imports from the
 * spec (and the lab page it opens) through `@/`, `@tipme/contracts` (its source) and relative
 * paths. Packages outside the repository are left out.
 */
function importClosure(entries) {
  const exts = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
  const seen = new Set();
  const stack = entries.map((entry) => resolve(root, entry));
  const resolveFrom = (from, spec) => {
    let base;
    if (spec.startsWith('@/')) base = join(root, 'apps/web/src', spec.slice(2));
    else if (spec === '@tipme/contracts')
      base = join(root, 'packages/contracts/src/index.ts');
    else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else return null;
    // A built file is read from its source: packages/contracts/dist/x.js is src/x.ts.
    base = base.replace(/\/dist\//, '/src/').replace(/\.js$/, '');
    for (const ext of exts) {
      const path = base + ext;
      if (existsSync(path) && statSync(path).isFile()) return path;
    }
    return null;
  };
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(m?[jt]sx?)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(
      /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g,
    )) {
      const found = resolveFrom(file, m[1]);
      if (found) stack.push(found);
    }
  }
  return [...seen].map((file) => relative(root, file)).sort();
}

test('the Studio paths: every Studio-named file the random-page job is built from, and not the editor, other specs or docs', () => {
  const closure = importClosure([
    SPEC,
    'apps/web/src/app/dev/studio-lab/page.tsx',
  ]);
  // The derivation reached the renderer, the lab, the contracts and the generator.
  for (const file of [
    'apps/web/src/components/studio-styles/style-page.tsx',
    'apps/web/src/app/dev/studio-lab/examples.ts',
    'packages/contracts/src/studio-document.ts',
    'packages/contracts/test/support/studio-arbitrary.mjs',
    'packages/contracts/test/support/pbt.mjs',
    'tests/e2e/studio-probes.ts',
  ])
    assert.ok(closure.includes(file), file);
  const studio = closure.filter((file) => /studio/i.test(file));
  assert.ok(studio.length > 40, `${studio.length} Studio files`);
  for (const file of studio) assert.ok(touchesStudio([file]), file);
  // What the job reads besides code: the stylesheets imported by the renderer, the Studio fonts,
  // the counterexamples it replays, and the job's own definition.
  for (const file of [
    'apps/web/src/components/studio-styles/clear.css',
    'packages/contracts/test/fixtures/studio-regressions.json',
    'packages/contracts/test/support/pbt.mjs',
    ...globSync('apps/web/public/fonts/studio/*', { cwd: root }),
    '.github/workflows/ci.yml',
    'scripts/ci-studio.mjs',
  ])
    assert.ok(touchesStudio([file]), file);
  // Every listed path exists, so a moved folder can't leave the filter matching nothing.
  for (const path of STUDIO_PATHS)
    assert.ok(
      globSync(`${path}*`, { cwd: root }).length > 0,
      `${path} matches no file`,
    );
  // The shared pieces the lab renders around a page (SHARED_PATHS: the tip form, the header, money,
  // the report form, the e2e helpers) are not a trigger: their own specs run on every pull
  // request, and the nightly and main runs cover the rest. Nor are the editor, other specs or docs.
  for (const file of [
    'apps/web/src/components/appreciation-form.tsx',
    'apps/web/src/components/money.tsx',
    'apps/web/src/app/globals.css',
    'apps/web/src/app/dashboard/studio/page.tsx',
    'tests/e2e/helpers.ts',
    'tests/e2e/studio-page.spec.ts',
    'packages/contracts/src/money.ts',
    'docs/runbooks/ci-shard-timings.md',
  ])
    assert.equal(touchesStudio([file]), false, file);
  assert.equal(touchesStudio([]), false);
});

/**
 * The repository files the random-page job runs, followed import by import from `entries` and
 * stopping at `stops`. A name taken from `@tipme/contracts` (named, or `contracts.NAME` on the
 * module a spec loads at run time) leads to the contracts file that exports it, not to the whole
 * package; a type-only import leads nowhere (the typecheck covers it).
 */
function runtimeImports(entries, stops) {
  const exts = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];
  const barrel = join(root, 'packages/contracts/src/index.ts');
  const owner = new Map();
  for (const [, name] of readFileSync(barrel, 'utf8').matchAll(
    /export \* from '\.\/([^']+)\.js'/g,
  )) {
    const file = join(root, 'packages/contracts/src', `${name}.ts`);
    const text = readFileSync(file, 'utf8');
    for (const [, exported] of text.matchAll(
      /export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|function\*?|class|type|interface|enum)\s+([\w$]+)/g,
    ))
      owner.set(exported, file);
    for (const [, list] of text.matchAll(/export\s*\{([^}]*)\}/g))
      for (const part of list.split(',')) {
        const exported = part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)
          .pop();
        if (exported) owner.set(exported, file);
      }
  }
  const named = (from, names) =>
    names.map((name) => {
      const file = owner.get(name);
      assert.ok(
        file,
        `${name} (${relative(root, from)}) has no contracts file`,
      );
      return file;
    });
  const resolveFrom = (from, spec) => {
    let base;
    if (spec.startsWith('@/')) base = join(root, 'apps/web/src', spec.slice(2));
    else if (spec === '@tipme/contracts') return barrel;
    else if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else return null;
    base = base.replace(/\/dist\//, '/src/').replace(/\.js$/, '');
    for (const ext of exts) {
      const path = base + ext;
      if (existsSync(path) && statSync(path).isFile()) return path;
    }
    return null;
  };
  const importsOf = (file) => {
    if (!/\.(m?[jt]sx?)$/.test(file)) return [];
    const text = readFileSync(file, 'utf8');
    const found = [];
    for (const m of text.matchAll(
      /import\s+(type\s+)?([^'"]*?)\s*from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|export\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    )) {
      const [, typeOnly, clause, fromSpec, dynamicSpec, bareSpec, reSpec] = m;
      if (typeOnly) continue;
      const target = resolveFrom(
        file,
        fromSpec ?? dynamicSpec ?? bareSpec ?? reSpec,
      );
      if (!target) continue;
      if (target !== barrel) found.push(target);
      else if (fromSpec)
        found.push(
          ...named(
            file,
            (/\{([^}]*)\}/.exec(clause)?.[1] ?? '')
              .split(',')
              .map((part) => part.trim())
              .filter((part) => part && !part.startsWith('type '))
              .map((part) => part.split(/\s+as\s+/)[0]),
          ),
        );
      else
        found.push(
          ...named(
            file,
            [...text.matchAll(/\bcontracts\.([\w$]+)/g)].map(([, n]) => n),
          ),
        );
    }
    return found;
  };
  const seen = new Set();
  const stack = entries.map((entry) => resolve(root, entry));
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!stops.includes(relative(root, file))) stack.push(...importsOf(file));
  }
  return [...seen].map((file) => relative(root, file)).sort();
}

test('the Studio paths: everything the random pages run, import by import, except the named shared pieces', () => {
  const runs = runtimeImports(
    [SPEC, 'apps/web/src/app/dev/studio-lab/page.tsx'],
    SHARED_PATHS,
  );
  // It follows the generator into what it imports (the link limit), the Classic style into its
  // markup, and the lab into the pieces it renders.
  for (const file of [
    'packages/contracts/test/support/studio-arbitrary.mjs',
    'packages/contracts/src/social-links.ts',
    'packages/contracts/src/template-copy.ts',
    'packages/contracts/src/tip-pill.ts',
    'apps/web/src/components/studio-styles/classic.tsx',
    'apps/web/src/components/profile/standard-profile.tsx',
    'apps/web/src/components/studio-styles/parts.tsx',
    'apps/web/src/components/profile/link-badge.tsx',
    'apps/web/src/lib/own-cover.ts',
    'apps/web/src/components/profile/cover.tsx',
    'apps/web/src/components/profile/recipient-card.tsx',
  ])
    assert.ok(runs.includes(file), file);
  // A name from @tipme/contracts reaches its own file, not the whole package.
  assert.equal(runs.includes('packages/contracts/src/index.ts'), false);
  assert.equal(runs.includes('packages/contracts/src/checkout.ts'), false);
  const missed = runs.filter(
    (file) => !SHARED_PATHS.includes(file) && !touchesStudio([file]),
  );
  assert.deepEqual(missed, [], 'the random pages run these, and they skip it');
  // Each shared piece is one the lab really renders, and none of them is a trigger.
  for (const file of SHARED_PATHS) {
    assert.ok(runs.includes(file), `${file} is not on the random pages`);
    assert.equal(touchesStudio([file]), false, file);
  }
});

test('who runs the random pages: Studio changes, main, release PRs and every other run', () => {
  const studioFile = ['apps/web/src/components/studio-styles/clear.css'];
  const other = ['apps/web/src/components/money.tsx', 'docs/x.md'];
  const pr = (files, baseRef = 'dev') => ({
    event: 'pull_request',
    ref: 'refs/pull/9/merge',
    baseRef,
    files,
  });
  assert.equal(studioNeeded(pr(studioFile)), true);
  assert.equal(studioNeeded(pr(other)), false);
  assert.equal(studioNeeded(pr([...other, ...studioFile])), true);
  // A release PR into main, and a push to main: as today.
  assert.equal(studioNeeded(pr(other, 'main')), true);
  assert.equal(
    studioNeeded({ event: 'push', ref: 'refs/heads/main', files: other }),
    true,
  );
  // A push to dev that is not reused: by what it changed.
  assert.equal(
    studioNeeded({ event: 'push', ref: 'refs/heads/dev', files: other }),
    false,
  );
  assert.equal(
    studioNeeded({ event: 'push', ref: 'refs/heads/dev', files: studioFile }),
    true,
  );
  // Unknown changes (the list could not be read, or was cut off) run it.
  assert.equal(studioNeeded(pr(null)), true);
  assert.equal(
    studioNeeded({ event: 'push', ref: 'refs/heads/dev', files: null }),
    true,
  );
  // The staging deploy's own run (workflow_call from a dispatch) and anything else: as today.
  for (const event of ['workflow_dispatch', 'workflow_call', 'schedule', ''])
    assert.equal(
      studioNeeded({ event, ref: 'refs/heads/dev', files: other }),
      true,
      event,
    );
});

test('the e2e matrix: ten numbered shards and the @alone jobs always, studio only when needed', () => {
  assert.deepEqual(NUMBERED_SHARDS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(e2eShards(false), [...NUMBERED_SHARDS, 'alone-1']);
  assert.deepEqual(e2eShards(true), [...NUMBERED_SHARDS, 'alone-1', 'studio']);
  assert.deepEqual(e2eShards(false, 3), [
    ...NUMBERED_SHARDS,
    'alone-1',
    'alone-2',
    'alone-3',
  ]);
  assert.deepEqual(e2eShards(true, 2), [
    ...NUMBERED_SHARDS,
    'alone-1',
    'alone-2',
    'studio',
  ]);
});

/** Runs `ci-studio.mjs decide` as the changes job does, with `gh` answered by a stub. */
function decide(env, ghAnswers = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-studio-'));
  const out = join(dir, 'output');
  const bin = join(dir, 'bin');
  execFileSync('mkdir', ['-p', bin]);
  // A stub gh: prints the canned answer for its API path, or fails when there is none.
  const stub = `#!/usr/bin/env node
const answers = ${JSON.stringify(ghAnswers)};
const path = process.argv[3];
if (!(path in answers)) { console.error('no answer for ' + path); process.exit(1); }
process.stdout.write(answers[path]);
`;
  execFileSync('sh', [
    '-c',
    `cat > "${bin}/gh" <<'EOF'\n${stub}\nEOF\nchmod +x "${bin}/gh"`,
  ]);
  const log = execFileSync(
    'node',
    [join(root, 'scripts/ci-studio.mjs'), 'decide'],
    {
      cwd: root,
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_OUTPUT: out,
        GITHUB_REPOSITORY: 'o/r',
        ...env,
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return { out: readFileSync(out, 'utf8'), log };
}

// The @alone jobs for this tree (scripts/ci-alone.mjs), as the script plans them.
const aloneCount = aloneShards({
  counts: readAloneCounts(join(root, 'tests/e2e')),
  timings: JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  ),
}).shards;
const aloneList = Array.from(
  { length: aloneCount },
  (_, i) => `"alone-${i + 1}"`,
).join(',');
/**
 * What `decide` writes: on the way into main the whole suite, anywhere else the core tests and the
 * changed specs (scripts/ci-core.mjs).
 */
function wrote(studio, { full = false, extra = [] } = {}) {
  const files = [...CORE_SPECS, ...extra];
  const shards = coreShards(files, readTimings());
  const core = Array.from({ length: shards }, (_, i) => `"core-${i + 1}"`);
  const matrix = full
    ? ['1,2,3,4,5,6,7,8,9,10', aloneList]
    : [...core, '"core-alone"'];
  if (studio) matrix.push('"studio"');
  return (
    `full=${full}\nstudio=${studio}\nalone_shards=${aloneCount}\n` +
    `core_shards=${shards}\ncore_files=${files.join(' ')}\n` +
    `e2e_shards=[${matrix.join(',')}]\n`
  );
}

test('the CLI reads a pull request’s files, or a push’s, and writes the matrix', () => {
  const pr = {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_REF: 'refs/pull/7/merge',
    GITHUB_BASE_REF: 'dev',
    PR: '7',
  };
  const prFiles = 'repos/o/r/pulls/7/files';
  assert.equal(
    decide(pr, { [prFiles]: 'apps/web/src/components/money.tsx\n' }).out,
    wrote(false),
  );
  assert.equal(
    decide(pr, {
      [prFiles]:
        'apps/web/src/components/money.tsx\npackages/contracts/src/studio-styles.ts\n',
    }).out,
    wrote(true),
  );
  // A browser test it changes runs with the core ones; one it deletes can't.
  assert.equal(
    decide(pr, {
      [prFiles]: 'tests/e2e/qr.spec.ts\ntests/e2e/no-longer-here.spec.ts\n',
    }).out,
    wrote(false, { extra: ['tests/e2e/qr.spec.ts'] }),
  );
  // Into main: everything, without asking.
  assert.equal(
    decide({ ...pr, GITHUB_BASE_REF: 'main' }, {}).out,
    wrote(true, { full: true }),
  );
  // gh failing: run it.
  assert.equal(decide(pr, {}).out, wrote(true));

  const push = {
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/heads/dev',
    BEFORE: 'a'.repeat(40),
    GITHUB_SHA: 'b'.repeat(40),
  };
  const compare = `repos/o/r/compare/${'a'.repeat(40)}...${'b'.repeat(40)}`;
  assert.equal(decide(push, { [compare]: 'docs/x.md\n' }).out, wrote(false));
  // The compare API lists at most 300 files: a list that long may be cut off, so run it.
  const many = Array.from({ length: 300 }, (_, i) => `docs/${i}.md`).join('\n');
  assert.equal(decide(push, { [compare]: many }).out, wrote(true));
  // A new branch (before is all zeros) has nothing to compare with.
  assert.equal(
    decide({ ...push, BEFORE: '0'.repeat(40) }, {}).out,
    wrote(true),
  );
  // main: as today, without asking.
  assert.equal(
    decide({ ...push, GITHUB_REF: 'refs/heads/main' }, {}).out,
    wrote(true, { full: true }),
  );
});

test('CI deals the e2e matrix from the changes job, and records a tested tree only when every included entry passed', () => {
  const changes = job('changes');
  assert.match(
    changes,
    /e2e_shards: \$\{\{ steps\.studio\.outputs\.e2e_shards \}\}/,
  );
  assert.match(
    changes,
    /- id: studio\n[\s\S]*run: node scripts\/ci-studio\.mjs decide/,
  );
  // How many @alone jobs the matrix holds, for each job's --shard=k/N.
  assert.match(
    changes,
    /alone_shards: \$\{\{ steps\.studio\.outputs\.alone_shards \}\}/,
  );
  // The script needs the repository on every event, not only on a push.
  assert.doesNotMatch(
    changes,
    /- uses: actions\/checkout@v5\n\s+if: github\.event_name == 'push'/,
  );
  for (const [name, value] of [
    ['PR', 'github.event.pull_request.number'],
    ['BEFORE', 'github.event.before'],
    ['GITHUB_BASE_REF', 'github.base_ref'],
  ])
    assert.match(
      changes,
      new RegExp(`${name}: \\$\\{\\{ ${value.replace(/\./g, '\\.')} \\}\\}`),
    );
  const e2e = job('e2e');
  assert.match(
    e2e,
    /\n {8}shard: \$\{\{ fromJSON\(needs\.changes\.outputs\.e2e_shards\) \}\}\n/,
  );
  // The studio entry is one entry of the e2e job, so needs.e2e.result is 'success' only when every
  // entry that ran passed: a Studio change can't record a tree (and merge on reuse) untested, and a
  // run without it records as before (scripts/ci-reuse.test.mjs evaluates that condition).
  assert.doesNotMatch(ci, /\n {2}e2e-studio:\n/);
  assert.match(job('record-tested-tree'), /needs\.e2e\.result == 'success'/);
});

test('the nightly run: dev, more pages, the same seed rule', () => {
  assert.match(
    nightly,
    /\n {2}schedule:\n(?: {4}#[^\n]*\n)* {4}- cron: '[^']+'\n/,
  );
  assert.match(nightly, /\n {2}workflow_dispatch:\n/);
  assert.match(nightly, /uses: actions\/checkout@v5\n\s+with:\n\s+ref: dev\n/);
  assert.match(nightly, /uses: \.\/\.github\/actions\/e2e-setup/);
  assert.match(
    nightly,
    /pnpm test:e2e tests\/e2e\/studio-styles-random\.spec\.ts --grep @studio-lab/,
  );
  const runs = Number(/STUDIO_RENDER_RUNS: '(\d+)'/.exec(nightly)?.[1]);
  assert.ok(runs >= 4 * 150, `nightly runs ${runs}`);
  // The time cap grows with the count (about 2 s a page), and fits the job.
  const cap = Number(/STUDIO_RENDER_LIMIT_MS: '(\d+)'/.exec(nightly)?.[1]);
  assert.ok(cap >= runs * 2000, `cap ${cap} for ${runs} pages`);
  const minutes = Number(/timeout-minutes: (\d+)/.exec(nightly)?.[1]);
  assert.ok(minutes * 60_000 >= cap + 15 * 60_000, `job ${minutes} min`);
  // Seeded from the commit it tests (dev's), as every CI run is from its own: a schedule's
  // GITHUB_SHA is main's.
  assert.match(
    nightly,
    /STUDIO_PBT_SHA: \$\{\{ steps\.commit\.outputs\.sha \}\}/,
  );
  const pbt = readFileSync(
    join(root, 'packages/contracts/test/support/pbt.mjs'),
    'utf8',
  );
  assert.match(
    pbt,
    /process\.env\.STUDIO_PBT_SHA \|\| process\.env\.GITHUB_SHA/,
  );
  assert.match(nightly, /permissions:\n {2}contents: read\n/);
});
