import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  categoriesSay,
  confirmTone,
} from '../src/lib/poster-giving-categories.ts';

// The poster Categories' decisions (the Giving board's G16 under the Giving home's "Set up."), as
// pure functions. Every word is today's (GIVING_COPY.setup.categories).

test('categoriesSay: today’s lead, with the board’s highlight on “Givers choose one”', () => {
  assert.deepEqual(
    categoriesSay(
      'Givers choose one of these on your giving page. Hidden ones stay set up but don’t show.',
    ),
    {
      before: '',
      em: 'Givers choose one',
      after:
        ' of these on your giving page. Hidden ones stay set up but don’t show.',
    },
  );
  // A branch admin's lead has no highlight on the board: it stays whole and plain.
  assert.deepEqual(
    categoriesSay(
      'The organisation’s categories show at Ikeja too. You can add categories that show only at Ikeja.',
    ),
    {
      before:
        'The organisation’s categories show at Ikeja too. You can add categories that show only at Ikeja.',
      em: '',
      after: '',
    },
  );
});

test('confirmTone: Archive asks on an unsure slip, Delete on an error slip (board G16.4, G16.5)', () => {
  assert.equal(confirmTone('archive'), 'unsure');
  assert.equal(confirmTone('delete'), 'error');
});
