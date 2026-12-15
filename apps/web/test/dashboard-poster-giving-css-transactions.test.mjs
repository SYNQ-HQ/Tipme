import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall, blocks, read } from './giving-poster-css.mjs';

// The poster Giving's G3 Transactions sheet (the Giving board, 15 Dec 2026): its own values. The rules
// for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-transactions.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, [
    '.dpg .dpgt-back',
    '.dpg .dpgt-pill-ghost',
    '.dpg .dp-pill.dpgt-sm',
    '.dpg .dpgt-inp',
  ]);
});

test('G3 Transactions: the base scene, light and dark, with the board’s fields, table and tags', () => {
  const root = bodyOf('.dpg.dpgt.dpgt.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  // Under 4.5:1 on the frame's own: the board's base values.
  assert.match(root, /--ok:\s*#137a3f/);
  assert.match(root, /--warn:\s*#9a4405/);
  assert.match(root, /--dpgt-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgt.dpgt.dp");
  assert.match(dark, /--dpgt-fld:\s*#77736c/);
  assert.match(dark, /color-scheme:\s*dark/);
  const field = bodyOf('.dpg .dpgt-inp');
  assert.match(field, /border-radius:\s*16px/);
  assert.match(field, /box-shadow:\s*inset 0 0 0 1\.5px var\(--dpgt-fld\)/);
  assert.match(bodyOf('.dpg .dpgt-tag'), /height:\s*24px/);
  assert.match(bodyOf('.dpg .dpgt-tag-bad'), /color:\s*var\(--bad\)/);
  assert.match(bodyOf('.dpg .dpgt-tag-warn'), /color:\s*var\(--warn\)/);
  // The shared pill's white ring would vanish on cream: the scene's own colour instead.
  assert.match(
    bodyOf('.dpg.dpgt .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
});

test('G3 Transactions: a phone stacks each gift as a card, so the table never scrolls the page', () => {
  const all = blocks(read(NAME));
  const phone = all.filter((b) =>
    b.parents.some((p) => /max-width:\s*700px/.test(p)),
  );
  const rowRule = phone.find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpg .dpgt-table tbody tr'),
  );
  assert.ok(rowRule, 'the phone rule for a row');
  assert.match(rowRule.body, /display:\s*grid/);
  const label = phone.find((b) =>
    b.head
      .split(',')
      .some((s) => s.trim() === '.dpg .dpgt-table tbody td::before'),
  );
  assert.match(label.body, /content:\s*attr\(data-label\)/);
});
