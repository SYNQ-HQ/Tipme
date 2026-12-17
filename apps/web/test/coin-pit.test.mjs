import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as pit from '../src/lib/coin-pit.ts';
import { spawnCoins, stepCoins } from '../src/lib/coin-pit-physics.ts';

const { COIN_MINOR, MAX_COINS, PIT_MARGIN, coinCount, pitCoins, stillPile } =
  pit;

// The coin pit (plan 2026-12-12-dashboard-home-fidelity, Task 13; MOTION §5): one coin per ₦5,000.

/** A seeded random, so the physics is the same on every run. */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

test('coinCount: one coin per ₦5,000, rounded, at most 72, none for nothing', () => {
  assert.equal(COIN_MINOR, 500000);
  assert.equal(MAX_COINS, 72);
  assert.equal(coinCount('0'), 0);
  assert.equal(coinCount('499999'), 1);
  assert.equal(coinCount('200000'), 0);
  assert.equal(coinCount('1500000'), 3);
  assert.equal(coinCount('100000000'), 72);
  assert.equal(coinCount('-5'), 0);
  assert.equal(coinCount('not money'), 0);
});

test('spawnCoins: MOTION §5 sizes and symbols, above the pit', () => {
  const wide = spawnCoins(12, 800, seeded());
  assert.equal(wide.length, 12);
  for (const coin of wide) {
    assert.ok(coin.r >= 25 * 0.82 - 1e-9 && coin.r <= 25 * 1.18 + 1e-9);
    assert.ok(coin.y < 0);
    assert.equal(coin.vy, 0);
  }
  assert.deepEqual(
    wide.slice(0, 6).map((coin) => coin.s),
    ['₦', '₦', '₦', '$', '€', '£'],
  );
  assert.deepEqual(
    wide.map((coin, i) => (coin.k ? i : -1)).filter((i) => i >= 0),
    [3, 8],
  );
  const narrow = spawnCoins(3, 400, seeded());
  assert.ok(narrow.every((coin) => coin.r <= 17 * 1.18 + 1e-9));
});

test('stepCoins: coins stay inside the pit and come to rest on the floor', () => {
  const w = 800;
  const h = 340;
  const coins = spawnCoins(20, w, seeded());
  let firstHit = null;
  for (let i = 0; i < 600; i += 1) {
    const { hit } = stepCoins(coins, w, h, null);
    if (hit && firstHit === null) firstHit = i;
  }
  for (const coin of coins) {
    assert.ok(coin.x >= coin.r - 1e-6 && coin.x <= w - coin.r + 1e-6);
    assert.ok(coin.y <= h - coin.r + 1e-6);
  }
  assert.notEqual(firstHit, null, 'a landing coin makes a sound');
});

test('stepCoins: the first hard landing is a hit', () => {
  const coin = { x: 100, y: 318, vx: 0, vy: 12, r: 20, s: '₦', a: 0, k: false };
  assert.equal(stepCoins([coin], 800, 340, null).hit, true);
  assert.ok(coin.y <= 320 && coin.vy < 12);
  // A coin resting on the floor makes no sound.
  const resting = {
    x: 100,
    y: 320,
    vx: 0,
    vy: 0,
    r: 20,
    s: '₦',
    a: 0,
    k: false,
  };
  assert.equal(stepCoins([resting], 800, 340, null).hit, false);
});

test('stepCoins: a coin being dragged is not moved by the step', () => {
  const held = { x: 200, y: 50, vx: 0, vy: 0, r: 20, s: '₦', a: 0, k: false };
  const other = { x: 210, y: 55, vx: 0, vy: 0, r: 20, s: '$', a: 0, k: false };
  stepCoins([held, other], 800, 340, held);
  assert.equal(held.x, 200);
  assert.equal(held.y, 50);
  assert.notEqual(other.x, 210);
});

test('stillPile: a still pile whose bottom row rests on the floor', () => {
  const w = 800;
  const h = 340;
  const pile = stillPile(30, w, h, seeded());
  assert.equal(pile.length, 30);
  const bottom = pile.filter(
    (coin) => Math.abs(coin.y - (h - PIT_MARGIN - coin.r)) <= 1,
  );
  assert.ok(bottom.length > 0);
  for (const coin of pile) {
    assert.ok(coin.x >= coin.r - 1e-6 && coin.x <= w - coin.r + 1e-6);
    assert.ok(coin.y <= h - coin.r + 1);
    assert.equal(coin.vx, 0);
    assert.equal(coin.vy, 0);
  }
});

test('a hidden balance draws no coins (review I-2)', () => {
  assert.equal(pitCoins('2400000', false), coinCount('2400000'));
  assert.ok(pitCoins('2400000', false) > 0);
  assert.equal(pitCoins('2400000', true), 0);
});

