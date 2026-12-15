import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn, assertTall } from './giving-poster-css.mjs';

// The poster Giving's G8 Register an organisation sheet (the Giving board, 15 Dec 2026): its own
// values. Its root also carries Transactions' .dpgt (the base), so its fields and status line are
// checked there. The rules for every Giving sheet are in dashboard-poster-giving-css.test.mjs.

const NAME = 'poster-giving-register.css';
const bodyOf = bodyIn(NAME);

test('every control is at least 44px tall', () => {
  assertTall(assert, NAME, ['.dpg .dp-pill.dpgn-pill']);
});

test('G8 Register: the board’s groups, a refused field in red with its words, a roomy About box', () => {
  assert.match(bodyOf('.dpg .dpgn-form'), /gap:\s*22px/);
  const legend = bodyOf('.dpg .dpgn-fs legend');
  assert.match(legend, /font-weight:\s*800/);
  assert.match(legend, /font-size:\s*15px/);
  // A refused field keeps its red edge while focused, as the board's .inp.bad.
  assert.match(
    bodyOf('.dpg .dpgn-bad:focus'),
    /box-shadow:\s*inset 0 0 0 2px var\(--bad\)/,
  );
  const error = bodyOf('.dpg .dpgn-err');
  assert.match(error, /color:\s*var\(--bad\)/);
  assert.match(error, /font-size:\s*13\.5px/);
  assert.match(bodyOf('.dpg .dpgn-ta'), /resize:\s*vertical/);
  // The slip's words stack under its title (the shared slip's p grows sideways otherwise).
  assert.match(bodyOf('.dpg .dpgn-sliptxt p'), /flex:\s*none/);
});
