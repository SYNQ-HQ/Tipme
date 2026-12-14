import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opsMenuGroups } from '../src/lib/ops-menu.ts';
import {
  funnelHeight,
  funnelShare,
  opsPhoneTabs,
  opsPosterGroups,
  opsPosterRedesigned,
  opsPosterTabs,
  opsSceneFor,
  opsTabCurrent,
  overviewHead,
  slamMotion,
  vitalMeter,
  withdrawalsPauses,
  withdrawalsWhy,
} from '../src/lib/ops-poster.ts';

// The admin in the poster style (plan 2026-12-14-ops-poster-shell): reference/admin.html's OSC,
// ONAV and renderNav on the real routes, and the Overview's words.

const EVERY = [
  'issues.view',
  'search.view',
  'referrals.view',
  'pages.plan',
  'usernames.manage',
  'pro.price',
  'fees.manage',
  'collect.view',
  'analytics.view',
  'providers.manage',
  'switches.manage',
  'email.read',
  'audit.view',
  'changelog.edit',
  'announcements.send',
  'staff.manage',
];
const owner = opsPosterGroups(
  opsMenuGroups(EVERY, { business: true, giving: true }),
);

test('scenes follow the reference’s OSC map, pages under a route take its scene', () => {
  assert.equal(opsSceneFor('/ops'), 'ink');
  assert.equal(opsSceneFor('/ops/approvals'), 'purple');
  assert.equal(opsSceneFor('/ops/issues'), 'lilac');
  assert.equal(opsSceneFor('/ops/issues/abc'), 'lilac');
  assert.equal(opsSceneFor('/ops/search'), 'purple');
  assert.equal(opsSceneFor('/ops/users'), 'ink');
  assert.equal(opsSceneFor('/ops/pro-price'), 'purple');
  assert.equal(opsSceneFor('/ops/plan-fees'), 'ink');
  assert.equal(opsSceneFor('/ops/plan-fees/waivers'), 'lilac');
  assert.equal(opsSceneFor('/ops/switches'), 'lilac');
  assert.equal(opsSceneFor('/ops/staff/people'), 'ink');
  assert.equal(opsSceneFor('/ops/staff/roles'), 'purple');
  assert.equal(opsSceneFor('/ops/staff'), 'lilac');
  // The map leaves these out: the base scene.
  assert.equal(opsSceneFor('/ops/audit'), null);
  assert.equal(opsSceneFor('/ops/usernames'), null);
  assert.equal(opsSceneFor('/ops/giving'), null);
});

test('the All screens sheet groups today’s menu as SCREENS.md: Now, People, Money, Platform, Record, Staff', () => {
  assert.deepEqual(
    owner.map((group) => [group.label, group.links.map((l) => l.label)]),
    [
      ['Now', ['Overview', 'Approvals', 'Issues', 'Search']],
      [
        'People',
        ['People', 'Businesses', 'Giving', 'Pages', 'Usernames', 'Referrals'],
      ],
      [
        'Money',
        [
          'Prices',
          'Giving Pro price',
          'Fees',
          'Fee waivers',
          'You collect',
          'Split accounts',
        ],
      ],
      ['Platform', ['Switches', 'Providers', 'Email', 'Visibility', 'Market']],
      ['Record', ['Audit log', 'Changelog', 'Announcements']],
      ['Staff', ['Staff members', 'Roles', 'Your access']],
    ],
  );
  // Nothing added or dropped: the same links as today's menu.
  const today = opsMenuGroups(EVERY, { business: true, giving: true })
    .flatMap((g) => g.links.map((l) => l.href))
    .sort();
  assert.deepEqual(
    owner.flatMap((g) => g.links.map((l) => l.href)).sort(),
    today,
  );
});

test('permissions still decide: someone with no permissions sees Now and Staff only', () => {
  const none = opsPosterGroups(opsMenuGroups([]));
  assert.deepEqual(
    none.map((group) => [group.label, group.links.map((l) => l.label)]),
    [
      ['Now', ['Overview', 'Approvals']],
      ['Staff', ['Your access']],
    ],
  );
  assert.deepEqual(
    opsPosterTabs(none).map((tab) => tab.label),
    ['Overview', 'Approvals'],
  );
  assert.deepEqual(opsPhoneTabs(none), { issues: false, people: false });
});

