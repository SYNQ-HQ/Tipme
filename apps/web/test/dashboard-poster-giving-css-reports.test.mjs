import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall } from './giving-poster-css.mjs';

// The poster Giving's G5 Reports sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-reports.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, ['.dpg .dp-pill.dpgr-sm']);
});

test('G5 Reports: the purple scene’s darker chip track, the papers, a Free lock that stays readable', () => {
  const root = bodyOf('.dpg.dpgr');
  // White on the frame's lighter track would fall under 4.5:1; the board's darker one instead.
  assert.match(root, /--chip:\s*rgba\(11, 11, 11, 0\.28\)/);
  assert.match(root, /--sub:\s*rgba\(255, 255, 255, 0\.9\)/);
  const word = bodyOf('.dpg .dpgr-word');
  assert.match(word, /clamp\(64px, 15vw, 230px\)/);
  assert.match(word, /font-weight:\s*500/);
  assert.match(word, /letter-spacing:\s*-0\.065em/);
  const doc = bodyOf('.dpg .dpgr-doc');
  assert.match(doc, /background:\s*#fffdf9/);
  // Straight, as the board's papers come to rest.
  assert.doesNotMatch(doc, /transform/);
  assert.match(bodyOf('.dpg .dpgr-docs'), /minmax\(min\(260px, 100%\), 1fr\)/);
  // Free: no opacity on the paper itself (its words would fall under 4.5:1); paper and clip fade.
  const lock = bodyOf('.dpg .dpgr-lock .dpgr-doc');
  assert.doesNotMatch(lock, /opacity/);
  assert.match(lock, /color-mix\(in srgb, #fffdf9 50%, #7a32f9\)/);
  assert.match(bodyOf('.dpg .dpgr-lock .dpgr-doc p'), /color:\s*#34312c/);
  assert.match(bodyOf('.dpg .dpgr-pro'), /font-size:\s*13px/);
  // The pill's white focus ring would vanish on paper.
  assert.match(
    bodyOf('.dpg .dpgr-doc .dp-pill:focus-visible'),
    /outline-color:\s*#0b0b0b/,
  );
});
