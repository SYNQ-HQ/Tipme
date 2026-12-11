import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BOB,
  FRAME_H,
  FRAME_W,
  REACH,
  SPOTS,
  TAN,
  bodiesFor,
  fitCamera,
  printGap,
  printOf,
  printReachX,
  sphereImage,
} from '../src/lib/landing/hero-layout.ts';

// Stage shapes from a 390px phone (350 x 420) to a 2560px desktop (623 x 720) and beyond.
const ASPECTS = [0.5, 0.6, 0.75, 0.83, 0.87, 1, 1.2, 1.6, 2.2];
const MARGIN = 0.04;

test('a sphere straight ahead images as a circle of radius tan(asin(r / d))', () => {
  const c = sphereImage(0, 0, 0, 1, 10);
  assert.equal(c.x, 0);
  assert.equal(c.y, 0);
  assert.ok(Math.abs(c.r - Math.tan(Math.asin(0.1))) < 1e-12);
});

test('an off-centre sphere images inside its circle (every sampled point of the sphere)', () => {
  const [x, y, z, r, cam] = [3.2, -1.7, -2, 1.1, 15];
  const c = sphereImage(x, y, z, r, cam);
  for (let i = 0; i < 400; i++) {
    const u = Math.acos(2 * ((i * 0.618) % 1) - 1);
    const v = i * 2.399;
    const px = x + r * Math.sin(u) * Math.cos(v);
    const py = y + r * Math.sin(u) * Math.sin(v);
    const pz = z + r * Math.cos(u);
    const d = cam - pz;
    assert.ok(Math.hypot(px / d - c.x, py / d - c.y) <= c.r + 1e-9);
  }
});

test('every object stays clear of the left and right edges at every stage shape', () => {
  const bodies = bodiesFor();
  for (const aspect of ASPECTS) {
    const z = fitCamera(bodies, aspect, MARGIN);
    for (const b of bodies)
      assert.ok(
        printReachX(printOf(b, z)) <= TAN * aspect * (1 - MARGIN) + 1e-9,
        `${b.kind} at aspect ${aspect}`,
      );
  }
});

test('no object ever passes in front of another, at every stage shape', () => {
  const bodies = bodiesFor();
  for (const aspect of ASPECTS) {
    const z = fitCamera(bodies, aspect, MARGIN);
    const prints = bodies.map((b) => printOf(b, z));
    for (let i = 0; i < prints.length; i++)
      for (let j = i + 1; j < prints.length; j++)
        assert.ok(
          printGap(prints[i], prints[j]) > 0,
          `${prints[i].kind} and ${prints[j].kind} at aspect ${aspect}`,
        );
  }
});

test('the prototype’s framing is kept: never closer than it, and only further back when needed', () => {
  const bodies = bodiesFor();
  for (const aspect of ASPECTS) {
    const proto = Math.max(FRAME_H / TAN, FRAME_W / (TAN * aspect));
    const z = fitCamera(bodies, aspect, MARGIN);
    assert.ok(z >= proto - 1e-9, `aspect ${aspect}`);
  }
  // A stage as wide as a desktop's needs no step back at all.
  assert.equal(fitCamera(bodies, 0.87, MARGIN), FRAME_W / (TAN * 0.87));
});

test('a larger measured reach makes the fit more careful, never less', () => {
  const base = bodiesFor();
  const big = bodiesFor({ heart: REACH.heart * 1.5 });
  assert.ok(big[0].r > base[0].r);
  assert.ok(fitCamera(big, 0.6) >= fitCamera(base, 0.6));
  const small = bodiesFor({ heart: 0.1 });
  assert.equal(small[0].r, base[0].r);
});

test('the layout has the eight objects, and the bob is the scene’s', () => {
  assert.deepEqual(SPOTS.map((s) => s.kind).sort(), [
    'bell',
    'coin',
    'coinDark',
    'coinLight',
    'coinThird',
    'heart',
    'lock',
    'qr',
  ]);
  const scene = readFileSync(
    new URL('../src/components/landing/hero-scene.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    scene,
    new RegExp(`Math\\.sin\\(t \\* u\\.speed \\+ u\\.phase\\) \\* ${BOB}`),
  );
  // The scene turns objects in place; the group they sit in never turns (it would swing them
  // out of their clear space).
  assert.doesNotMatch(scene, /rig\.rotation\.[xy]\s*[+]?=/);
  assert.match(scene, /fitCamera\(/);
});
