import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MAX_BLEED, heroBleed } from '../src/lib/landing/hero-bleed.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('heroBleed: the room to the nearer window edge, capped at half the stage', () => {
  // 1440: stage 697..1320, 120px to the right edge.
  assert.equal(heroBleed(696.65, 623.35, 1440), 120);
  // 1920: 340px each side would fit, so the cap (half the stage) wins.
  assert.equal(heroBleed(936.65, 623.35, 1920), Math.floor(623.35 * MAX_BLEED));
  // 390: the stage spans the column, 20px of padding each side.
  assert.equal(heroBleed(20, 350, 390), 20);
  // Never negative, even if the stage already overflows.
  assert.equal(heroBleed(-4, 400, 390), 0);
});

test('the canvas is wider than the stage only: the scene keeps the stage’s framing', () => {
  const scene = read('../src/components/landing/hero-scene.ts');
  // The camera distance still comes from the stage's own width and height (the prototype's fit).
  assert.match(
    scene,
    /camera\.position\.set\(0, 0, Math\.max\(4\.5 \/ t, 4\.7 \/ \(t \* \(w \/ h\)\)\)\)/,
  );
  // The canvas is the stage plus the bleed on both sides, and the camera's aspect is the canvas's.
  assert.match(scene, /heroBleed\(/);
  assert.match(scene, /renderer\.setSize\(w \+ 2 \* bleed, h, false\)/);
  assert.match(scene, /camera\.aspect = \(w \+ 2 \* bleed\) \/ h/);
  // Taps and drags start on the stage (the canvas lets them through, so the wider canvas never
  // catches a press meant for the hero's text).
  assert.match(scene, /el\.addEventListener\('pointerdown', onDown\)/);
  const css = read('../src/components/landing/styles/hero.css');
  assert.match(css, /\.lp \.stage canvas \{[^}]*pointer-events: none/);
});
