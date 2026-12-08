// Plans CI shards by recorded time, and checks that a shard ran exactly what was planned. Pure:
// Node built-ins only, no I/O. Used by the Playwright shard reporter (ci-shard-reporter.mjs), the
// e2e stage script (run-e2e.mjs), the integration runner (test-integration.mjs) and the burn-in
// planner (ci-burn-in.mjs). docs/runbooks/ci-shard-timings.md explains the whole scheme.
import { createHash } from 'node:crypto';

/** Seconds a test weighs when no file in the run has a recorded time: a plain count split. */
export const DEFAULT_TEST_SECONDS = 5.2;
/** An integration file's fixed cost (process start, imports, its database copy): fitted 3.86 s. */
export const PER_FILE_SECONDS = 4;
/** Spec files whose tests must stay in one process, in order. Checked against the suite by a test. */
export const SERIAL = /mode:\s*['"](serial|default)['"]|describe\.serial\b/;
/** What a sharded stage prints when its ledger is missing. */
export const NO_REPORTER =
  "the shard reporter did not run (a --reporter flag replaces the config's reporters)";

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Longest first, each unit into the least-loaded bin (ties to the lowest index). Ties in weight
 * break by key, so the plan depends only on the units, never on their order.
 * @param {{key: string, weight: number}[]} units
 * @param {number} bins
 */
export function pack(units, bins) {
  const order = [...units].sort(
    (a, b) => b.weight - a.weight || byKey(a.key, b.key),
  );
  const load = Array(bins).fill(0);
  const plan = Array.from({ length: bins }, () => []);
  for (const unit of order) {
    let best = 0;
    for (let i = 1; i < bins; i++) if (load[i] < load[best]) best = i;
    load[best] += unit.weight;
    plan[best].push(unit.key);
  }
  return { plan, load };
}

/** The first 12 hex digits of the plan's sha256: equal digests in every shard mean one plan. */
export function planDigest(plan) {
  return createHash('sha256')
    .update(JSON.stringify(plan))
    .digest('hex')
    .slice(0, 12);
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Seconds per test for each e2e file key ("project|file") in this run. A file with no recorded
 * time weighs the median per-test seconds of the run's recorded files; with none recorded every
 * test weighs DEFAULT_TEST_SECONDS.
 * @param {{files: Record<string, {seconds: number, tests: number}>}} timings
 * @param {Record<string, number>} counts tests per file key in this run
 */
export function e2eWeights(timings, counts) {
  const recorded = timings.files ?? {};
  const known = Object.keys(counts).filter((key) => recorded[key]?.tests > 0);
  const fallback =
    median(known.map((key) => recorded[key].seconds / recorded[key].tests)) ??
    DEFAULT_TEST_SECONDS;
  const perTest = {};
  const unknown = [];
  for (const key of Object.keys(counts).sort(byKey)) {
    if (recorded[key]?.tests > 0)
      perTest[key] = recorded[key].seconds / recorded[key].tests;
    else {
      perTest[key] = fallback;
      unknown.push(key);
    }
  }
  return { perTest, unknown };
}

/**
 * Weight of each integration file: its recorded seconds plus PER_FILE_SECONDS. An unknown file
 * weighs the median recorded file plus PER_FILE_SECONDS.
 * @param {{files: Record<string, number>}} timings
 * @param {string[]} files repository paths
 */
export function integrationWeights(timings, files) {
  const recorded = timings.files ?? {};
  const fallback =
    median(files.filter((f) => f in recorded).map((f) => recorded[f])) ?? 0;
  const weights = {};
  const unknown = [];
  for (const file of [...files].sort(byKey)) {
    if (file in recorded) weights[file] = recorded[file] + PER_FILE_SECONDS;
    else {
      weights[file] = fallback + PER_FILE_SECONDS;
      unknown.push(file);
    }
  }
  return { weights, unknown };
}

const some = (items) =>
  items.slice(0, 20).join(', ') +
  (items.length > 20 ? ` and ${items.length - 20} more` : '');

/**
 * Throws, naming the item, unless `plan` puts every item in exactly one bin and nothing else. A
 * bin may be empty only with allowEmptyBins (fewer units than bins).
 */
export function checkPartition(items, plan, { allowEmptyBins = false } = {}) {
  const wanted = new Set(items);
  const seen = new Set();
  const twice = [];
  const extra = [];
  for (const bin of plan)
    for (const item of bin) {
      if (seen.has(item)) twice.push(item);
      seen.add(item);
      if (!wanted.has(item)) extra.push(item);
    }
  const missing = items.filter((item) => !seen.has(item));
  const problems = [];
  if (missing.length) problems.push(`missing from every bin: ${some(missing)}`);
  if (twice.length) problems.push(`in two bins: ${some(twice)}`);
  if (extra.length) problems.push(`not in the input: ${some(extra)}`);
  if (!allowEmptyBins)
    plan.forEach((bin, i) => {
      if (bin.length === 0) problems.push(`bin ${i + 1} is empty`);
    });
  if (problems.length) throw new Error(problems.join('; '));
}

/** Problems throw when the stage passed; a stage that already failed only reports them. */
function verdict(problems, exitCode) {
  if (problems.length && exitCode === 0) throw new Error(problems.join('\n'));
  return problems;
}

/**
 * A sharded e2e stage's ledger (written by ci-shard-reporter.mjs) against what it should hold:
 * the reporter ran, for this shard; every planned test ended and nothing else did (P2); with
 * --repeat-each=R every planned test has all R repeats here (P3). An empty share is legitimate
 * only when the plan had fewer units than shards.
 * @returns {string[]} problems (thrown instead when exitCode is 0)
 */
export function checkLedger({ ledger, shard, repeatEach, exitCode }) {
  if (!ledger) return verdict([NO_REPORTER], exitCode);
  const problems = [];
  if (ledger.shard !== shard)
    problems.push(`the ledger is for shard ${ledger.shard}, not ${shard}`);
  const label = new Map();
  for (const t of ledger.planned)
    label.set(t.id, `${t.key} (repeat ${t.repeat})`);
  for (const r of ledger.results)
    if (!label.has(r.id)) label.set(r.id, `${r.key} (repeat ${r.repeat})`);
  const planned = new Set(ledger.planned.map((t) => t.id));
  const ended = new Set(ledger.ended);
  const never = [...planned].filter((id) => !ended.has(id));
  const unplanned = [...ended].filter((id) => !planned.has(id));
  if (never.length)
    problems.push(
      `planned but never ran: ${some(never.map((id) => label.get(id)))}`,
    );
  if (unplanned.length)
    problems.push(
      `ran but not planned: ${some(unplanned.map((id) => label.get(id) ?? id))}`,
    );
  if (planned.size === 0 && !(ledger.units < ledger.bins))
    problems.push(
      `the plan gave this shard no tests, but there are ${ledger.units} units for ${ledger.bins} shards`,
    );
  if (repeatEach > 1) {
    const repeats = new Map();
    for (const t of ledger.planned) {
      if (!repeats.has(t.key)) repeats.set(t.key, new Set());
      repeats.get(t.key).add(t.repeat);
    }
    const all = Array.from({ length: repeatEach }, (_, i) => i).join(',');
    for (const [key, set] of repeats) {
      const got = [...set].sort((a, b) => a - b).join(',');
      if (got !== all)
        problems.push(
          `${key} has repeats ${got} in this shard, expected ${all}`,
        );
    }
  }
  return verdict(problems, exitCode);
}

/**
 * An integration shard's ledger (written by ci-ledger-node.mjs): every assigned file reported at
 * least one test of its own, and no other file reported anything. Node's own entry for a file
 * (`real: false`: no tests, or the process ended before reporting them) does not count as a test.
 * @param {{assigned: string[], entries: {file: string, real?: boolean}[], exitCode: number}} p
 * @returns {string[]} problems (thrown instead when exitCode is 0)
 */
export function checkRanFiles({ assigned, entries, exitCode }) {
  const want = new Set(assigned);
  const got = new Set(entries.map((e) => e.file));
  const real = new Set(entries.filter((e) => e.real).map((e) => e.file));
  const problems = [];
  const missing = [...want].filter((f) => !got.has(f));
  const hollow = [...want].filter((f) => got.has(f) && !real.has(f));
  const extra = [...got].filter((f) => !want.has(f));
  if (missing.length)
    problems.push(`assigned but never reported: ${some(missing)}`);
  if (hollow.length)
    problems.push(
      `reported no test of its own (no tests, or its process ended before reporting them): ${some(hollow)}`,
    );
  if (extra.length) problems.push(`reported but not assigned: ${some(extra)}`);
  return verdict(problems, exitCode);
}