test("the physics stays out of Home's first load (review M-1)", () => {
  // Only the lazily imported run module reaches spawnCoins/stepCoins.
  assert.equal('stepCoins' in pit, false);
  assert.equal('spawnCoins' in pit, false);
  const read = (path) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const shell = read('components/dashboard-poster/lower/coin-pit.tsx');
  assert.doesNotMatch(shell, /coin-pit-physics|^import[^\n]*coin-pit-run/m);
  assert.match(shell, /import\(\s*'\.\/coin-pit-run'\s*\)/);
  assert.match(
    read('components/dashboard-poster/lower/coin-pit-run.ts'),
    /from '@\/lib\/coin-pit-physics'/,
  );
});

test('stillPile: a small pile sits in the middle of the floor, clear of the rounded corners', () => {
  const w = 1200;
  const h = 340;
  const pile = stillPile(3, w, h, seeded());
  const mid = pile.reduce((sum, coin) => sum + coin.x, 0) / pile.length;
  assert.ok(Math.abs(mid - w / 2) < 40, `the pile is centred (${mid})`);
  // The pit's corners are 40px round: no coin sits in them.
  for (const coin of pile)
    assert.ok(coin.x - coin.r >= 40 && coin.x + coin.r <= w - 40);
});

// A resize used to spawn every coin again above the pit, so a phone's toolbar hiding on scroll (a
// height-only resize) or a full-page screenshot emptied a pit whose coins had landed.
test('refitCoins: a resize keeps the coins where they lay, inside the new walls', async () => {
  const { refitCoins } = await import('../src/lib/coin-pit-physics.ts');
  const coins = [
    { x: 300, y: 290, vx: 0, vy: 0, r: 25, s: '₦', a: 0, k: false },
    { x: 1150, y: 290, vx: 0, vy: 0, r: 25, s: '₦', a: 0, k: false },
  ];
  const same = refitCoins(coins, 1200, 340);
  assert.equal(same, coins);
  assert.deepEqual(
    same.map((c) => [c.x, c.y]),
    [
      [300, 290],
      [1150, 290],
    ],
  );
  const narrower = refitCoins(coins, 800, 300);
  assert.equal(narrower.length, 2);
  for (const c of narrower) {
    assert.ok(c.x >= c.r && c.x <= 800 - c.r);
    assert.ok(c.y <= 300 - c.r);
  }
});

test('the live pit refits on a resize instead of spawning the coins again', () => {
  const run = readFileSync(
    new URL(
      '../src/components/dashboard-poster/lower/coin-pit-run.ts',
      import.meta.url,
    ),
    'utf8',
  );
  const resize = run.slice(
    run.indexOf('const resize ='),
    run.indexOf('const visibility ='),
  );
  assert.ok(resize.length > 0);
  assert.doesNotMatch(resize, /spawnCoins/);
  assert.match(resize, /refitCoins/);
});

// PR #486 review (14 Dec 2026): coins settled on the pit's very bottom edge, and at 1440 the
// right-most coin sat half outside the box, over the tape below. They rest inside, with a margin.
test('the pit keeps a margin: coins rest inside the box, clear of its edges and corners', () => {
  assert.equal(PIT_MARGIN, 24);
  const inside = (coins, w, h, what) => {
    for (const coin of coins) {
      assert.ok(
        coin.x - coin.r >= PIT_MARGIN - 1e-6,
        `${what}: left ${coin.x}`,
      );
      assert.ok(
        coin.x + coin.r <= w - PIT_MARGIN + 1e-6,
        `${what}: right ${coin.x}`,
      );
      assert.ok(
        coin.y + coin.r <= h - PIT_MARGIN + 1e-6,
        `${what}: floor ${coin.y}`,
      );
    }
  };
  // A desktop pit (1200 × 340, 40px corners) and a phone one (358 × 280, 30px corners).
  for (const [w, h] of [
    [1200, 340],
    [358, 280],
  ]) {
    const live = spawnCoins(30, w, seeded());
    for (let i = 0; i < 900; i += 1) stepCoins(live, w, h, null);
    inside(live, w, h, `live ${w}`);
    // The pile lands on the raised floor, not the box's edge.
    assert.ok(
      live.some((coin) => Math.abs(coin.y + coin.r - (h - PIT_MARGIN)) <= 1),
      `live ${w}: some coin rests on the floor`,
    );
    const still = stillPile(30, w, h, seeded());
    inside(still, w, h, `still ${w}`);
    assert.ok(
      still.some((coin) => Math.abs(coin.y + coin.r - (h - PIT_MARGIN)) <= 1),
      `still ${w}: the bottom row rests on the floor`,
    );
  }
  // A coin thrown hard at a wall stops at the margin, not the edge.
  const thrown = {
    x: 1100,
    y: 200,
    vx: 80,
    vy: 30,
    r: 25,
    s: '₦',
    a: 0,
    k: false,
  };
  stepCoins([thrown], 1200, 340, null);
  inside([thrown], 1200, 340, 'thrown');
});
