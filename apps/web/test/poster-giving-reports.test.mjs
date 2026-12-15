import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isGivingReportsPath,
  sayParts,
} from '../src/lib/poster-giving-reports.ts';

// The poster Reports' decisions (the Giving board's G5 on the purple scene), as pure functions.

test('isGivingReportsPath: Reports only, never the other Giving pages', () => {
  assert.equal(isGivingReportsPath('/dashboard/giving/reports'), true);
  assert.equal(isGivingReportsPath('/dashboard/giving/reports/'), true);
  assert.equal(isGivingReportsPath('/dashboard/giving'), false);
  assert.equal(isGivingReportsPath('/dashboard/giving/transactions'), false);
  assert.equal(isGivingReportsPath('/dashboard/reports'), false);
  assert.equal(isGivingReportsPath('/dashboard/giving/reports/x'), false);
});

test('sayParts: the board’s highlight inside today’s sentence, the words unchanged', () => {
  assert.deepEqual(
    sayParts(
      'Your giving as PDF or Excel, for your records and meetings. Confirmed gifts only.',
      'Confirmed gifts only.',
    ),
    {
      before: 'Your giving as PDF or Excel, for your records and meetings. ',
      em: 'Confirmed gifts only.',
      after: '',
    },
  );
  assert.deepEqual(
    sayParts(
      'Your reports cover the branch you look after.',
      'the branch you look after',
    ),
    {
      before: 'Your reports cover ',
      em: 'the branch you look after',
      after: '.',
    },
  );
  assert.deepEqual(
    sayParts('PDF and Excel reports are part of Giving Pro.', 'Giving Pro'),
    {
      before: 'PDF and Excel reports are part of ',
      em: 'Giving Pro',
      after: '.',
    },
  );
  // Words that change later lose the highlight, never a word.
  assert.deepEqual(sayParts('Something else.', 'Giving Pro'), {
    before: 'Something else.',
    em: '',
    after: '',
  });
});
