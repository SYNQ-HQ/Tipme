import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MAX_BLEED, heroBleed } from '../src/lib/landing/hero-bleed.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('heroBleed: each side takes its own room to the window edge, capped per side', () => {
  // 1440: stage 697..1320: 697px of room on the left (capped), 120px on the right.
  assert.deepEqual(heroBleed(696.65, 623.35, 1440), {
    left: Math.floor(623.35 * MAX_BLEED),
    right: 120,
  });
  // 1024: the copy column is on the left, so the left side has far more room than the right.
  const narrow = heroBleed(500, 504, 1024);
  assert.equal(narrow.right, 20);
  assert.ok(narrow.left > 200, 'the left side uses its own room');
  // 390: the stage spans the column, 20px of padding each side.
  assert.deepEqual(heroBleed(20, 350, 390), { left: 20, right: 20 });
  // Never negative, even if the stage already overflows.
  assert.deepEqual(heroBleed(-4, 400, 390), { left: 0, right: 0 });
});

test('the canvas is wider than the stage only: the scene keeps the stage’s framing', () => {
  const scene = read('../src/components/landing/hero-scene.ts');
  // The camera distance still comes from the stage's own width and height (the prototype's fit).
  assert.match(
    scene,
    /camera\.position\.set\(0, 0, Math\.max\(4\.5 \/ t, 4\.7 \/ \(t \* \(w \/ h\)\)\)\)/,
  );
  // The canvas is the stage plus each side's own bleed. The camera frames a canvas wide enough for
  // the larger side on both, and draws only the part this canvas covers (a view offset), so the
  // stage's part renders exactly as it would with an even bleed.
  assert.match(scene, /heroBleed\(/);
  assert.match(scene, /renderer\.setSize\(w \+ left \+ right, h, false\)/);
  assert.match(scene, /camera\.aspect = \(w \+ 2 \* side\) \/ h/);
  assert.match(
    scene.replace(/\s+/g, ' '),
    /camera\.setViewOffset\( w \+ 2 \* side, h, side - left, 0, w \+ left \+ right, h, \)/,
  );
  // Taps and drags start on the stage (the canvas lets them through, so the wider canvas never
  // catches a press meant for the hero's text).
  assert.match(scene, /el\.addEventListener\('pointerdown', onDown\)/);
  const css = read('../src/components/landing/styles/hero.css');
  assert.match(css, /\.lp \.stage canvas \{[^}]*pointer-events: none/);
});
