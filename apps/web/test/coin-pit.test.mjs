import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COIN_MINOR,
  MAX_COINS,
  coinCount,
  spawnCoins,
  stepCoins,
  stillPile,
} from '../src/lib/coin-pit.ts';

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
  const bottom = pile.filter((coin) => Math.abs(coin.y - (h - coin.r)) <= 1);
  assert.ok(bottom.length > 0);
  for (const coin of pile) {
    assert.ok(coin.x >= coin.r - 1e-6 && coin.x <= w - coin.r + 1e-6);
    assert.ok(coin.y <= h - coin.r + 1);
    assert.equal(coin.vx, 0);
    assert.equal(coin.vy, 0);
  }
});