test('the top row is the reference’s seven, Money opening the first money page', () => {
  const tabs = opsPosterTabs(owner);
  assert.deepEqual(
    tabs.map((tab) => [tab.label, tab.href]),
    [
      ['Overview', '/ops'],
      ['Approvals', '/ops/approvals'],
      ['Issues', '/ops/issues'],
      ['People', '/ops/users'],
      ['Money', '/ops/pro-price'],
      ['Switches', '/ops/switches'],
      ['Audit log', '/ops/audit'],
    ],
  );
  const money = tabs.find((tab) => tab.label === 'Money');
  assert.equal(opsTabCurrent(money, '/ops/plan-fees/waivers'), true);
  assert.equal(opsTabCurrent(money, '/ops/collect'), true);
  assert.equal(opsTabCurrent(tabs[0], '/ops/issues'), false);
  assert.equal(opsTabCurrent(tabs[2], '/ops/issues/abc'), true);
  // Fees alone: Money opens Fees.
  const fees = opsPosterTabs(opsPosterGroups(opsMenuGroups(['fees.manage'])));
  assert.equal(
    fees.find((tab) => tab.label === 'Money')?.href,
    '/ops/plan-fees',
  );
});

test('only the Overview is redesigned in this PR', () => {
  assert.equal(opsPosterRedesigned('/ops'), true);
  assert.equal(opsPosterRedesigned('/ops/'), true);
  assert.equal(opsPosterRedesigned('/ops/audit'), false);
  assert.equal(opsPosterRedesigned('/ops/approvals'), false);
});

test('the Overview head answers with the real switch, as the reference words it', () => {
  const on = overviewHead('on', 2);
  assert.equal(on.word, 'On.');
  assert.equal(
    on.say.text,
    'Money is moving. 2 actions are waiting for a second person.',
  );
  assert.equal(on.say.highlight, '2 actions');
  assert.equal(on.holdTip, 'Hold the word to switch off all withdrawals');
  assert.equal(
    overviewHead('on', 1).say.text,
    'Money is moving. 1 action is waiting for a second person.',
  );
  assert.equal(overviewHead('on', 0).say.highlight, 'Nothing');
  assert.equal(overviewHead('on', null).say.text, 'Money is moving.');
  const off = overviewHead('off', 3);
  assert.equal(off.word, 'Off.');
  assert.equal(off.say.highlight, 'Nobody can withdraw.');
  assert.equal(off.holdTip, 'Hold the word to switch them back on');
  assert.match(overviewHead('unknown', 0).say.text, /safe either way/);
});

test('the Why box asks today’s questions', () => {
  assert.deepEqual(withdrawalsWhy(false), {
    field: 'Why stop all withdrawals?',
    submit: 'Switch off',
    stamp: 'OFF',
  });
  assert.equal(withdrawalsWhy(true).submit, 'Switch on');
  assert.equal(withdrawalsWhy(true).stamp, 'ON');
});

test('an unread switch only ever switches off, as today’s safe-off', () => {
  // The held word sends paused: true when on or unknown, paused: false only when read as off.
  assert.equal(withdrawalsPauses('on'), true);
  assert.equal(withdrawalsPauses('unknown'), true);
  assert.equal(withdrawalsPauses('off'), false);
  assert.equal(
    overviewHead('unknown', 0).holdTip,
    'Hold the word to switch off all withdrawals',
  );
  assert.equal(
    withdrawalsWhy(withdrawalsPauses('unknown') === false).submit,
    'Switch off',
  );
});

test('the slam: lite and reduced motion keep the poster still', () => {
  assert.deepEqual(slamMotion({ reduced: false, lite: false }), {
    shake: true,
    sparks: true,
  });
  assert.deepEqual(slamMotion({ reduced: false, lite: true }), {
    shake: false,
    sparks: false,
  });
  assert.deepEqual(slamMotion({ reduced: true, lite: false }), {
    shake: false,
    sparks: false,
  });
});

test('meters and the funnel follow the reference’s arithmetic', () => {
  assert.deepEqual(vitalMeter(3720, 2000), { width: 100, over: true });
  assert.deepEqual(vitalMeter(1000, 2000), { width: 27.5, over: false });
  assert.equal(vitalMeter(null, 2000), null);
  assert.equal(vitalMeter(10, null), null);
  assert.equal(funnelHeight(640, 640), 120);
  assert.equal(funnelHeight(1, 640), 8);
  assert.equal(funnelHeight(0, 0), 8);
  assert.equal(funnelShare(118, 640), '18% of the step before');
  assert.equal(funnelShare(5, null), '');
  assert.equal(funnelShare(5, 0), '');
});
