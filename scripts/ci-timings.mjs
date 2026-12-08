#!/usr/bin/env node
// Refreshes the recorded test times the CI shards are dealt by (scripts/timings/*.json) from the
// ledgers green CI runs uploaded. docs/runbooks/ci-shard-timings.md says when.
//
//   node scripts/ci-timings.mjs refresh                    the last 3 green ci.yml runs with ledgers
//   node scripts/ci-timings.mjs refresh --runs 1,2,3       these runs
//   node scripts/ci-timings.mjs refresh --dry-run ...      print the differences, write nothing
//
// Read-only gh (run list, run view, run download). Open a normal pull request with the result, so
// full CI runs on it. Per run: an e2e file's passing results summed per "project|file" (the
// passing attempt of a retried test), an integration file's top-level durations summed; then the
// median across runs, rounded to 0.1 s. Files no longer on disk are dropped; keys are sorted, so a
// second run over the same ledgers writes the same bytes.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { median } from './shard-plan.mjs';
import { integrationFiles } from './test-integration.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const E2E = 'scripts/timings/e2e.json';
const INTEGRATION = 'scripts/timings/integration.json';
const RUNS = 3;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/**
 * One run's downloaded artifacts (gh run download: one folder per artifact). The studio job's
 * ledger is left out: its render property shares a file with numbered-shard tests, and would make
 * them look minutes slower.
 */
export function readRun(dir) {
  const e2e = [];
  const integration = [];
  for (const path of walk(dir).sort()) {
    const artifact = basename(dirname(path));
    if (artifact === 'e2e-ledger-studio') continue;
    if (artifact.startsWith('e2e-ledger-') && path.endsWith('.json'))
      e2e.push(JSON.parse(readFileSync(path, 'utf8')));
    if (artifact.startsWith('integration-ledger-') && path.endsWith('.jsonl'))
      for (const line of readFileSync(path, 'utf8').split('\n'))
        if (line.trim()) integration.push(JSON.parse(line));
  }
  return { e2e, integration };
}

