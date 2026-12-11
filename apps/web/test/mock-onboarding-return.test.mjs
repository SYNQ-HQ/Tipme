import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onboardingReturnPath } from '../src/lib/mock-onboarding-return.ts';

// The pretend account set-up page goes back to the Giving dashboard, and only there: a `return`
// that is not a path under /dashboard/giving is replaced by /dashboard/giving.

const HOME = '/dashboard/giving';

test('a path under the Giving dashboard is kept', () => {
  for (const path of [
    '/dashboard/giving',
    '/dashboard/giving?org=1&direct-account=return#route',
    '/dashboard/giving/settings',
    '/dashboard/giving#route',
  ])
    assert.equal(onboardingReturnPath(path), path);
});

test('anything else goes to the Giving dashboard', () => {
  for (const value of [
    null,
    undefined,
    '',
    'https://evil.example.com/dashboard/giving',
    '//evil.example.com/dashboard/giving',
    '/\\evil.example.com',
    '/dashboard/givingevil',
    '/dashboard/settings',
    '/dashboard/giving/../settings',
    'javascript:alert(1)',
    '/dashboard/giving\nSet-Cookie: x=1',
    '/dashboard/giving\\@evil.example.com',
  ])
    assert.equal(onboardingReturnPath(value), HOME, String(value));
});
