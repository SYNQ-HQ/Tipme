import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DASHBOARD_PREVIEW_COOKIE,
  DASHBOARD_TRIAL_COOKIE,
  DASHBOARD_TRIAL_GROUPS,
  DASHBOARD_TRIAL_HEADER,
  myDashboardTrialSetSchema,
  opsDashboardTrialAddSchema,
  opsDashboardTrialMoveSchema,
  opsDashboardTrialRemoveSchema,
} from '../dist/index.js';

// The side-by-side trial of the redesigned dashboard (25 Dec 2026): staff put an email in the `new`
// or the `old` group. Its own list, choice and cookie, apart from the poster's preview emails.

const REASON = 'Agreed to join the dashboard trial';

test('two groups, new and old', () => {
  assert.deepEqual([...DASHBOARD_TRIAL_GROUPS], ['new', 'old']);
});

test('staff add an email to one group, with a reason, and nothing else', () => {
  const ok = (body) => opsDashboardTrialAddSchema.safeParse(body).success;
  const good = { email: 'a@example.com', group: 'new', reason: REASON };
  assert.equal(ok(good), true);
  assert.equal(ok({ ...good, group: 'old' }), true);
  assert.equal(ok({ ...good, group: 'both' }), false);
  assert.equal(ok({ email: good.email, reason: REASON }), false, 'no group');
  assert.equal(ok({ email: good.email, group: 'new' }), false, 'no reason');
  assert.equal(ok({ ...good, on: true }), false, 'strict');
});

test('a move names the group to move to; a removal only its reason', () => {
  const move = (body) => opsDashboardTrialMoveSchema.safeParse(body).success;
  assert.equal(move({ group: 'new', reason: REASON }), true);
  assert.equal(move({ reason: REASON }), false);
  assert.equal(
    opsDashboardTrialRemoveSchema.safeParse({ reason: REASON }).success,
    true,
  );
  assert.equal(opsDashboardTrialRemoveSchema.safeParse({}).success, false);
});

test('a person sends only their choice', () => {
  const ok = (body) => myDashboardTrialSetSchema.safeParse(body).success;
  assert.equal(ok({ useNew: false }), true);
  assert.equal(ok({ useNew: 'no' }), false);
  assert.equal(ok({ useNew: true, group: 'new' }), false);
});

test('the cookie and header have fixed names, never the poster preview’s', () => {
  assert.equal(DASHBOARD_TRIAL_COOKIE, 'tipme_dashboard_trial');
  assert.equal(DASHBOARD_TRIAL_HEADER, 'x-tipme-dashboard-trial');
  assert.notEqual(DASHBOARD_TRIAL_COOKIE, DASHBOARD_PREVIEW_COOKIE);
});
