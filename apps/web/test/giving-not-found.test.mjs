import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingMissOf } from '../src/lib/giving/not-found.ts';

// TipMe Giving, Task 10 (from Task 9's review, N1): with the `giving` switch off, the API answers
// every /v1/give path with its plain NOT_FOUND, and /give/<anything> shows the site's generic
// not-found screen, never "We can't find that organisation."; only the organisation's own code
// (switch on, unknown organisation) shows the organisation wording.
test('the organisation’s own code is an unknown organisation', () => {
  assert.equal(givingMissOf('GIVING_ORGANISATION_NOT_FOUND'), 'organisation');
});

test('a plain NOT_FOUND (the switch off), or anything else, is the site’s generic not-found', () => {
  for (const code of ['NOT_FOUND', undefined, '', 'SOMETHING_ELSE'])
    assert.equal(givingMissOf(code), 'page', String(code));
});
