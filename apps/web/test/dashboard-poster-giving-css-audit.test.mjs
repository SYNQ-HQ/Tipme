import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G9 Audit log sheet (the Giving board, 15 Dec 2026): its own values. Its root
// also carries Transactions' .dpgt (the base), so its head, slip, failed read and Show more are
// checked there. The rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-audit.css';
const bodyOf = bodyIn(NAME);

test('G9 Audit log: a quiet list, the action bold, who and when muted, a hairline between', () => {
  assert.match(bodyOf('.dpg .dpga-rows'), /list-style:\s*none/);
  assert.match(
    bodyOf('.dpg .dpga-rows li'),
    /border-top:\s*1px solid var\(--line\)/,
  );
  assert.match(bodyOf('.dpg .dpga-rows li:first-child'), /border-top:\s*0/);
  assert.match(bodyOf('.dpg .dpga-rows strong'), /font-weight:\s*700/);
  const by = bodyOf('.dpg .dpga-rows span');
  assert.match(by, /color:\s*var\(--mute\)/);
  assert.match(by, /font-size:\s*13\.5px/);
  // A long name with no spaces wraps inside the card at 390px.
  assert.match(by, /overflow-wrap:\s*anywhere/);
});
