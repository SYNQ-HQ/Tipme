// scripts/run-e2e.mjs as CI runs it, with a stand-in `playwright` that writes a chosen ledger:
// the lines that turn a ledger problem (P2, P3, no reporter) into a red stage are covered here,
// not only by checkLedger's own tests (review of #391/#395: changing them left every test green).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LANE_STAMP, laneConfig } from '../tests/lane.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = [];
after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});

/** A ledger as ci-shard-reporter.mjs writes it, for `keys` with `repeats` repeats each. */
function ledger({ shard, keys, repeats, endedKeys = keys }) {
  const tests = (list) =>
    list.flatMap((key) =>
      Array.from({ length: repeats[key] ?? 1 }, (_, repeat) => ({
        id: `${key}#${repeat}`,
        key,
        repeat,
      })),
    );
  const planned = tests(keys);
  const ended = tests(endedKeys);
  return {
    shard,
    digest: 'abcdef012345',
    units: 10,
    bins: 2,
    corpus: 20,
    planned,
    ended: ended.map((t) => t.id),
    results: ended.map((t) => ({ ...t, retry: 0, status: 'passed', ms: 1 })),
  };
}

/**
 * Runs run-e2e.mjs in a scratch folder whose `playwright` writes `written` (no file when
 * undefined) to E2E_LEDGER and exits with `exit`. Returns run-e2e's exit status and stderr.
 */
function runE2e(args, { written, exit = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'run-e2e-'));
  scratch.push(dir);
  const config = laneConfig('0');
  mkdirSync(join(dir, dirname(LANE_STAMP)), { recursive: true });
  writeFileSync(
    join(dir, LANE_STAMP),
    JSON.stringify({ lane: config.lane, apiOrigin: config.apiOrigin }),
  );
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const fake = join(bin, 'playwright');
  writeFileSync(
    fake,
    `#!${process.execPath}
const { mkdirSync, writeFileSync } = require('node:fs');
const { dirname } = require('node:path');
const path = process.env.E2E_LEDGER;
if (process.env.FAKE_LEDGER) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, process.env.FAKE_LEDGER);
}
process.exit(Number(process.env.FAKE_EXIT));
`,
  );
  chmodSync(fake, 0o755);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    E2E_LANE: '0',
    FAKE_EXIT: String(exit),
  };
  delete env.FAKE_LEDGER;
  if (written) env.FAKE_LEDGER = JSON.stringify(written);
  const run = spawnSync(
    process.execPath,
    [join(root, 'scripts/run-e2e.mjs'), ...args],
    { cwd: dir, env, encoding: 'utf8' },
  );
  return { status: run.status, stderr: run.stderr };
}

const keys = ['desktop|a.spec.ts|one', 'desktop|b.spec.ts|two'];
const five = Object.fromEntries(keys.map((key) => [key, 5]));

test('a sharded stage whose ledger holds what it planned passes', () => {
  const run = runE2e(['--shard=1/2'], {
    written: ledger({ shard: '1/2', keys, repeats: {} }),
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /suite 1\/2: ledger ok/);
  const burnIn = runE2e(['--shard=2/2', '--repeat-each=5'], {
    written: ledger({ shard: '2/2', keys, repeats: five }),
  });
  assert.equal(burnIn.status, 0, burnIn.stderr);
});

test('P2: a planned test that never ended fails the stage, though Playwright passed', () => {
  const run = runE2e(['--shard=1/2'], {
    written: ledger({
      shard: '1/2',
      keys,
      repeats: {},
      endedKeys: keys.slice(0, 1),
    }),
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /suite 1\/2: planned but never ran/);
});

test('P3: a test with fewer than its --repeat-each repeats in this shard fails the stage', () => {
  const short = { ...five, [keys[1]]: 1 };
  for (const args of [
    ['--shard=1/2', '--repeat-each=5'],
    ['--shard', '1/2', '--repeat-each', '5'],
  ]) {
    const run = runE2e(args, {
      written: ledger({ shard: '1/2', keys, repeats: short }),
    });
    assert.equal(run.status, 1, args.join(' '));
    assert.match(run.stderr, /has repeats 0 in this shard, expected 0,1,2,3,4/);
  }
  // The @alone stage of a burn-in entry is checked the same way.
  const alone = runE2e(['--alone', '--shard=1/1', '--repeat-each=5'], {
    written: ledger({ shard: '1/1', keys, repeats: short }),
  });
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /alone 1\/1: .*has repeats 0/);
});

test('a sharded stage with no ledger (the shard reporter did not run) fails', () => {
  const run = runE2e(['--shard=1/2'], { written: undefined });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /the shard reporter did not run/);
});

test('a stage Playwright failed stays failed, and an unsharded run checks no ledger', () => {
  const failed = runE2e(['--shard=1/2'], {
    written: ledger({ shard: '1/2', keys, repeats: {} }),
    exit: 1,
  });
  assert.equal(failed.status, 1);
  assert.equal(runE2e([], { written: undefined }).status, 0);
  assert.equal(runE2e([], { written: undefined, exit: 1 }).status, 1);
});
