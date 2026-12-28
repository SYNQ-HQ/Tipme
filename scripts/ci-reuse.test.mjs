import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  candidateHeads,
  commitTree,
  recordOf,
  testedTree,
  TESTED_CONTEXT,
} from './ci-reuse.mjs';
import { e2eShards, studioNeeded } from './ci-studio.mjs';

// When a merge into dev or main can reuse a pull request's green run: only if a PR run that
// passed every job recorded exactly this file tree on one of the merged commits.

const TREE = 'a'.repeat(40);
const status = (state, description, context = TESTED_CONTEXT) => ({
  state,
  description,
  context,
});

test('commitTree requests only the tree sha', () => {
  const calls = [];
  assert.equal(
    commitTree('o/r', TREE, (path, query) => {
      calls.push([path, query]);
      return TREE;
    }),
    TREE,
  );
  assert.deepEqual(calls, [[`repos/o/r/commits/${TREE}`, '.commit.tree.sha']]);
});

test('the newest tested-tree status, success, for exactly this tree: reuse', () => {
  assert.equal(testedTree(TREE, [status('success', `tree ${TREE}`)]), true);
});

test('a different tree, another context, or a failure never counts', () => {
  assert.equal(
    testedTree(TREE, [status('success', `tree ${'b'.repeat(40)}`)]),
    false,
  );
  assert.equal(
    testedTree(TREE, [status('success', `tree ${TREE}`, 'ci/other')]),
    false,
  );
  assert.equal(testedTree(TREE, [status('failure', `tree ${TREE}`)]), false);
  assert.equal(testedTree(TREE, []), false);
});

test('only the newest status for the context counts (the API lists newest first)', () => {
  // A later run on the same commit failed: the earlier success no longer stands.
  assert.equal(
    testedTree(TREE, [
      status('failure', `tree ${TREE}`),
      status('success', `tree ${TREE}`),
    ]),
    false,
  );
  // Other contexts in between don't matter.
  assert.equal(
    testedTree(TREE, [
      status('success', 'x', 'vercel'),
      status('success', `tree ${TREE}`),
    ]),
    true,
  );
});

test('a run without every browser test is good enough for dev, never for main', () => {
  const core = [status('success', recordOf(TREE, false))];
  const all = [status('success', recordOf(TREE, true))];
  assert.equal(testedTree(TREE, core, true), false, 'main, core run');
  assert.equal(testedTree(TREE, core), false, 'unless told otherwise');
  assert.equal(testedTree(TREE, core, false), true, 'dev, core run');
  assert.equal(testedTree(TREE, all, true), true, 'main, full run');
  assert.equal(testedTree(TREE, all, false), true, 'dev, full run');
  // A later core run on the same commit is the newest word on it.
  assert.equal(testedTree(TREE, [...core, ...all], true), false);
  // Only dev takes less, and what a run records comes from what it ran.
  const script = readFileSync('scripts/ci-reuse.mjs', 'utf8');
  assert.match(
    script,
    /const full = process\.env\.GITHUB_REF !== 'refs\/heads\/dev';/,
  );
  assert.match(script, /const full = process\.env\.FULL === 'true';/);
  assert.match(
    jobBody('record-tested-tree'),
    /FULL: \$\{\{ needs\.changes\.outputs\.full \}\}/,
  );
});

test('a malformed tree is never matched', () => {
  assert.equal(testedTree('', [status('success', 'tree ')]), false);
  assert.equal(
    testedTree('not-a-sha', [status('success', 'tree not-a-sha')]),
    false,
  );
});

test('candidate heads: the merged-in parents of a merge commit, plus PR heads for squash merges', () => {
  assert.deepEqual(
    candidateHeads({
      parents: ['base', 'prhead'],
      pullHeads: ['prhead', 'other'],
    }),
    ['prhead', 'other'],
  );
  // A squash or fast-forward commit has one parent: only the PR heads are candidates.
  assert.deepEqual(
    candidateHeads({ parents: ['base'], pullHeads: ['prhead'] }),
    ['prhead'],
  );
  assert.deepEqual(candidateHeads({ parents: ['base'], pullHeads: [] }), []);
});

