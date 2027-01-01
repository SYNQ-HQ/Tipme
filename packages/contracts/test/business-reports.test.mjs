import assert from 'node:assert/strict';
import test from 'node:test';
import { countChange, missingWords } from '../dist/index.js';

test('a report writes a thousand with its comma', () => {
  assert.equal(
    missingWords({ totalMinor: '0', missing: { counted: 1100, all: 1163 } }),
    'From 1,100 of 1,163 tips. The rest came on quiet days, and leaving them out keeps each person’s tips private.',
  );
  assert.equal(countChange({ n: 2400 }, { n: 1150 }), '1,250 more');
  assert.equal(countChange({ n: 8 }, { n: 15 }), '7 fewer');
  assert.equal(countChange({ n: 8 }, { n: 8 }), 'The same');
  assert.equal(countChange({ fewerThan: 3 }, { n: 8 }), null);
});
