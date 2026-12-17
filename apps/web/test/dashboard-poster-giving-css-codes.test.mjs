import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocks, bodyIn, assertTall, read } from './giving-poster-css.mjs';

// The poster Giving's G10 Print your codes sheet (the Giving board, 15 Dec 2026): its own values.
// The rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-codes.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dp-pill.dpgc-pill',
    '.dpg .dp-pill.dpgc-ghost',
    '.dpg .dpgc-chk',
  ]);
});

test('G10 Print your codes: the board’s lilac values, its purple chip, Print and Back', () => {
  const root = bodyOf('.dpg.dpgc.dpgc.dp');
  // Under 4.5:1 on the lilac with the frame's: the board's lilac --hl and --mute.
  assert.match(root, /--hl:\s*#6424d6/);
  assert.match(root, /--mute:\s*#5d4f7c/);
  assert.match(root, /--dpgc-fld:\s*#7e6fa0/);
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(bodyOf('.dpg.dpgc.dpgc .dp-chip'), /background:\s*#7a32f9/);
  assert.match(bodyOf('.dpg .dp-pill.dpgc-pill'), /height:\s*56px/);
  // Print is the board's purple pill (.pill.p), not the lilac scene's ink one.
  assert.match(bodyOf('.dpg .dp-pill.dpgc-pill'), /background:\s*#7a32f9/);
  assert.match(
    bodyOf('.dpg .dp-pill.dpgc-ghost'),
    /box-shadow:\s*inset 0 0 0 2px var\(--dpgc-fld\)/,
  );
  assert.match(
    bodyOf('.dpg.dpgc .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--fg\)/,
  );
  assert.match(bodyOf('.dpg .dpgc-chk input'), /accent-color:\s*#7a32f9/);
});

test('G10: the signs lean on screen only; on paper they are today’s sheets', () => {
  const all = blocks(read(NAME));
  const screen = all.filter((b) =>
    b.parents.some((p) => /^@media screen/.test(p)),
  );
  const lean = screen.find((b) => b.head === '.dpg .dpgc-sheet canvas');
  assert.ok(lean, 'the lean sits inside @media screen');
  assert.match(lean.body, /transform:\s*rotate\(var\(--r, -2deg\)\)/);
  // Nothing outside @media screen touches the sheets, so printing is today's.
  for (const b of all.filter((b) => !b.parents.length))
    assert.doesNotMatch(b.head, /dpgc-sheet/, b.head);
  // A phone never scrolls sideways: the columns are never wider than the screen.
  assert.match(
    screen.find((b) => b.head === '.dpg .dpgc-sheets').body,
    /minmax\(min\(250px, 100%\), 1fr\)/,
  );
});