// record-tested-tree decides whether a merge may skip every test, so its condition is checked
// two ways: by reading it, and by evaluating the condition written in ci.yml over every outcome.

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const jobNames = [
  ...ci.slice(ci.indexOf('\njobs:\n')).matchAll(/^ {2}([a-z0-9-]+):$/gm),
].map((m) => m[1]);
const jobBody = (name) =>
  new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z0-9-]+:\\n|$)`).exec(
    ci,
  )?.[1] ?? '';
/** The `if:` of a job, single-line or folded (`>-`), without `${{ }}`. */
function jobIf(name) {
  const lines = jobBody(name).split('\n');
  const at = lines.findIndex((l) => /^ {4}if:/.test(l));
  if (at < 0) return '';
  let value = lines[at].replace(/^ {4}if:\s*/, '');
  if (/^>-?$/.test(value))
    value = lines
      .slice(at + 1)
      .filter((l, i, all) => all.slice(0, i + 1).every((x) => /^ {6}/.test(x)))
      .map((l) => l.trim())
      .join(' ');
  return value.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
}
const jobNeeds = (name) => {
  const m = /^ {4}needs:\s*\[?([^\]]*?)\]?\n {4}[a-z]/m.exec(jobBody(name));
  return (m?.[1] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

/**
 * Evaluates a job condition the way GitHub does, for the expressions this workflow uses. With no
 * status function GitHub adds `success()`, which is false once any job up the dependency chain
 * was skipped, failed or was cancelled (docs: jobs.<job_id>.needs). Anything else it does not
 * model throws, so a condition this test cannot read fails instead of passing.
 */
function evaluate(expression, run) {
  const tokens =
    expression.match(
      /\s+|&&|\|\||==|!=|!|\(|\)|'[^']*'|[a-zA-Z_][\w.-]*(?:\(\))?/g,
    ) ?? [];
  assert.equal(
    tokens.join(''),
    expression,
    'every part of the condition is read',
  );
  const chain = Object.values({ ...run.results, ...run.upstream });
  const status = {
    'success()': !run.cancelled && chain.every((r) => r === 'success'),
    'failure()': chain.includes('failure'),
    'cancelled()': run.cancelled,
    'always()': true,
  };
  let hasStatus = false;
  const js = tokens.map((t) => {
    if (/^\s+$|^(&&|\|\||!|\(|\))$/.test(t)) return t;
    if (t === '==') return '===';
    if (t === '!=') return '!==';
    if (t.startsWith("'")) return JSON.stringify(t.slice(1, -1));
    if (t in status) {
      hasStatus = true;
      return String(status[t]);
    }
    if (t === 'github.event_name') return JSON.stringify(run.event);
    let m = /^needs\.([a-z0-9-]+)\.result$/.exec(t);
    if (m) {
      assert.ok(m[1] in run.results, `${m[1]} is a need`);
      return JSON.stringify(run.results[m[1]]);
    }
    m = /^needs\.([a-z0-9-]+)\.outputs\.([a-z]+)$/.exec(t);
    if (m) return JSON.stringify(run.outputs[m[1]]?.[m[2]] ?? '');
    throw new Error(`not modelled: ${t}`);
  });
  const source = hasStatus
    ? js.join('')
    : `${status['success()']} && (${js.join('')})`;
  return Function(`return (${source});`)();
}

// e2e-burn-in-plan and its shards reach record-tested-tree only through e2e-burn-in, the one
// result that passes when no shard was needed.
const BURN_IN_PARTS = ['e2e-burn-in-plan', 'e2e-burn-in-shard'];

test('record-tested-tree needs every test job, and each one must have passed', () => {
  const needs = jobNeeds('record-tested-tree');
  const expected = jobNames.filter(
    (j) =>
      j !== 'record-tested-tree' &&
      j !== 'all-checks' &&
      !BURN_IN_PARTS.includes(j),
  );
  assert.deepEqual([...needs].sort(), [...expected].sort());
  const condition = jobIf('record-tested-tree');
  for (const job of needs)
    assert.match(
      condition,
      new RegExp(`needs\\.${job}\\.result == 'success'`),
      `${job} must be checked for success`,
    );
});

const greenRun = () => {
  const needs = jobNeeds('record-tested-tree');
  return {
    event: 'pull_request',
    cancelled: false,
    outputs: { changes: { code: 'true', reused: '' } },
    results: Object.fromEntries(needs.map((j) => [j, 'success'])),
    // No spec file changed: the plan passes with 0 shards, the shard matrix is skipped, and
    // e2e-burn-in passes.
    upstream: { 'e2e-burn-in-plan': 'success', 'e2e-burn-in-shard': 'skipped' },
  };
};
const records = (run) => evaluate(jobIf('record-tested-tree'), run);

test('a green pull request run records its tree when no burn-in shard was needed', () => {
  assert.equal(records(greenRun()), true);
});

test('a green pull request run records its tree when burn-in shards ran and passed', () => {
  const run = greenRun();
  run.upstream['e2e-burn-in-shard'] = 'success';
  assert.equal(records(run), true);
});

test('no tree is recorded when any needed job failed, was cancelled or was skipped', () => {
  for (const job of jobNeeds('record-tested-tree'))
    for (const result of ['failure', 'cancelled', 'skipped']) {
      const run = greenRun();
      run.results[job] = result;
      assert.equal(records(run), false, `${job} ${result}`);
    }
});

test('the load test may be left out only of a run that is not a full one', () => {
  for (const [full, expected] of [
    ['false', true],
    ['true', false],
    ['', false],
  ]) {
    const run = greenRun();
    run.outputs.changes.full = full;
    run.results.load = 'skipped';
    assert.equal(records(run), expected, `full: ${full}`);
    run.results.load = 'failure';
    assert.equal(records(run), false, `full: ${full}, failed`);
  }
});

test('no tree is recorded for a cancelled run, a documentation-only run or a push', () => {
  const cancelled = greenRun();
  cancelled.cancelled = true;
  assert.equal(records(cancelled), false, 'cancelled');

  const docs = greenRun();
  docs.outputs.changes.code = 'false';
  for (const j of ['integration', 'load', 'e2e', 'e2e-burn-in'])
    docs.results[j] = 'skipped';
  docs.upstream = {
    'e2e-burn-in-plan': 'skipped',
    'e2e-burn-in-shard': 'skipped',
  };
  assert.equal(records(docs), false, 'documentation only');

  const push = greenRun();
  push.event = 'push';
  assert.equal(records(push), false, 'push');
});

// The Page Studio random pages are an entry of the e2e matrix only when the run needs them
// (scripts/ci-studio.mjs). GitHub gives a matrix job one result: 'success' only when every entry
// that ran passed. So a run that left the entry out (no Studio change) records its tree as before,
// and a run that included it records nothing unless it passed.
const matrixResult = (entries) =>
  Object.values(entries).every((r) => r === 'success')
    ? 'success'
    : Object.values(entries).includes('failure')
      ? 'failure'
      : 'cancelled';

test('a run without Studio changes records its tree without the studio entry; with them, only when it passed', () => {
  for (const studio of [false, true])
    for (const outcome of ['success', 'failure', 'cancelled']) {
      const entries = Object.fromEntries(
        e2eShards(studio).map((entry) => [entry, 'success']),
      );
      if (studio) entries.studio = outcome;
      const run = greenRun();
      run.results.e2e = matrixResult(entries);
      assert.equal(
        records(run),
        !studio || outcome === 'success',
        `studio ${studio}, its entry ${outcome}`,
      );
    }
  // Without Studio changes the entry is not in the matrix at all: nothing for it to skip or fail.
  assert.ok(!e2eShards(false).includes('studio'));
  assert.ok(e2eShards(true).includes('studio'));
});

test('a merge reuses a run only by its exact tree, so a Studio change merged after a run without one runs again', () => {
  // The record is a tree, not a list of jobs: a later commit that adds Studio code has another
  // tree, finds no record, and its push run decides the studio entry from its own changes.
  const tested = 'a'.repeat(40);
  const later = 'b'.repeat(40);
  assert.equal(testedTree(later, [status('success', `tree ${tested}`)]), false);
  assert.equal(
    studioNeeded({
      event: 'push',
      ref: 'refs/heads/dev',
      files: ['apps/web/src/components/studio-styles/clear.css'],
    }),
    true,
  );
});
