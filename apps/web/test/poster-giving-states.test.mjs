import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingHomeState, noneSay } from '../src/lib/poster-giving-states.ts';

// The poster Giving home's empty, error and join states (the Giving board's G22), as a pure
// decision over today's reads (useGivingPage, useJoinInvitation).

const base = {
  roles: { organisations: [] },
  foreign: false,
  hasEntry: false,
  hasCurrent: false,
  hasDetail: false,
  joinPending: false,
};

test('givingHomeState: Giving off, a failed roles read, or another’s ?org= is the shared 404', () => {
  assert.equal(givingHomeState({ ...base, roles: null }), 'lost');
  assert.equal(
    givingHomeState({ ...base, foreign: true, hasEntry: true }),
    'lost',
  );
});

test('givingHomeState: the roles still reading is the ink loading state', () => {
  assert.equal(givingHomeState({ ...base, roles: undefined }), 'loading');
  // A join link waits for the roles too.
  assert.equal(
    givingHomeState({ ...base, roles: undefined, joinPending: true }),
    'loading',
  );
});

test('givingHomeState: nobody’s organisation is "Give.", unless a join link is open or answered', () => {
  assert.equal(givingHomeState(base), 'none');
  assert.equal(givingHomeState({ ...base, joinPending: true }), 'join');
});

test('givingHomeState: an organisation loading, failed, or loaded', () => {
  const entry = { ...base, hasEntry: true };
  assert.equal(givingHomeState(entry), 'orgLoading');
  assert.equal(givingHomeState({ ...entry, hasCurrent: true }), 'failed');
  assert.equal(
    givingHomeState({ ...entry, hasCurrent: true, hasDetail: true }),
    'loaded',
  );
  // With an organisation, a join slip sits on top of whatever shows: the state is the
  // organisation's.
  assert.equal(
    givingHomeState({
      ...entry,
      hasCurrent: true,
      hasDetail: true,
      joinPending: true,
    }),
    'loaded',
  );
});

test('noneSay: today’s sentence with the board’s highlight', () => {
  assert.deepEqual(
    noneSay(
      'Register your church, mosque or charity and its giving page, categories and codes are set up here.',
    ),
    {
      before:
        'Register your church, mosque or charity and its giving page, categories and codes are ',
      em: 'set up here',
      after: '.',
    },
  );
});
