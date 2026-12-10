import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuMove } from '../src/components/dashboard/row-menu-keys.ts';

test('arrows skip disabled items and wrap', () => {
  const items = [true, false, false, false, false];
  assert.equal(menuMove(items, 4, 'ArrowDown'), 1);
  assert.equal(menuMove(items, 1, 'ArrowUp'), 4);
  assert.equal(menuMove(items, 1, 'ArrowDown'), 2);
});

test('Home and End land on enabled items', () => {
  const items = [true, false, false, false, true];
  assert.equal(menuMove(items, 2, 'Home'), 1);
  assert.equal(menuMove(items, 2, 'End'), 3);
});

test('other keys and an all-disabled menu do nothing', () => {
  assert.equal(menuMove([false, false], 0, 'a'), null);
  assert.equal(menuMove([true, true], 0, 'ArrowDown'), null);
  assert.equal(menuMove([true, true], 0, 'Home'), null);
});
