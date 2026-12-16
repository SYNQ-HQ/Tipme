import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountOnlyRoute } from '../src/lib/account-only.ts';

// Business sign-up, Task D4: what a login with no page may open in the dashboard.

test("the business, settings, help, what's new and work stay where they are", () => {
  for (const path of [
    '/dashboard/business',
    '/dashboard/business/apply',
    '/dashboard/settings',
    '/dashboard/help',
    '/dashboard/whats-new',
    '/dashboard/work',
  ])
    assert.equal(accountOnlyRoute(path), null, path);
});

test('page-only addresses go to the business, never /sign-up', () => {
  for (const path of [
    '/dashboard',
    '/dashboard/tips',
    '/dashboard/qr',
    '/dashboard/earnings',
    '/dashboard/campaigns',
    '/dashboard/withdraw',
    '/dashboard/businessy',
  ])
    assert.equal(accountOnlyRoute(path), '/dashboard/business', path);
});

test('a login with only a manager invitation goes to Work, where it is answered', () => {
  assert.equal(
    accountOnlyRoute('/dashboard/tips', { manages: false }),
    '/dashboard/work',
  );
  assert.equal(accountOnlyRoute('/dashboard/work', { manages: false }), null);
});

test('Referrals belongs to the login, so a login with no page keeps it (spec 2026-12-08 §8)', () => {
  assert.equal(accountOnlyRoute('/dashboard/referrals'), null);
  assert.equal(
    accountOnlyRoute('/dashboard/referrals', { manages: false }),
    null,
  );
});

test('Giving belongs to the login, so a login with no page registers and runs organisations (spec §6.2)', () => {
  // The account menu offers "Register an organisation" and each organisation to this login too.
  for (const path of [
    '/dashboard/giving/register',
    '/dashboard/giving',
    '/dashboard/giving/codes/print',
  ]) {
    assert.equal(accountOnlyRoute(path), null, path);
    assert.equal(accountOnlyRoute(path, { manages: false }), null, path);
  }
  assert.equal(accountOnlyRoute('/dashboard/givings'), '/dashboard/business');
});
