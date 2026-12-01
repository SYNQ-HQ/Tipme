import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  revalidateAuthorised,
  revalidateTarget,
} from '../src/lib/revalidate-target.ts';

// The web's revalidate route (/api/revalidate): what the API's body asks to refresh. TipMe Giving
// (Task 8's ProfileRevalidator.revalidateGiving, ruling G-R17) sends `{ giving: slug }`.

const SECRET = 'e2e-only-revalidate-secret-32-characters!';

test('only the shared secret, at least 32 characters, authorises a refresh', () => {
  assert.equal(revalidateAuthorised(SECRET, SECRET), true);
  assert.equal(revalidateAuthorised('nope', SECRET), false);
  assert.equal(revalidateAuthorised(`${SECRET}x`, SECRET), false);
  assert.equal(revalidateAuthorised(undefined, SECRET), false);
  // An unset or short secret never authorises anything, even a matching one.
  assert.equal(revalidateAuthorised('', ''), false);
  assert.equal(revalidateAuthorised('short', 'short'), false);
});

test('{ giving } names an organisation slug, as the database checks it', () => {
  assert.deepEqual(revalidateTarget({ giving: 'grace-assembly' }), {
    giving: 'grace-assembly',
  });
  assert.deepEqual(revalidateTarget({ giving: 'abc' }), { giving: 'abc' });
  for (const giving of [
    'ab', // three to forty long
    'a'.repeat(41),
    'Grace-Assembly', // lower case only, as stored
    '-grace',
    'grace-',
    'grace assembly',
    'grace/../x',
    '',
    42,
    null,
  ])
    assert.equal(revalidateTarget({ giving }), null, String(giving));
});

test('{ business } and { handle } still answer as before', () => {
  assert.deepEqual(revalidateTarget({ business: 'yellow-chilli' }), {
    business: 'yellow-chilli',
  });
  assert.equal(revalidateTarget({ business: 'Yellow' }), null);
  assert.deepEqual(revalidateTarget({ handle: 'ada_99' }), {
    handle: 'ada_99',
  });
  assert.equal(revalidateTarget({ handle: 'ad' }), null);
  assert.equal(revalidateTarget({}), null);
  assert.equal(revalidateTarget(null), null);
});
