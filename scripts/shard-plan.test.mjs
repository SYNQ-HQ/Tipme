import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_TEST_SECONDS,
  NO_REPORTER,
  PER_FILE_SECONDS,
  checkLedger,
  checkPartition,
  e2eWeights,
  integrationWeights,
  pack,
  planDigest,
} from './shard-plan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A small seeded generator, so a failure names inputs that can be replayed. */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function shuffle(items, next) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function units(count, next) {
  return Array.from({ length: count }, (_, i) => ({
    key: `u${String(i).padStart(3, '0')}`,
    weight: Math.round(next() * 3000) / 10 + 0.1,
  }));
}

test('pack places every unit in exactly one bin', () => {
  const next = random(7);
  for (let round = 0; round < 200; round++) {
    const input = units(1 + Math.floor(next() * 400), next);
    const bins = 1 + Math.floor(next() * 12);
    const { plan, load } = pack(input, bins);
    assert.equal(plan.length, bins);
    assert.equal(load.length, bins);
    const placed = plan.flat();
    assert.equal(new Set(placed).size, placed.length, `round ${round}: twice`);
    assert.deepEqual(
      [...placed].sort(),
      input.map((u) => u.key).sort(),
      `round ${round}`,
    );
  }
});

test('pack is deterministic: any input order gives one plan and one digest; ties break by key', () => {
  assert.deepEqual(
    pack(
      [
        { key: 'a', weight: 10 },
        { key: 'b', weight: 9 },
        { key: 'c', weight: 8 },
        { key: 'd', weight: 1 },
      ],
      2,
    ).plan,
    [
      ['a', 'd'],
      ['b', 'c'],
    ],
  );
  // Equal weights: the lower key goes first, into the lowest-numbered of the emptiest bins.
  assert.deepEqual(
    pack(
      [
        { key: 'y', weight: 5 },
        { key: 'x', weight: 5 },
        { key: 'z', weight: 5 },
      ],
      2,
    ).plan,
    [['x', 'z'], ['y']],
  );
  const next = random(11);
  const input = units(150, next);
  const first = pack(input, 10);
  for (let i = 0; i < 20; i++) {
    const again = pack(shuffle(input, next), 10);
    assert.deepEqual(again.plan, first.plan);
    assert.equal(planDigest(again.plan), planDigest(first.plan));
  }
  assert.match(planDigest(first.plan), /^[0-9a-f]{12}$/);
});

test('pack is bounded: the largest bin is at most the mean plus the largest unit', () => {
  const next = random(23);
  for (let round = 0; round < 200; round++) {
    const input = units(1 + Math.floor(next() * 400), next);
    const bins = 1 + Math.floor(next() * 12);
    const { load } = pack(input, bins);
    const total = input.reduce((sum, u) => sum + u.weight, 0);
    const largest = Math.max(...input.map((u) => u.weight));
    assert.ok(
      Math.max(...load) <= total / bins + largest + 1e-9,
      `round ${round}`,
    );
  }
});

test('pack on the committed e2e timings at 10 bins: the slowest bin within 5% of the mean', (t) => {
  const timings = JSON.parse(
    readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'),
  );
  // The numbered shards' corpus: the suite's two projects, not the @alone run.
  const input = Object.entries(timings.files)
    .filter(([key]) => !key.startsWith('desktop-alone|'))
    .map(([key, { seconds }]) => ({ key, weight: seconds }));
  if (input.length === 0) {
    // The bootstrap commit has no recorded timings yet: every test weighs the same.
    t.skip('no recorded e2e timings');
    return;
  }
  const { load } = pack(input, 10);
  const mean = load.reduce((a, b) => a + b, 0) / load.length;
  assert.ok(Math.max(...load) <= mean * 1.05, `${Math.max(...load)} v ${mean}`);
});

test('e2e weights: recorded seconds per test, the median for an unknown file, a count split with none', () => {
  const timings = {
    files: {
      'desktop|a.spec.ts': { seconds: 20, tests: 2 }, // 10 a test
      'desktop|b.spec.ts': { seconds: 30, tests: 10 }, // 3 a test
      'mobile|c.spec.ts': { seconds: 12, tests: 3 }, // 4 a test
      'desktop|gone.spec.ts': { seconds: 999, tests: 1 }, // not in this run
    },
  };
  const counts = {
    'desktop|a.spec.ts': 2,
    'desktop|b.spec.ts': 10,
    'mobile|c.spec.ts': 3,
    'desktop|new.spec.ts': 5,
  };
  const { perTest, unknown } = e2eWeights(timings, counts);
  assert.equal(perTest['desktop|a.spec.ts'], 10);
  assert.equal(perTest['desktop|b.spec.ts'], 3);
  assert.equal(perTest['mobile|c.spec.ts'], 4);
  // The median per-test seconds over the known files in this run (3, 4, 10).
  assert.equal(perTest['desktop|new.spec.ts'], 4);
  assert.deepEqual(unknown, ['desktop|new.spec.ts']);

  const empty = e2eWeights({ files: {} }, counts);
  for (const key of Object.keys(counts))
    assert.equal(empty.perTest[key], DEFAULT_TEST_SECONDS);
  assert.deepEqual(empty.unknown, Object.keys(counts).sort());
});

