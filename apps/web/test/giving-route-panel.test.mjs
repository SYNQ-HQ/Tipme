import assert from 'node:assert/strict';
import { test } from 'node:test';
import { switchChoice } from '../src/lib/giving/giving-route-panel.ts';

// Giving phase 2, slice 2, Task 9: which way the route panel's switch points, and why it can't.

const panel = (over = {}) => ({
  route: 'collect',
  takingGifts: true,
  notTakingReason: null,
  collectOn: true,
  ready: { direct: true, collect: true },
  accounts: { merchant: null, receiveOnly: null },
  pending: null,
  switches: [],
  ...over,
});

test('the target is always the other route', () => {
  assert.equal(switchChoice(panel({ route: 'collect' })).to, 'direct');
  assert.equal(switchChoice(panel({ route: 'direct' })).to, 'collect');
});

test('free: both routes ready and nothing waiting', () => {
  assert.deepEqual(switchChoice(panel()), {
    to: 'direct',
    disabledReason: null,
  });
});

test('a waiting switch comes first, whatever else is true', () => {
  const pending = {
    requestId: 'r1',
    to: 'direct',
    createdAt: '2026-12-11T10:00:00Z',
  };
  assert.equal(
    switchChoice(
      panel({
        route: 'direct',
        pending,
        collectOn: false,
        ready: { direct: false, collect: false },
      }),
    ).disabledReason,
    'A switch is waiting for a second person',
  );
});

test('to collect while You collect is off', () => {
  assert.equal(
    switchChoice(
      panel({
        route: 'direct',
        collectOn: false,
        ready: { direct: true, collect: false },
      }),
    ).disabledReason,
    'You collect is switched off',
  );
});

test('You collect off does not block a switch to direct', () => {
  assert.equal(
    switchChoice(panel({ route: 'collect', collectOn: false })).disabledReason,
    null,
  );
});

test('the direct route’s account is not ready', () => {
  assert.equal(
    switchChoice(panel({ ready: { direct: false, collect: true } }))
      .disabledReason,
    'The direct route’s account isn’t ready',
  );
});

test('You collect is not ready for this organisation', () => {
  assert.equal(
    switchChoice(
      panel({ route: 'direct', ready: { direct: true, collect: false } }),
    ).disabledReason,
    'You collect isn’t ready for this organisation',
  );
});
