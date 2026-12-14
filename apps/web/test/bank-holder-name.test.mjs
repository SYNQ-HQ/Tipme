import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holderName, holderStatusLine } from '../src/lib/bank-holder-name.ts';

test('a stored name is shown trimmed, as the bank gave it', () => {
  assert.equal(holderName('  Chidi Okeke '), 'Chidi Okeke');
  assert.equal(holderName('SAVIOUR EKING'), 'SAVIOUR EKING');
});

test('no name stored: nothing, never a placeholder', () => {
  assert.equal(holderName(null), null);
  assert.equal(holderName(undefined), null);
  assert.equal(holderName(''), null);
  assert.equal(holderName('   '), null);
});

test('settings line: the name, a dot and the state; the state alone without a name', () => {
  assert.equal(
    holderStatusLine('Chidi Okeke', 'Verified'),
    'Chidi Okeke · Verified',
  );
  assert.equal(holderStatusLine(null, 'Verified'), 'Verified');
  assert.equal(holderStatusLine(undefined, 'Checking'), 'Checking');
});

test('no status yet (the bank-name check has not passed): the name alone, or nothing', () => {
  assert.equal(holderStatusLine('Chidi Okeke', ''), 'Chidi Okeke');
  assert.equal(holderStatusLine(null, ''), '');
});
