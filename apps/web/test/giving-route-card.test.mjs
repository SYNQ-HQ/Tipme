import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { routeCard } from '../src/lib/giving/giving-route-card.ts';

// Giving phase 2, slice 2, Task 10: what "How gifts reach you" says, pure.
const COPY = GIVING_ROUTE_COPY.dashboard;
const view = (route, state) => ({
  route,
  takingGifts: true,
  notTakingReason: null,
  directAccount: state === null ? null : { state, requirementsDue: 0 },
  canSetUp: true,
});

test('both lines are the spec sentences', () => {
  assert.equal(
    routeCard(view('direct', 'ready'), 'owner').line,
    'Gifts go into your organisation’s account with our payment partner.',
  );
  assert.equal(
    routeCard(view('collect', null), 'owner').line,
    'TipMe collects your gifts and pays them out to you.',
  );
});

test('no account on the view means no account part', () => {
  for (const route of ['direct', 'collect'])
    for (const role of ['owner', 'hq_admin'])
      assert.equal(routeCard(view(route, null), role).account, null);
});

const OWNER = [
  ['none', COPY.account.none, 'set_up'],
  ['setting_up', COPY.account.settingUp, 'continue'],
  ['needs_action', COPY.account.needsAction, 'continue'],
  ['ready', COPY.account.ready, null],
  ['unavailable', COPY.account.unavailable, null],
];
const OTHER = [
  ['none', COPY.account.none, null],
  ['setting_up', COPY.account.settingUp, 'check_again'],
  ['needs_action', COPY.account.needsAction, 'check_again'],
  ['ready', COPY.account.ready, null],
  ['unavailable', COPY.account.unavailable, null],
];

test('the owner: text and action per state, on either route', () => {
  for (const route of ['direct', 'collect'])
    for (const [state, text, action] of OWNER)
      assert.deepEqual(routeCard(view(route, state), 'owner').account, {
        text,
        action,
      });
});

test('a non-owner never gets set up or continue, and is told who does', () => {
  for (const route of ['direct', 'collect'])
    for (const [state, text, action] of OTHER) {
      const { account } = routeCard(view(route, state), 'hq_admin');
      assert.equal(account.action, action);
      if (state === 'ready' || state === 'unavailable')
        assert.equal(account.text, text);
      else assert.equal(account.text, `${text} ${COPY.account.ownerOnly}`);
    }
});
