import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CODE_LENGTH,
  backspaceAt,
  cellsFromValue,
  enterDigits,
  valueOfCells,
} from '../src/lib/code-boxes.ts';

// The six-box code sheet's logic (SCREENS.md §8: "code sent (six-box code entry in a sheet)"):
// pure, so the keys, paste and autofill rules are checked without a browser.

const empty = () => Array(CODE_LENGTH).fill('');

test('a digit fills its box and moves on to the next', () => {
  const r = enterDigits(empty(), 0, '4');
  assert.deepEqual(r.cells, ['4', '', '', '', '', '']);
  assert.equal(r.focus, 1);
});

test('the last box keeps the focus', () => {
  const r = enterDigits(['1', '2', '3', '4', '5', ''], 5, '6');
  assert.equal(valueOfCells(r.cells), '123456');
  assert.equal(r.focus, 5);
});

test('letters and symbols are ignored', () => {
  const r = enterDigits(empty(), 2, 'a');
  assert.deepEqual(r.cells, empty());
  assert.equal(r.focus, 2);
});

test('typing over a filled box replaces it, whichever side the new digit lands', () => {
  const cells = ['1', '2', '', '', '', ''];
  assert.equal(enterDigits(cells, 1, '27').cells[1], '7');
  assert.equal(enterDigits(cells, 1, '72').cells[1], '7');
  assert.equal(enterDigits(cells, 1, '22').cells[1], '2');
});

test('a pasted six digits fills every box, from whichever box it lands in', () => {
  const r = enterDigits(empty(), 3, '123456');
  assert.equal(valueOfCells(r.cells), '123456');
  assert.equal(r.focus, 5);
});

test('a paste with a space or a dash keeps only the digits', () => {
  assert.equal(
    valueOfCells(enterDigits(empty(), 0, '123 456').cells),
    '123456',
  );
  assert.equal(
    valueOfCells(enterDigits(empty(), 0, '123-456').cells),
    '123456',
  );
});

test('a shorter paste fills from the box it lands in and stops at the end', () => {
  const r = enterDigits(empty(), 2, '789');
  assert.deepEqual(r.cells, ['', '', '7', '8', '9', '']);
  assert.equal(r.focus, 5);
  assert.equal(enterDigits(empty(), 4, '789').cells[5], '8');
});

test('a paste longer than six keeps the first six', () => {
  assert.equal(
    valueOfCells(enterDigits(empty(), 0, '12345678').cells),
    '123456',
  );
});

test('backspace clears a filled box and stays in it', () => {
  const r = backspaceAt(['1', '2', '3', '', '', ''], 2);
  assert.deepEqual(r.cells, ['1', '2', '', '', '', '']);
  assert.equal(r.focus, 2);
});

test('backspace in an empty box goes back and clears the one before', () => {
  const r = backspaceAt(['1', '2', '', '', '', ''], 2);
  assert.deepEqual(r.cells, ['1', '', '', '', '', '']);
  assert.equal(r.focus, 1);
});

test('backspace in the first empty box does nothing', () => {
  const r = backspaceAt(empty(), 0);
  assert.deepEqual(r.cells, empty());
  assert.equal(r.focus, 0);
});

test('the value is the digits in order, and reads back into boxes', () => {
  assert.equal(valueOfCells(['1', '2', '', '4', '', '']), '124');
  assert.deepEqual(cellsFromValue('1234'), ['1', '2', '3', '4', '', '']);
  assert.deepEqual(cellsFromValue('12x34567'), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(cellsFromValue(''), empty());
});
