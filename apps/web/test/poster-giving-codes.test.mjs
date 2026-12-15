import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  codesBlock,
  codesSay,
  isGivingCodesPrintPath,
  signLean,
} from '../src/lib/poster-giving-codes.ts';

// The poster Print your codes' decisions (the Giving board's G10 on the lilac scene), as pure
// functions. The printed sheets themselves are today's.

test('isGivingCodesPrintPath: the print page only', () => {
  assert.equal(isGivingCodesPrintPath('/dashboard/giving/codes/print'), true);
  assert.equal(isGivingCodesPrintPath('/dashboard/giving/codes/print/'), true);
  assert.equal(isGivingCodesPrintPath('/dashboard/giving/codes'), false);
  assert.equal(isGivingCodesPrintPath('/dashboard/giving'), false);
  assert.equal(
    isGivingCodesPrintPath('/dashboard/business/codes/print'),
    false,
  );
  assert.equal(isGivingCodesPrintPath('/dashboard/qr/print'), false);
});

test('codesBlock: what stands in for the codes, as today’s page decides it', () => {
  // A failed read says so.
  assert.equal(codesBlock('failed'), 'failed');
  // Not verified yet: no code goes up that leads nowhere.
  assert.equal(codesBlock({ status: 'pending', codes: null }), 'notVerified');
  // Paused by TipMe (the board's own state, today's paused words).
  assert.equal(codesBlock({ status: 'suspended', codes: null }), 'paused');
  // Verified, but the codes did not load.
  assert.equal(codesBlock({ status: 'verified', codes: null }), 'failed');
  // Verified with codes: nothing stands in.
  assert.equal(codesBlock({ status: 'verified', codes: [] }), null);
});

test('codesSay: today’s sentence with the board’s highlight', () => {
  assert.deepEqual(
    codesSay(
      'lead',
      'One code per printed page. Each one leads to Grace Assembly on TipMe.',
      'Grace Assembly',
    ),
    {
      before: 'One code per printed page. Each one leads to ',
      em: 'Grace Assembly',
      after: ' on TipMe.',
    },
  );
  assert.equal(
    codesSay(
      'notVerified',
      'Your codes can be printed once TipMe has verified Grace Assembly, so no code goes up that leads nowhere.',
      'Grace Assembly',
    ).em,
    'no code goes up',
  );
  assert.equal(
    codesSay(
      'paused',
      'TipMe has paused Grace Assembly, so its codes can’t be printed right now.',
      'Grace Assembly',
    ).em,
    'can’t be printed',
  );
  assert.equal(
    codesSay('failed', 'Your codes didn’t load.', '').em,
    'didn’t load',
  );
  assert.deepEqual(codesSay('none', 'No codes to print.', ''), {
    before: 'No codes to print.',
    em: '',
    after: '',
  });
});

test('signLean: the board’s tilts, in turn', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map(signLean),
    [-2, 1.5, -1, 2, -1.5, -2],
  );
});
