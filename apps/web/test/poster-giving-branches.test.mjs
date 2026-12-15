import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchesSay } from '../src/lib/poster-giving-branches.ts';

// The poster Branches' decisions (the Giving board's G17 under the Giving home's "Set up."), as
// pure functions. Every word is today's (GIVING_COPY.setup.branches).

const ON =
  'Branches are on: givers choose a branch, and each branch has its own page and code.';
const OFF =
  'Branches are off: givers see one page for the whole organisation. Branches you add are kept.';
const PRO =
  'Branches are part of Giving Pro. Each branch gets its own giving page, QR code and branch admins.';

test('branchesSay: the board’s highlight in each of today’s three leads', () => {
  assert.deepEqual(branchesSay(ON), {
    before: 'Branches are on: givers choose a branch, and each branch has ',
    em: 'its own page and code',
    after: '.',
  });
  assert.deepEqual(branchesSay(OFF), {
    before: 'Branches are off: givers see ',
    em: 'one page',
    after: ' for the whole organisation. Branches you add are kept.',
  });
  assert.deepEqual(branchesSay(PRO), {
    before: 'Branches are part of ',
    em: 'Giving Pro',
    after: '. Each branch gets its own giving page, QR code and branch admins.',
  });
});

test('branchesSay: words that hold none of them stay whole and plain', () => {
  assert.deepEqual(branchesSay('Something else.'), {
    before: 'Something else.',
    em: '',
    after: '',
  });
});
