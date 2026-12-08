#!/usr/bin/env node
// Plans the e2e burn-in (each changed spec file five times, no retries) over parallel CI jobs by
// recorded time (scripts/timings/e2e.json, docs/runbooks/ci-shard-timings.md).
//
//   node scripts/ci-burn-in.mjs plan    prints count, shards, suite_shards, alone_shards for GITHUB_OUTPUT
//   node scripts/ci-burn-in.mjs files   prints every changed spec file, one per line, after checking each
//
// Both read the space-separated changed spec files from SPECS. `plan` also reads BASE_REF, the
// pull request's target branch: a release PR into main plans 0 entries, as every spec in it was
// already burnt in on its way into dev (owner decision, 15 Nov 2026). CI_TIMINGS overrides the
// timings file (tests only).
//
// Entries are numbered suite shares ("1".."B": pnpm test:e2e <files> --shard=i/B) and @alone
// shares ("alone-1".."alone-A": pnpm test:e2e --alone <files> --shard=a/A). Every entry gets every
// changed file; the projects in playwright.config.ts choose its tests, and the shard reporter
// (ci-shard-reporter.mjs) keeps each test's five repeats in one job. Longest entry first, so it
// takes the first free runner.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { median } from './shard-plan.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/** As many entries as the e2e suite has shards and more, so a merge train fits in 40 minutes. */
export const MAX_SHARDS = 12;
/**
 * Entries on a normal pull request: the runners that static, unit, security and load free in the
 * first five minutes, under the account's 20 concurrent jobs.
 */
export const NORMAL_ENTRIES = 4;
/** Test-seconds per suite entry on a normal pull request: about 5 minutes on 2 workers. */
export const SUITE_BUDGET = 600;
/** Test-seconds per suite entry past the normal budget (merge trains): about 13 minutes. */
export const TRAIN_BUDGET = 1500;
/** Test-seconds per @alone entry (one worker): 20 minutes. */
export const ALONE_BUDGET = 1200;
const REPEATS = 5;
/** A changed file with no recorded time when no file has one: about today's median. */
const FALLBACK_FILE_SECONDS = 30;
const FALLBACK_ALONE_SECONDS = 20;

/** The summary line for a release PR into main. */
export const RELEASE_SKIP_NOTE =
  'Release PR into main: burn-in skipped; specs were burnt in on dev';

/** A changed file name that may reach Playwright's command line. */
const SPEC = /^tests\/e2e\/(?:[\w-]+\/)*[\w.-]+\.spec\.ts$/;

/** Whether a spec file has @alone tests (checked against Playwright's own list by a test). */
export function hasAlone(text) {
  return text.includes('@alone');
}

/**
 * @param {object} p
 * @param {string[]} p.specs changed spec files (repository paths)
 * @param {{files: Record<string, {seconds: number}>}} p.timings
 * @param {(file: string) => string} p.readText
 * @param {boolean} [p.release] a release PR into main
 */
