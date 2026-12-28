#!/usr/bin/env node
// Lets a push to dev or main reuse a pull request's green run (31 Oct 2026). A PR run that passed
// every job records the file tree it tested as a commit status on the PR's head commit. A merge
// whose commit has that exact tree has already been tested, so the push run skips its jobs (and
// still concludes success, which is what starts the staging deploy).
//
// A run tests everything or only the core browser tests (scripts/ci-core.mjs), and the record says
// which: "tree <sha>" or "core-tree <sha>". Either is enough for dev; only the first for main.
//
//   node scripts/ci-reuse.mjs decide   (push to dev/main: prints reused=true|false for GITHUB_OUTPUT)
//   node scripts/ci-reuse.mjs record   (a green PR run: records the tested tree on the PR head)
//
// Uses `gh api` with GH_TOKEN, and GITHUB_REPOSITORY / GITHUB_SHA from Actions.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TESTED_CONTEXT = 'ci/tested-tree';
const SHA = /^[0-9a-f]{40}$/;

/** What a run records for `tree`. */
export const recordOf = (tree, full) => `${full ? '' : 'core-'}tree ${tree}`;

/**
 * Whether the newest `ci/tested-tree` status (statuses are newest first) is a success for `tree`:
 * by a run of everything when `full`, or by any run.
 */
export function testedTree(tree, statuses, full = true) {
  if (!SHA.test(tree)) return false;
  const newest = statuses.find((s) => s.context === TESTED_CONTEXT);
  return (
    newest?.state === 'success' &&
    (newest.description === recordOf(tree, true) ||
      (!full && newest.description === recordOf(tree, false)))
  );
}

/** Commits that may carry a PR's record: a merge commit's merged-in parents, and PR heads. */
export function candidateHeads({ parents, pullHeads }) {
  return [...new Set([...parents.slice(1), ...pullHeads])];
}

export function gh(path, query) {
  const out = execFileSync(
    'gh',
    ['api', path, ...(query ? ['-q', query] : [])],
    // Room for long status lists; callers still ask for only the fields they use.
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return out.trim();
}

export function commitTree(repo, sha, api = gh) {
  return api(`repos/${repo}/commits/${sha}`, '.commit.tree.sha');
}

function decide() {
  const repo = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  const commit = JSON.parse(
    gh(
      `repos/${repo}/commits/${sha}`,
      '{tree: .commit.tree.sha, parents: [.parents[].sha]}',
    ),
  );
  const { tree, parents } = commit;
  const pullHeads = JSON.parse(
    gh(`repos/${repo}/commits/${sha}/pulls`, 'map(.head.sha)'),
  );
  const full = process.env.GITHUB_REF !== 'refs/heads/dev';
  let reused = false;
  for (const head of candidateHeads({ parents, pullHeads })) {
    const statuses = JSON.parse(
      gh(
        `repos/${repo}/commits/${head}/statuses`,
        'map({context, state, description})',
      ),
    );
    if (testedTree(tree, statuses, full)) {
      console.log(`Tree ${tree} passed on ${head}: reusing that run.`);
      reused = true;
      break;
    }
  }
  if (!reused)
    console.log(`Tree ${tree} has no green pull request run to reuse.`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `reused=${reused}\n`);
}

function record() {
  const repo = process.env.GITHUB_REPOSITORY;
  const head = process.env.PR_HEAD_SHA;
  // GITHUB_SHA on a pull_request run is the merge commit it tested.
  const tree = commitTree(repo, process.env.GITHUB_SHA);
  const full = process.env.FULL === 'true';
  execFileSync(
    'gh',
    [
      'api',
      `repos/${repo}/statuses/${head}`,
      '-f',
      'state=success',
      '-f',
      `context=${TESTED_CONTEXT}`,
      '-f',
      `description=${recordOf(tree, full)}`,
    ],
    { stdio: 'inherit' },
  );
  console.log(`Recorded ${recordOf(tree, full)} as tested on ${head}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const command = process.argv[2];
  if (command === 'decide') decide();
  else if (command === 'record') record();
  else {
    console.error('usage: node scripts/ci-reuse.mjs decide|record');
    process.exit(2);
  }
}
