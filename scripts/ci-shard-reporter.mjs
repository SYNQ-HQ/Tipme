// Playwright reporter that deals a sharded run's tests by recorded time instead of by count, and
// writes the ledger the stage script checks (scripts/run-e2e.mjs). docs/runbooks/ci-shard-timings.md.
//
// With --shard=i/N, preprocess() (Playwright's public hook for custom sharding) sees the whole
// corpus after grep, project grep and --repeat-each. It weighs each test from
// scripts/timings/e2e.json, packs units into N bins (scripts/shard-plan.mjs), checks the plan holds
// every test once (P1), turns off the built-in split and excludes every test outside bin i. Every
// shard process computes the same plan from the same inputs; the printed digest shows it.
//
// A unit is one file in one project, so a file's tests share a database and a worker as before.
// A file heavier than half a fair share is split into one unit per test (all of a test's
// --repeat-each copies stay together), unless it is serial or this is the @alone run.
//
// Without --shard it plans nothing. With E2E_LEDGER set it always writes the ledger at the end.
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import {
  SERIAL,
  checkPartition,
  e2eWeights,
  pack,
  planDigest,
} from './shard-plan.mjs';

const TIMINGS = new URL('./timings/e2e.json', import.meta.url);

/**
 * The plan for one sharded run. Pure apart from `isSerial`.
 * @param {object} p
 * @param {{fileKey: string, file: string, title: string}[]} p.tests the corpus, in any order
 * @param {{files: object}} p.timings scripts/timings/e2e.json
 * @param {number} p.total shards
 * @param {boolean} [p.alone] the @alone run: whole files only
 * @param {(file: string) => boolean} p.isSerial
 * @param {typeof pack} [p.packer]
 */
export function assign({
  tests,
  timings,
  total,
  alone = false,
  isSerial,
  packer = pack,
}) {
  const counts = {};
  for (const t of tests) counts[t.fileKey] = (counts[t.fileKey] ?? 0) + 1;
  const { perTest, unknown } = e2eWeights(timings, counts);
  const sum = tests.reduce((acc, t) => acc + perTest[t.fileKey], 0);
  const halfShare = sum / total / 2;
  const files = new Map();
  for (const t of tests) {
    if (!files.has(t.fileKey))
      files.set(t.fileKey, { file: t.file, weight: 0 });
    files.get(t.fileKey).weight += perTest[t.fileKey];
  }
  const split = new Set(
    [...files]
      .filter(([, f]) => !alone && f.weight > halfShare && !isSerial(f.file))
      .map(([key]) => key),
  );
  const units = new Map();
  /** Index of each test's unit key, aligned with `tests`. */
  const unitOf = tests.map((t) => {
    const key = split.has(t.fileKey) ? `${t.fileKey}|${t.title}` : t.fileKey;
    if (!units.has(key)) units.set(key, { key, weight: 0, size: 0 });
    const unit = units.get(key);
    unit.weight += perTest[t.fileKey];
    unit.size += 1;
    return key;
  });
  const { plan, load } = packer([...units.values()], total);
  // P1: the bins hold the whole corpus, every unit exactly once.
  const held = plan
    .flat()
    .reduce((acc, key) => acc + (units.get(key)?.size ?? 0), 0);
  if (held !== tests.length)
    throw new Error(`time-shard: plan holds ${held} of ${tests.length} tests`);
  try {
    checkPartition([...units.keys()], plan, {
      allowEmptyBins: units.size < total,
    });
  } catch (error) {
    throw new Error(
      `time-shard: plan holds ${held} of ${tests.length} tests: ${error.message}`,
    );
  }
  const binOf = new Map();
  plan.forEach((bin, i) => bin.forEach((key) => binOf.set(key, i)));
  const unknownWeight = tests
    .filter((t) => unknown.includes(t.fileKey))
    .reduce((acc, t) => acc + perTest[t.fileKey], 0);
  return {
    plan,
    load,
    digest: planDigest(plan),
    units: units.size,
    largest: Math.max(0, ...[...units.values()].map((u) => u.weight)),
    split: [...split],
    bin: unitOf.map((key) => binOf.get(key)),
    unknown,
    unknownShare: sum ? unknownWeight / sum : 0,
  };
}

/** "project|file" with the file relative to the project's testDir, and the test's titles. */
function describe(test) {
  const project = test.parent.project();
  const file = relative(project.testDir, test.location.file)
    .split(sep)
    .join('/');
  return {
    fileKey: `${project.name}|${file}`,
    file: test.location.file,
    title: test.titlePath().slice(3).join(' › '),
  };
}

export default class ShardReporter {
  #shard = null;
  #plan = null;
  #planned = [];
  #ended = new Set();
  #results = [];

  printsToStdio() {
    return false;
  }

  async preprocess({ config, suite, testRun }) {
    if (!config.shard) return;
    const { current, total } = config.shard;
    this.#shard = `${current}/${total}`;
    // No fallback: a missing or broken file must fail every shard alike, never mix two plans.
    const timings = JSON.parse(readFileSync(TIMINGS, 'utf8'));
    const corpus = suite.allTests();
    const serial = new Map();
    const plan = assign({
      tests: corpus.map(describe),
      timings,
      total,
      alone: Boolean(process.env.E2E_ALONE),
      isSerial: (file) => {
        if (!serial.has(file))
          serial.set(file, SERIAL.test(readFileSync(file, 'utf8')));
        return serial.get(file);
      },
    });
    testRun.skipSharding();
    let kept = 0;
    corpus.forEach((test, i) => {
      if (plan.bin[i] === current - 1) kept += 1;
      else testRun.exclude(test);
    });
    this.#plan = { ...plan, kept, corpus: corpus.length };
    const named =
      plan.unknown.slice(0, 10).join(', ') +
      (plan.unknown.length > 10 ? ` and ${plan.unknown.length - 10} more` : '');
    const unknown = plan.unknown.length
      ? `${named} (share ${(plan.unknownShare * 100).toFixed(1)}%)`
      : 'none';
    const line =
      `time-shard ${current}/${total}: ${kept} of ${corpus.length} tests, ` +
      `est ${Math.round(plan.load[current - 1])} s; bins ${plan.load.map(Math.round).join(',')}; ` +
      `largest unit ${Math.round(plan.largest)} s; plan ${plan.digest}; ` +
      `split files ${plan.split.length}; unknown files: ${unknown}`;
    process.stderr.write(`${line}\n`);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  }

  onBegin(_config, suite) {
    const tests = suite.allTests();
    if (this.#plan && tests.length !== this.#plan.kept)
      throw new Error(
        `time-shard: ${tests.length} tests left to run, but the plan kept ${this.#plan.kept}`,
      );
    this.#planned = tests.map((test) => ({
      id: test.id,
      key: `${describe(test).fileKey}|${describe(test).title}`,
      repeat: test.repeatEachIndex,
    }));
  }

  onTestEnd(test, result) {
    this.#ended.add(test.id);
    const { fileKey, title } = describe(test);
    this.#results.push({
      id: test.id,
      key: `${fileKey}|${title}`,
      repeat: test.repeatEachIndex,
      retry: result.retry,
      status: result.status,
      ms: result.duration,
    });
  }

  onEnd() {
    const path = process.env.E2E_LEDGER;
    if (!path) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({
        shard: this.#shard,
        digest: this.#plan?.digest ?? null,
        units: this.#plan?.units ?? null,
        bins: this.#plan?.plan.length ?? null,
        corpus: this.#plan?.corpus ?? this.#planned.length,
        planned: this.#planned,
        ended: [...this.#ended],
        results: this.#results,
      })}\n`,
    );
  }
}
