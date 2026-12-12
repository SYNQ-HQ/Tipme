import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ownerKind,
  ownerOf,
  payoutOwnerColumns,
  payoutOwnerOf,
} from '../dist/operations/owner.js';

// Giving phase 2, slice 3b Task 10: only the payout path accepts an organisation as an owner.
const person = { profileId: 'p', businessId: null, organisationId: null };
const business = { profileId: null, businessId: 'b', organisationId: null };
const organisation = { profileId: null, businessId: null, organisationId: 'o' };

test('ownerOf refuses an organisation payout and payoutOwnerOf names it', () => {
  assert.throws(
    () => ownerOf(organisation),
    (error) =>
      error.code === 'NOT_A_PERSON' || /NOT_A_PERSON/.test(String(error)),
  );
  assert.deepEqual(payoutOwnerOf(organisation), { organisationId: 'o' });
  assert.deepEqual(payoutOwnerOf(person), { profileId: 'p' });
  assert.deepEqual(payoutOwnerOf(business), { businessId: 'b' });
  assert.deepEqual(ownerOf(person), { profileId: 'p' });
});

test('payoutOwnerOf refuses a row with no owner or two', () => {
  assert.throws(() =>
    payoutOwnerOf({ profileId: null, businessId: null, organisationId: null }),
  );
  assert.throws(() =>
    payoutOwnerOf({ profileId: 'p', businessId: null, organisationId: 'o' }),
  );
});

test('payoutOwnerColumns and ownerKind', () => {
  assert.deepEqual(payoutOwnerColumns({ organisationId: 'o' }), organisation);
  assert.deepEqual(payoutOwnerColumns({ profileId: 'p' }), person);
  assert.deepEqual(payoutOwnerColumns({ businessId: 'b' }), business);
  assert.equal(ownerKind({ organisationId: 'o' }), 'organisation');
  assert.equal(ownerKind({ businessId: 'b' }), 'business');
  assert.equal(ownerKind({ profileId: 'p' }), 'person');
});
