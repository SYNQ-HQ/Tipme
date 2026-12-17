import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookSay, styleLocked } from '../src/lib/poster-giving-look.ts';

// The poster Look's decisions (the Giving board's G20), as pure functions. The styles, the
// accents, the plan lock and the preview are today's (useGivingLook, LookPreview).

test('lookSay: today’s lead with the board’s highlight', () => {
  assert.deepEqual(
    lookSay(
      'Your giving page wears one of TipMe’s finished styles. Free has Classic; Giving Pro unlocks the others.',
    ),
    {
      before:
        'Your giving page wears one of TipMe’s finished styles. Free has Classic; ',
      em: 'Giving Pro unlocks the others',
      after: '.',
    },
  );
});

test('styleLocked: on Free every style but Classic, as today', () => {
  assert.equal(styleLocked(false, 'classic'), false);
  assert.equal(styleLocked(false, 'journal'), true);
  assert.equal(styleLocked(true, 'journal'), false);
  assert.equal(styleLocked(true, 'classic'), false);
});
