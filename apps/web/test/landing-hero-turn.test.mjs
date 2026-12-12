import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  TURN_STEP,
  clampTurn,
  turnLimits,
} from '../src/lib/landing/hero-turn.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('turnLimits: the widest turn each way from rest that keeps every turn on the way inside', () => {
  // Inside for -0.4..0.9 (a gap past 0.9 means the turn stops there even if it is fine again later).
  const ok = (a) => (a >= -0.4 && a <= 0.9) || a > 2;
  const { lo, hi } = turnLimits(ok);
  assert.ok(hi <= 0.9 && hi > 0.9 - TURN_STEP, `hi ${hi}`);
  assert.ok(lo >= -0.4 && lo < -0.4 + TURN_STEP, `lo ${lo}`);
  // Every turn inside the limits passes.
  for (let a = lo; a <= hi; a += 0.001) assert.ok(ok(a), `turn ${a}`);
});

test('turnLimits: room for a whole turn means no limit; no room at rest pins the scene at rest', () => {
  assert.deepEqual(
    turnLimits(() => true),
    { lo: -Infinity, hi: Infinity },
  );
  assert.deepEqual(
    turnLimits((a) => a !== 0 && false),
    { lo: 0, hi: 0 },
  );
});

test('clampTurn holds a turn inside the limits and leaves one inside them alone', () => {
  const lim = { lo: -0.5, hi: 0.3 };
  assert.equal(clampTurn(0.1, lim), 0.1);
  assert.equal(clampTurn(2, lim), 0.3);
  assert.equal(clampTurn(-2, lim), -0.5);
  assert.equal(clampTurn(5, { lo: -Infinity, hi: Infinity }), 5);
});

test('the scene holds the drag and the hover turn to the limits; the idle motion is untouched', () => {
  const scene = read('../src/components/landing/hero-scene.ts');
  assert.match(scene, /turnLimits\(/);
  assert.match(scene, /clampTurn\(yaw \+ px \* 0\.35, limits\)/);
  // Bob, spin and wobble are as before.
  assert.match(
    scene,
    /obj\.position\.y = u\.home\.y \+ Math\.sin\(t \* u\.speed \+ u\.phase\) \* 0\.22;/,
  );
  assert.match(
    scene,
    /u\.base\.y \+ Math\.sin\(t \* u\.speed \* 0\.6 \+ u\.phase\) \* 0\.35 \+ u\.spinAngle/,
  );
});
