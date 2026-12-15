import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  codeListBlock,
  codeListSay,
  SIGN_TILT,
} from '../src/lib/poster-giving-code-list.ts';

// The poster Codes section's decisions (the Giving board's G19, on the base scene under "Set up."),
// as pure functions. The codes, the signs and every word are today's (useGivingCodes).

test('codeListBlock: what stands in for the codes, in today’s order', () => {
  // Paused by TipMe first, whatever was read.
  assert.equal(
    codeListBlock({ status: 'suspended', origin: 'x', codes: [] }),
    'paused',
  );
  // Not verified yet: nothing is drawn.
  assert.equal(
    codeListBlock({ status: 'pending', origin: 'x', codes: undefined }),
    'notVerified',
  );
  // Verified, still reading (or the address not known yet).
  assert.equal(
    codeListBlock({ status: 'verified', origin: 'x', codes: undefined }),
    'loading',
  );
  assert.equal(
    codeListBlock({ status: 'verified', origin: null, codes: [] }),
    'loading',
  );
  // The read failed.
  assert.equal(
    codeListBlock({ status: 'verified', origin: 'x', codes: null }),
    'failed',
  );
  // Nothing in force.
  assert.equal(
    codeListBlock({ status: 'verified', origin: 'x', codes: [] }),
    'empty',
  );
  // Codes to show.
  assert.equal(
    codeListBlock({ status: 'verified', origin: 'x', codes: [{}] }),
    null,
  );
});

test('codeListSay: today’s sentences with the board’s highlight', () => {
  assert.deepEqual(
    codeListSay(
      'lead',
      'Print these where people give. Each one opens your giving page at the right place, and never needs reprinting when you rename a category.',
    ),
    {
      before:
        'Print these where people give. Each one opens your giving page at the right place, and ',
      em: 'never needs reprinting',
      after: ' when you rename a category.',
    },
  );
  assert.deepEqual(
    codeListSay(
      'notVerified',
      'Your codes can be printed once TipMe has verified Grace, so no code goes up that leads nowhere.',
    ).em,
    'no code goes up',
  );
  assert.deepEqual(
    codeListSay(
      'paused',
      'TipMe has paused Grace, so its codes can’t be printed right now.',
    ).em,
    'can’t be printed',
  );
  // Words that changed keep the sentence whole, unhighlighted.
  assert.deepEqual(codeListSay('lead', 'Something else.'), {
    before: 'Something else.',
    em: '',
    after: '',
  });
});

test('the sign on paper leans as the board’s does', () => {
  assert.equal(SIGN_TILT, -3);
});