const round = (seconds) => Math.round(seconds * 10) / 10;
const passed = (status) => status === 'passed' || status === 'skipped';
const sorted = (object) =>
  Object.fromEntries(
    Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

/**
 * @param {{e2e: object[], integration: object[]}[]} runs
 * @param {{exists: (path: string) => boolean, source: object}} options paths are repository paths
 */
export function buildTimings(runs, { exists, source }) {
  const e2e = new Map();
  const integration = new Map();
  for (const run of runs) {
    const files = new Map();
    for (const ledger of run.e2e)
      for (const r of ledger.results) {
        if (!passed(r.status)) continue;
        const [project, file] = r.key.split('|');
        const key = `${project}|${file}`;
        if (!files.has(key)) files.set(key, { ms: 0, tests: new Set() });
        files.get(key).ms += r.ms;
        files.get(key).tests.add(`${r.key}#${r.repeat}`);
      }
    for (const [key, { ms, tests }] of files) {
      if (!e2e.has(key)) e2e.set(key, []);
      e2e.get(key).push({ seconds: ms / 1000, tests: tests.size });
    }
    const seconds = new Map();
    for (const entry of run.integration)
      if (entry.ok)
        seconds.set(
          entry.file,
          (seconds.get(entry.file) ?? 0) + entry.ms / 1000,
        );
    for (const [file, s] of seconds) {
      if (!integration.has(file)) integration.set(file, []);
      integration.get(file).push(s);
    }
  }
  const e2eFiles = {};
  for (const [key, samples] of e2e) {
    if (!exists(`tests/e2e/${key.split('|')[1]}`)) continue;
    e2eFiles[key] = {
      seconds: round(median(samples.map((s) => s.seconds))),
      tests: Math.round(median(samples.map((s) => s.tests))),
    };
  }
  const integrationFiles = {};
  for (const [file, samples] of integration)
    if (exists(file)) integrationFiles[file] = round(median(samples));
  return {
    e2e: { source, files: sorted(e2eFiles) },
    integration: { source, files: sorted(integrationFiles) },
  };
}

/**
 * Which recorded paths the refresh keeps: e2e spec files still on disk, and files that are
 * integration test files today (not a shared-cases module an older ledger named).
 */
export function keeper(dir = root) {
  const integration = new Set(integrationFiles(dir));
  return (path) =>
    path.startsWith('tests/e2e/')
      ? existsSync(join(dir, path))
      : integration.has(path);
}

export function render(timings) {
  return `${JSON.stringify(timings, null, 1)}\n`;
}

const gh = (args) =>
  execFileSync('gh', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The newest green ci.yml runs, dev pushes or pull requests into dev, that kept ledgers. */
function latestRuns() {
  const runs = JSON.parse(
    gh([
      'run',
      'list',
      '--workflow',
      'ci.yml',
      '--status',
      'success',
      '--limit',
      '60',
      '--json',
      'databaseId,event,headBranch,createdAt',
    ]),
  );
  const chosen = [];
  for (const run of runs) {
    if (chosen.length === RUNS) break;
    if (run.event === 'push' && run.headBranch !== 'dev') continue;
    if (run.event !== 'push' && run.event !== 'pull_request') continue;
    const view = JSON.parse(
      gh(['api', `repos/{owner}/{repo}/actions/runs/${run.databaseId}`]),
    );
    if (
      run.event === 'pull_request' &&
      view.pull_requests?.[0]?.base?.ref !== 'dev'
    )
      continue;
    const artifacts = JSON.parse(
      gh([
        'api',
        `repos/{owner}/{repo}/actions/runs/${run.databaseId}/artifacts?per_page=100`,
      ]),
    ).artifacts.map((a) => a.name);
    if (artifacts.some((name) => name.startsWith('e2e-ledger-')))
      chosen.push(String(run.databaseId));
  }
  return chosen;
}

function differences(name, before, after) {
  const keys = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].sort();
  const value = (v) => (typeof v === 'number' ? v : v?.seconds);
  const lines = [];
  for (const key of keys) {
    const a = value(before[key]);
    const b = value(after[key]);
    if (a === b) continue;
    const change =
      a === undefined
        ? 'new'
        : b === undefined
          ? 'gone'
          : `${b > a ? '+' : ''}${Math.round(((b - a) / a) * 100)}%`;
    lines.push(`${name} ${key}: ${a ?? '-'} -> ${b ?? '-'} s (${change})`);
  }
  return lines;
}

function main(argv) {
  if (argv[0] !== 'refresh') {
    console.error(
      'usage: ci-timings.mjs refresh [--runs id,id,id] [--dry-run]',
    );
    return 2;
  }
  const dryRun = argv.includes('--dry-run');
  const at = argv.indexOf('--runs');
  const ids = at >= 0 ? argv[at + 1].split(',').filter(Boolean) : latestRuns();
  if (ids.length === 0) {
    console.error('no green run with ledgers found');
    return 1;
  }
  const runs = ids.map((id) => {
    const dir = mkdtempSync(join(tmpdir(), `ci-timings-${id}-`));
    gh([
      'run',
      'download',
      id,
      '-p',
      'e2e-ledger-*',
      '-p',
      'integration-ledger-*',
      '-D',
      dir,
    ]);
    return readRun(dir);
  });
  const created = ids.map(
    (id) =>
      JSON.parse(gh(['run', 'view', id, '--json', 'createdAt'])).createdAt,
  );
  const source = {
    runs: ids.map(Number),
    generated: created.sort().at(-1).slice(0, 10),
  };
  const next = buildTimings(runs, {
    exists: keeper(),
    source,
  });
  for (const [path, timings] of [
    [E2E, next.e2e],
    [INTEGRATION, next.integration],
  ]) {
    const before =
      JSON.parse(readFileSync(join(root, path), 'utf8')).files ?? {};
    const lines = differences(basename(path, '.json'), before, timings.files);
    console.log(
      `${path}: ${Object.keys(timings.files).length} files, ${lines.length} differ from the committed file`,
    );
    for (const line of lines) console.log(`  ${line}`);
    if (!dryRun) writeFileSync(join(root, path), render(timings));
  }
  if (dryRun) console.log('dry run: nothing written');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
