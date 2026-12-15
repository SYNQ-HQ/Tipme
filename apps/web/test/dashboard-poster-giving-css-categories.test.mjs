import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyIn } from './giving-poster-css.mjs';

// The poster Giving's G16 Categories sheet (the Giving board, 15 Dec 2026): its own values. Its
// body also carries .dpglist for the rows, pills and slips.

const NAME = 'poster-giving-categories.css';
const bodyOf = bodyIn(NAME);

test('G16: each icon in purple; More is a round 44px key (board .iconbtn)', () => {
  assert.match(bodyOf('.dpg .dpgcat-ic'), /color:\s*var\(--hl\)/);
  const more = bodyOf('.dpg .dpgcat .row-menu__button');
  assert.match(more, /width:\s*44px/);
  assert.match(more, /min-height:\s*44px/);
  assert.match(more, /border-radius:\s*50%/);
  assert.match(more, /background:\s*var\(--chip\)/);
});

test('G16: the menu is a card under its key, each item a 44px row', () => {
  const list = bodyOf('.dpg .dpgcat .row-menu__list');
  assert.match(list, /background:\s*var\(--card2\)/);
  assert.match(list, /box-shadow:\s*inset 0 0 0 1\.5px var\(--dpgt-fld\)/);
  assert.match(bodyOf('.dpg .dpgcat .row-menu__item'), /min-height:\s*44px/);
});
