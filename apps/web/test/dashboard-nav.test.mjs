import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isCurrent,
  links,
  moreLinks,
  posterTabs,
  sceneFor,
} from '../src/lib/dashboard-nav.ts';

// The dashboard's navigation (plan 2026-12-12-dashboard-home-fidelity, Task 1): today's links, and
// the poster frame's split of them into the reference's seven top-row tabs and everything else.

const everything = links('ada', {
  business: true,
  work: false,
  giving: true,
  referrals: true,
});

test('posterTabs keeps the reference’s seven in order', () => {
  const tabs = posterTabs(everything);
  assert.deepEqual(
    tabs.map((link) => link.label),
    ['Home', 'Tips', 'Earnings', 'Withdraw', 'Campaigns', 'My QR', 'Settings'],
  );
  assert.equal(
    tabs.find((link) => link.label === 'Withdraw')?.href,
    '/dashboard/withdraw',
  );
});

test('moreLinks holds every other link', () => {
  assert.deepEqual(
    moreLinks(everything).map((link) => link.label),
    ['My page', 'Referrals', 'Business', 'Giving', 'What’s new', 'Get help'],
  );
  const noReferrals = links('ada', {
    business: true,
    work: false,
    giving: true,
    referrals: false,
  });
  assert.ok(
    !moreLinks(noReferrals).some((link) => link.label === 'Referrals'),
    'no Referrals while the switch is off',
  );
});

test('sceneFor is purple only on Home', () => {
  assert.equal(sceneFor('/dashboard'), 'purple');
  assert.equal(sceneFor('/dashboard/tips'), null);
  assert.equal(sceneFor('/dashboard/withdraw'), null);
});

test('isCurrent unchanged', () => {
  assert.equal(isCurrent('/dashboard', '/dashboard'), true);
  assert.equal(isCurrent('/dashboard/tips', '/dashboard'), false);
  assert.equal(isCurrent('/dashboard/tips/abc', '/dashboard/tips'), true);
  assert.equal(isCurrent('/@ada', '/@ada'), false);
});