export function planBurnIn({ specs, timings, readText, release = false }) {
  const none = {
    entries: [],
    suite: 0,
    alone: 0,
    est: 0,
    aloneEst: 0,
    predicted: {},
  };
  if (release || specs.length === 0) return none;
  const recorded = timings.files ?? {};
  const suiteFiles = new Map();
  const aloneFiles = new Map();
  for (const [key, { seconds } = {}] of Object.entries(recorded)) {
    // 0 s (a file whose tests were all skipped in the refresh, or under 0.05 s), a negative or a
    // missing time is unusable: the file weighs the median, like a file with no record.
    if (!(Number.isFinite(seconds) && seconds > 0)) continue;
    const [project, file] = key.split('|');
    const into = project === 'desktop-alone' ? aloneFiles : suiteFiles;
    into.set(file, (into.get(file) ?? 0) + seconds);
  }
  const medianSuite = median([...suiteFiles.values()]) ?? FALLBACK_FILE_SECONDS;
  const medianAlone =
    median([...aloneFiles.values()]) ?? FALLBACK_ALONE_SECONDS;
  let est = 0;
  let aloneEst = 0;
  let anyAlone = false;
  for (const spec of specs) {
    const file = spec.replace(/^tests\/e2e\//, '');
    est += REPEATS * (suiteFiles.get(file) ?? medianSuite);
    if (hasAlone(readText(spec))) {
      anyAlone = true;
      aloneEst += REPEATS * (aloneFiles.get(file) ?? medianAlone);
    }
  }
  const alone = anyAlone
    ? Math.min(4, Math.max(1, Math.ceil(aloneEst / ALONE_BUDGET)))
    : 0;
  // With a changed spec the estimate is positive, so there is at least one suite entry:
  // e2e-burn-in passes when the plan has none. (An entry that gets no tests, for an @alone-only
  // file, is legitimate: P2 allows an empty share when there are fewer units than shards.)
  if (!(Number.isFinite(est) && est > 0))
    throw new Error(`burn-in estimate ${est} for ${specs.join(' ')}`);
  let suite;
  if (est <= (NORMAL_ENTRIES - alone) * TRAIN_BUDGET)
    suite = Math.min(
      Math.max(1, NORMAL_ENTRIES - alone),
      Math.max(1, Math.ceil(est / SUITE_BUDGET)),
    );
  else suite = Math.min(MAX_SHARDS - alone, Math.ceil(est / TRAIN_BUDGET));
  const predicted = {};
  const order = [];
  for (let i = 1; i <= suite; i++) {
    predicted[String(i)] = est / suite;
    order.push({ entry: String(i), kind: 0, index: i });
  }
  for (let i = 1; i <= alone; i++) {
    predicted[`alone-${i}`] = aloneEst / alone;
    order.push({ entry: `alone-${i}`, kind: 1, index: i });
  }
  order.sort(
    (a, b) =>
      predicted[b.entry] - predicted[a.entry] ||
      a.kind - b.kind ||
      a.index - b.index,
  );
  return {
    entries: order.map((o) => o.entry),
    suite,
    alone,
    est,
    aloneEst,
    predicted,
  };
}

function specs() {
  return (process.env.SPECS ?? '').split(/\s+/).filter(Boolean);
}

function summarise(line) {
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  console.error(line);
}

function main([command]) {
  if (command === 'plan') {
    const release = process.env.BASE_REF === 'main';
    if (release) summarise(RELEASE_SKIP_NOTE);
    const timings = JSON.parse(
      readFileSync(
        process.env.CI_TIMINGS || join(root, 'scripts/timings/e2e.json'),
        'utf8',
      ),
    );
    const plan = planBurnIn({
      specs: specs(),
      timings,
      readText: (file) => readFileSync(join(root, file), 'utf8'),
      release,
    });
    if (plan.entries.length)
      summarise(
        `Burn-in plan: ${plan.entries.length} entries, longest first: ` +
          plan.entries
            .map((e) => `${e} (~${Math.round(plan.predicted[e])} test-s)`)
            .join(', ') +
          `; suite ${Math.round(plan.est)} test-s over ${plan.suite}, @alone ${Math.round(plan.aloneEst)} over ${plan.alone}`,
      );
    const lines =
      `count=${plan.entries.length}\nshards=${JSON.stringify(plan.entries)}\n` +
      `suite_shards=${plan.suite}\nalone_shards=${plan.alone}\n`;
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, lines);
    else process.stdout.write(lines);
    return 0;
  }
  if (command === 'files') {
    const files = specs();
    const bad = files.filter((file) => !SPEC.test(file) || file.includes('..'));
    if (bad.length) {
      console.error(`not a spec file under tests/e2e: ${bad.join(' ')}`);
      return 2;
    }
    process.stdout.write(files.map((file) => `${file}\n`).join(''));
    return 0;
  }
  console.error(
    'usage: ci-burn-in.mjs plan | files  (SPECS in the environment)',
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
