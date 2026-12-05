import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHARDS = 12;

/** Playwright's own --list, one "[project] › file › title" per test. */
function listed(args, env = {}) {
  const output = execFileSync(
    join(root, 'node_modules/.bin/playwright'),
    ['test', '--list', ...args],
    { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } },
  );
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('['));
}

test('CI shards split the suite: each test once, and none far from a fair share', () => {
  const whole = listed([]);
  const shards = Array.from({ length: SHARDS }, (_, index) =>
    listed([`--shard=${index + 1}/${SHARDS}`]),
  );
  const together = shards.flat();
  assert.equal(new Set(together).size, together.length, 'a test ran twice');
  assert.deepEqual([...together].sort(), [...whole].sort());
  for (const shard of shards)
    assert.ok(
      // Serial files stay together, so a share is near even, not exact. With twelve shards a share
      // is about 110 tests (102 to 116 on 3 Dec 2026), so the 20% margin (about 22) still holds a
      // serial file's whole block (ops-staff, 19 tests).
      Math.abs(shard.length - whole.length / SHARDS) <=
        (whole.length / SHARDS) * 0.2,
      `${shard.length} of ${whole.length}`,
    );
});

test('@alone tests are never in a sharded run, and have a run of their own', () => {
  const alone = listed([], { E2E_ALONE: '1' });
  assert.ok(alone.length > 0);
  for (const line of alone) assert.match(line, /^\[desktop-alone\].*@alone/);
  for (const line of listed([])) assert.doesNotMatch(line, /@alone/);
});

test('CI gives @alone its own job in the matrix, not behind a shard', () => {
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  const job = (name) =>
    new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n)`).exec(
      ci,
    )?.[1] ?? '';
  // Twelve numbered shards (owner, 3 Dec 2026): GitHub's 2-core runners give Playwright 1 worker,
  // not 2, and six shards ran past their 20 minutes.
  assert.match(
    job('e2e'),
    /shard: \[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, alone, studio\]/,
  );
  // The Page Studio render property (~4 minutes, @studio-lab) has a shard of its own, so it never
  // lands in one of the twelve numbered shards' 20 minutes.
  assert.match(
    job('e2e'),
    /--shard=\$\{\{ matrix\.shard \}\}\/12 --grep-invert @studio-lab/,
  );
  assert.match(job('e2e'), /timeout-minutes: 20\n/);
  assert.match(
    job('e2e'),
    /matrix\.shard != 'alone' && matrix\.shard != 'studio'/,
  );
  assert.match(
    job('e2e'),
    /test:e2e tests\/e2e\/studio-styles-random\.spec\.ts --grep @studio-lab/,
  );
  // scripts/test-integration.mjs only takes numbered shards; four of them, as 2-core runners took
  // three past their 15 minutes.
  assert.match(job('integration'), /shard: \[1, 2, 3, 4\]/);
  assert.match(
    job('integration'),
    /TEST_SHARD: \$\{\{ matrix\.shard \}\}\/4\n/,
  );
  assert.match(job('integration'), /timeout-minutes: 15\n/);
  assert.match(ci, /fail-fast: false/);
  assert.match(ci, /test:e2e --alone/);
});

test('@studio-lab picks exactly the render property; --grep-invert leaves everything else', () => {
  const whole = listed([]);
  const studio = listed(['--grep', '@studio-lab']);
  const rest = listed(['--grep-invert', '@studio-lab']);
  assert.ok(studio.length > 0);
  for (const line of studio)
    assert.match(line, /studio-styles-random\.spec\.ts.*@studio-lab/);
  assert.deepEqual([...studio, ...rest].sort(), [...whole].sort());
});

test('test:e2e runs both stages through the stage script', () => {
  const script = readFileSync(join(root, 'scripts/run-e2e.mjs'), 'utf8');
  assert.match(script, /E2E_ALONE/);
});
