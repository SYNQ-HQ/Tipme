// How many CI jobs the @alone e2e tests get: `e2e (alone-1)` … `e2e (alone-N)`, each running
// `pnpm test:e2e --alone --shard=k/N` (scripts/run-e2e.mjs) on its own runner and database. Inside a
// job the tests still run one at a time on one worker (playwright.config.ts), and the shard reporter
// deals whole files by recorded time (scripts/ci-shard-reporter.mjs), so a serial file stays whole.
//
// One job ran every @alone test until #486 (322 of them) hit the e2e job's 20-minute cut-off with
// 136 done. The changes job decides N before anything is built (scripts/ci-studio.mjs decide), so
// this reads only the spec files and scripts/timings/e2e.json: Node built-ins, no install.
// docs/runbooks/ci-shard-timings.md.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { e2eWeights } from './shard-plan.mjs';

/**
 * Recorded test-seconds per @alone job: about 9 minutes of tests, plus about 2.5 minutes of setup
 * and build, keeps a job near 12 minutes, well inside its 20.
 */
export const ALONE_JOB_SECONDS = 540;
/**
 * At most this many @alone jobs. The first wave already fills the account's 20 concurrent jobs, so
 * each extra one waits for a runner (static, unit, security and load free theirs within minutes).
 */
export const MAX_ALONE_SHARDS = 4;

const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;

/**
 * The @alone tests in a spec file's text: lines that carry `@alone` and are not comment lines (a
 * test's title, or a title wrapped onto the line after `test(`). scripts/ci-alone.test.mjs checks
 * the counts against Playwright's own list.
 */
export function countAloneTests(text) {
  return text
    .split('\n')
    .filter((line) => line.includes('@alone') && !COMMENT_LINE.test(line))
    .length;
}

/** @alone tests per spec file under `dir` (tests/e2e), keyed by the path inside it. */
export function readAloneCounts(dir) {
  const counts = {};
  for (const file of globSync('**/*.spec.ts', { cwd: dir }).sort()) {
    const n = countAloneTests(readFileSync(join(dir, file), 'utf8'));
    if (n > 0) counts[file.split('\\').join('/')] = n;
  }
  return counts;
}

/**
 * The number of @alone jobs: the estimated test-seconds over ALONE_JOB_SECONDS, from 1 to
 * MAX_ALONE_SHARDS. Each file weighs its test count (its title lines, or its recorded count when
 * higher) times its recorded seconds per test; a file with no record weighs the median of the
 * recorded ones per test (as the shard reporter weighs it).
 * @param {object} p
 * @param {Record<string, number>} p.counts @alone tests per spec file (path inside tests/e2e)
 * @param {{files: Record<string, {seconds: number, tests: number}>}} p.timings
 */
export function aloneShards({ counts, timings }) {
  const keyed = Object.fromEntries(
    Object.entries(counts).map(([file, n]) => [`desktop-alone|${file}`, n]),
  );
  const { perTest, unknown } = e2eWeights(timings, keyed);
  const recorded = timings.files ?? {};
  let tests = 0;
  let est = 0;
  for (const [key, lines] of Object.entries(keyed)) {
    // A test written once in a loop is one title line but several tests: take the recorded count
    // when it is higher.
    const n = Math.max(lines, recorded[key]?.tests ?? 0);
    tests += n;
    est += n * perTest[key];
  }
  const shards = Math.min(
    MAX_ALONE_SHARDS,
    Math.max(1, Math.ceil(est / ALONE_JOB_SECONDS)),
  );
  return { shards, est, tests, unknown };
}
