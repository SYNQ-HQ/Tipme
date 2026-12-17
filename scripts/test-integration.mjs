#!/usr/bin/env node
// Runs the integration suite with test files in parallel: each test process works in its own
// copy of one migrated template database, so files no longer wait for each other.
//
//   pnpm test:integration                      (after a build; local Postgres and Redis)
//   TEST_CONCURRENCY=4 TEST_SHARD=2/3 node scripts/test-integration.mjs
//
// With TEST_SHARD=i/n the files are dealt to n shards by recorded time
// (scripts/timings/integration.json, docs/runbooks/ci-shard-timings.md) and this shard runs its
// own list. Before node starts, the plan must hold every file exactly once (P1). After a passing
// run, the files that reported a test of their own must be exactly this shard's list (P2).
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkPartition,
  checkRanFiles,
  integrationWeights,
  pack,
  planDigest,
} from './shard-plan.mjs';
import { holdServices } from './test-services.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const INTEGRATION_FILES = [
  'packages/database/test/integration/*.test.mjs',
  'packages/payments/test/integration/*.test.mjs',
  'tests/integration/*.test.mjs',
];
export const LEDGER_REPORTER = './scripts/ci-ledger-node.mjs';
const TEMPLATE = 'tipme_it';

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Every integration test file, sorted. A glob that finds nothing is an error, not a skip. */
export function integrationFiles(cwd = root) {
  const files = new Set();
  for (const pattern of INTEGRATION_FILES) {
    const found = globSync(pattern, { cwd });
    if (found.length === 0) throw new Error(`${pattern} finds no test file`);
    for (const file of found) files.add(file);
  }
  return [...files].sort(byKey);
}

/** "i/n" → {index, total}; anything else is refused rather than running everything. */
export function parseShard(value) {
  const [index, total] = (/^(\d+)\/(\d+)$/.exec(value) ?? [])
    .slice(1)
    .map(Number);
  if (!(index >= 1 && total >= 1 && index <= total))
    throw new Error(`bad shard: ${value} (expected i/n)`);
  return { index, total };
}

/**
 * The files dealt to `bins` shards by recorded time. Throws unless the union of the bins is
 * exactly `files`, with no file twice and no bin empty (P1).
 */
export function planIntegration({ files, timings, bins, packer = pack }) {
  const { weights, unknown } = integrationWeights(timings, files);
  const { plan, load } = packer(
    Object.entries(weights).map(([key, weight]) => ({ key, weight })),
    bins,
  );
  try {
    checkPartition(files, plan);
  } catch (error) {
    throw new Error(
      `integration plan: the union of the shards is not every integration file: ${error.message}`,
    );
  }
  return { plan, load, digest: planDigest(plan), unknown, weights };
}

export function nodeTestArgs({ concurrency, files, ledger }) {
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error(`bad concurrency: ${concurrency}`);
  return [
    '--import',
    './packages/observability/dist/register.js',
    '--test',
    `--test-concurrency=${concurrency}`,
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    `--test-reporter=${LEDGER_REPORTER}`,
    `--test-reporter-destination=${ledger}`,
    // An explicit list, not --test-shard: node sorts files before taking every n-th one, so it
    // would ignore a dealt list.
    ...[...files].sort(byKey),
  ];
}

/**
 * The shard's exit code: node's, unless node passed and the ledger shows a file that did not run
 * its tests or one that was not assigned (P2), which makes it 1. Problems go to `log` either way.
 * @param {{assigned: string[], entries: object[], exitCode: number, log: (line: string) => void}} p
 */
export function finishShard({ assigned, entries, exitCode, log }) {
  try {
    for (const line of checkRanFiles({ assigned, entries, exitCode }))
      log(line);
  } catch (error) {
    log(error.message);
    return 1;
  }
  return exitCode;
}

function readLedger(path) {
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

async function main() {
  const { index, total } = parseShard(process.env.TEST_SHARD || '1/1');
  const timings = JSON.parse(
    readFileSync(join(root, 'scripts/timings/integration.json'), 'utf8'),
  );
  const files = integrationFiles();
  const { plan, load, digest, unknown } = planIntegration({
    files,
    timings,
    bins: total,
  });
  const mine = plan[index - 1];
  const summary =
    `integration ${index}/${total}: ${mine.length} of ${files.length} files, ` +
    `est ${Math.round(load[index - 1])} s; bins ${load.map(Math.round).join(',')}; plan ${digest}; ` +
    `unknown: ${unknown.length ? `${unknown.length} files` : 'none'}`;
  console.error(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);

  const ledger = `integration-ledger/shard-${index}.jsonl`;
  rmSync(join(root, ledger), { force: true });
  mkdirSync(join(root, 'integration-ledger'), { recursive: true });
  const args = nodeTestArgs({
    concurrency: Number(
      process.env.TEST_CONCURRENCY ?? Math.max(2, availableParallelism()),
    ),
    files: mine,
    ledger,
  });

  // Starts Docker's postgres and redis if they were stopped for being idle, and keeps them up for
  // this run (not on CI; docs/runbooks/test-services.md).
  await holdServices();
  const { prepareTestTemplate, dropTestDatabases } =
    await import('../packages/database/dist/test-support.js');
  await prepareTestTemplate(TEMPLATE);
  let code;
  try {
    const run = spawn(process.execPath, args, {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, TIPME_TEST_TEMPLATE: TEMPLATE },
    });
    code = await new Promise((done) =>
      run.on('close', (status) => done(status ?? 1)),
    );
  } finally {
    await dropTestDatabases(TEMPLATE);
  }
  // P2: the files that ran tests are exactly this shard's list.
  return finishShard({
    assigned: mine,
    entries: readLedger(join(root, ledger)),
    exitCode: code,
    log: (line) => console.error(`integration ${index}/${total}: ${line}`),
  });
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main());