test('integration weights: recorded seconds plus a per-file cost; an unknown file the median plus it', () => {
  assert.equal(PER_FILE_SECONDS, 4);
  const timings = {
    files: { 'x/a.test.mjs': 10, 'x/b.test.mjs': 30, 'x/c.test.mjs': 50 },
  };
  const { weights, unknown } = integrationWeights(timings, [
    'x/a.test.mjs',
    'x/b.test.mjs',
    'x/c.test.mjs',
    'x/new.test.mjs',
  ]);
  assert.deepEqual(weights, {
    'x/a.test.mjs': 14,
    'x/b.test.mjs': 34,
    'x/c.test.mjs': 54,
    'x/new.test.mjs': 34,
  });
  assert.deepEqual(unknown, ['x/new.test.mjs']);
  const none = integrationWeights({ files: {} }, ['x/a.test.mjs']);
  assert.ok(none.weights['x/a.test.mjs'] > 0);
});

test('checkPartition names a missing, doubled or extra item, and an empty bin', () => {
  const items = ['a', 'b', 'c', 'd'];
  assert.doesNotThrow(() =>
    checkPartition(items, [
      ['a', 'c'],
      ['b', 'd'],
    ]),
  );
  assert.throws(
    () => checkPartition(items, [['a', 'c'], ['b']]),
    /missing.*\bd\b/,
  );
  assert.throws(
    () =>
      checkPartition(items, [
        ['a', 'c', 'd'],
        ['b', 'd'],
      ]),
    /two bins.*\bd\b/,
  );
  assert.throws(
    () =>
      checkPartition(items, [
        ['a', 'c', 'e'],
        ['b', 'd'],
      ]),
    /not in the input.*\be\b/,
  );
  assert.throws(
    () => checkPartition(items, [['a', 'b', 'c', 'd'], []]),
    /bin 2 is empty/,
  );
  assert.doesNotThrow(() =>
    checkPartition(['a'], [['a'], []], { allowEmptyBins: true }),
  );
});

/** A ledger as ci-shard-reporter.mjs writes it: `planned` and every result name the test. */
function ledger({
  shard = '3/10',
  planned,
  ended = planned,
  units = 50,
  bins = 10,
}) {
  return {
    shard,
    digest: 'abcdef012345',
    units,
    bins,
    corpus: 500,
    planned,
    ended: ended.map((t) => t.id),
    results: ended.map((t) => ({
      id: t.id,
      key: t.key,
      repeat: t.repeat,
      retry: 0,
      status: 'passed',
      ms: 100,
    })),
  };
}
const tests = (keys, repeats = 1) =>
  keys.flatMap((key) =>
    Array.from({ length: repeats }, (_, repeat) => ({
      id: `${key}#${repeat}`,
      key,
      repeat,
    })),
  );

test('checkLedger: a shard must have run its reporter, for its own shard, and run exactly what it planned', () => {
  const planned = tests(['desktop|a.spec.ts|one', 'desktop|a.spec.ts|two']);
  assert.deepEqual(
    checkLedger({ ledger: ledger({ planned }), shard: '3/10', exitCode: 0 }),
    [],
  );
  assert.throws(
    () => checkLedger({ ledger: undefined, shard: '3/10', exitCode: 0 }),
    (error) => error.message.includes(NO_REPORTER),
  );
  assert.match(NO_REPORTER, /shard reporter did not run/);
  assert.throws(
    () =>
      checkLedger({ ledger: ledger({ planned }), shard: '4/10', exitCode: 0 }),
    /3\/10.*4\/10/,
  );
  assert.throws(
    () =>
      checkLedger({
        ledger: ledger({ planned, ended: planned.slice(0, 1) }),
        shard: '3/10',
        exitCode: 0,
      }),
    /never ran.*two/,
  );
  const extra = ledger({ planned: planned.slice(0, 1), ended: planned });
  assert.throws(
    () => checkLedger({ ledger: extra, shard: '3/10', exitCode: 0 }),
    /not planned.*two/,
  );
  // An empty share is legitimate only when there are fewer units than shards.
  assert.throws(
    () =>
      checkLedger({
        ledger: ledger({ planned: [], units: 50, bins: 10 }),
        shard: '3/10',
        exitCode: 0,
      }),
    /no tests/,
  );
  assert.deepEqual(
    checkLedger({
      ledger: ledger({ planned: [], units: 1, bins: 2 }),
      shard: '3/10',
      exitCode: 0,
    }),
    [],
  );
});

test('checkLedger: with --repeat-each every planned test has all its repeats in this shard', () => {
  const five = tests(['desktop|a.spec.ts|one', 'desktop|a.spec.ts|two'], 5);
  assert.deepEqual(
    checkLedger({
      ledger: ledger({ planned: five }),
      shard: '3/10',
      repeatEach: 5,
      exitCode: 0,
    }),
    [],
  );
  const four = five.filter((t) => !(t.key.endsWith('two') && t.repeat === 4));
  assert.throws(
    () =>
      checkLedger({
        ledger: ledger({ planned: four }),
        shard: '3/10',
        repeatEach: 5,
        exitCode: 0,
      }),
    /two.*repeats 0,1,2,3/,
  );
});

test('checkLedger never throws for a stage that already failed: it reports', () => {
  const report = checkLedger({ ledger: undefined, shard: '3/10', exitCode: 1 });
  assert.ok(report.some((line) => line.includes(NO_REPORTER)));
  const planned = tests(['desktop|a.spec.ts|one', 'desktop|a.spec.ts|two']);
  const short = checkLedger({
    ledger: ledger({ planned, ended: planned.slice(0, 1) }),
    shard: '3/10',
    exitCode: 1,
  });
  assert.ok(short.some((line) => /never ran.*two/.test(line)));
});
