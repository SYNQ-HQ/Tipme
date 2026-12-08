import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTimings, readRun, render } from './ci-timings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = join(root, 'scripts/fixtures/ledgers');
const runs = () =>
  ['r1', 'r2', 'r3'].map((run) => readRun(join(fixtures, run)));
const exists = (path) => !path.includes('gone');
const source = { runs: ['r1', 'r2', 'r3'], generated: '2026-12-08' };

test('three runs’ ledgers become timings: medians of passing results, files on disk only', () => {
  const { e2e, integration } = buildTimings(runs(), { exists, source });
  assert.deepEqual(e2e, {
    source,
    files: {
      // r1: 1.0 + the passing retry of "two" (2.0, not the failed 5.0); r2 4.0; r3 3.2.
      'desktop|a.spec.ts': { seconds: 3.2, tests: 2 },
      'desktop-alone|c.spec.ts': { seconds: 7, tests: 1 },
      'mobile|b.spec.ts': { seconds: 3, tests: 1 },
      // desktop|gone.spec.ts is no longer on disk; the studio job's render property is its own job.
    },
  });
  assert.deepEqual(integration, {
    source,
    files: {
      // Each run's top-level durations of the file, summed: 10, 12, 11.
      'packages/database/test/integration/y.test.mjs': 11,
      // 3, 4, 3.5.
      'tests/integration/x.test.mjs': 3.5,
    },
  });
});

test('the output is sorted and byte-identical on a second run', () => {
  const first = buildTimings(runs(), { exists, source });
  const second = buildTimings([...runs()].reverse(), { exists, source });
  assert.equal(render(first.e2e), render(second.e2e));
  assert.equal(render(first.integration), render(second.integration));
  const text = render(first.e2e);
  assert.ok(text.endsWith('}\n'));
  const keys = Object.keys(JSON.parse(text).files);
  assert.deepEqual(keys, [...keys].sort());
});
