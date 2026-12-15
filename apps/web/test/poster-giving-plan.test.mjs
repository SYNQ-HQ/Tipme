import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceParts } from '../src/lib/poster-giving-plan.ts';

// The poster Plan's decisions (the Giving board's G12 on the base scene), as pure functions. The
// price is staff's, read from the server: whatever it is, it is drawn whole.

test('priceParts: the naira sign apart, the figure, and its length for the type size', () => {
  assert.deepEqual(priceParts('700000'), { figure: '7,000', length: 6 });
  assert.deepEqual(priceParts('550000'), { figure: '5,500', length: 6 });
  assert.deepEqual(priceParts('1250000'), { figure: '12,500', length: 7 });
  // Kobo are kept, never rounded away.
  assert.deepEqual(priceParts('500050'), { figure: '5,000.50', length: 9 });
});
