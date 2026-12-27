import assert from 'node:assert/strict';
import { test } from 'node:test';
import { links, moreLinks } from '../src/lib/dashboard-nav.ts';
import { hatsOf } from '../src/lib/hats.ts';
import {
  hatWords,
  menuLinks,
  noticeHref,
  noticeIcon,
  reportWeek,
} from '../src/lib/redesign-menu.ts';

// The redesigned account menu and notifications (batch 4, approved 24 Dec 2026).

const account = { handle: 'ada' };
const roles = {
  manages: [
    { businessId: 'b1', name: 'Mama Put', role: 'owner', status: 'verified' },
    { businessId: 'b2', name: 'Kiosk', role: 'manager', status: 'pending' },
    { businessId: 'b3', name: 'Shop', role: 'owner', status: 'suspended' },
  ],
  works: [
    { memberId: 'm1', businessName: 'Kufre Grill', locationName: 'Surulere' },
  ],
};
const giving = {
  organisations: [{ id: 'o1', name: 'Bright Steps', role: 'finance' }],
};
const more = (business) =>
  moreLinks(links('ada', { referrals: true, ...business }), {
    developers: true,
  });
const labels = (list) => list.map((l) => l.label);

test('each place says what the person is to it, and when it is waiting or paused', () => {
  const words = hatsOf(account, roles, giving).map((hat) =>
    hatWords(hat, true),
  );
  assert.deepEqual(words, [
    'Pro, @ada',
    'You own it',
    'You own it, paused by TipMe',
    'You manage it, waiting for TipMe',
    'Finance · Giving',
    'You work at Surulere',
  ]);
  assert.equal(hatWords({ kind: 'page', handle: 'ada' }, false), 'Free, @ada');
});

test('the links are every page the phone bar lacks, Settings, What’s new and Help last', () => {
  assert.deepEqual(
    labels(menuLinks(more({ business: false, work: false }), [])),
    [
      'Earnings',
      'Campaigns',
      'See my page',
      'TipMe Pro',
      'Referrals',
      'Developers',
      'Settings',
      'What’s new',
      'Help',
    ],
  );
});

test('a place listed above is not repeated as a link; an invitation with no place keeps Work', () => {
  const all = more({ business: true, work: true, giving: true });
  const hats = hatsOf(account, roles, giving);
  for (const label of ['Business', 'Work', 'Giving']) {
    assert.ok(!labels(menuLinks(all, hats)).includes(label), label);
    assert.ok(
      labels(menuLinks(all, [{ kind: 'page', handle: 'ada' }])).includes(label),
      label,
    );
  }
});

test('pages in the menu along the top are for phones only here', () => {
  const list = menuLinks(more({ business: false, work: false }), []);
  assert.deepEqual(
    list.filter((l) => l.phone).map((l) => l.label),
    ['Earnings', 'Campaigns', 'Settings'],
  );
});

test('a weekly report is about the week before it was written, on Lagos days', () => {
  assert.equal(reportWeek('2026-12-21T07:00:00.000Z'), '2026-W51');
  // 23:30 on Sunday in London is Monday already in Lagos.
  assert.equal(reportWeek('2026-12-20T23:30:00.000Z'), '2026-W51');
  assert.equal(reportWeek('2026-12-20T20:00:00.000Z'), '2026-W50');
  // Across the year's end: 2026 has 53 weeks.
  assert.equal(reportWeek('2027-01-04T07:00:00.000Z'), '2026-W53');
  assert.equal(reportWeek('2027-01-11T07:00:00.000Z'), '2027-W01');
});

const note = (over) => ({
  kind: 'tip',
  tipId: null,
  givingOrganisationId: null,
  businessId: null,
  createdAt: '2026-12-21T07:00:00.000Z',
  ...over,
});

test('each notification opens the page it is about, and one with none opens nothing', () => {
  const go = (over) => noticeHref(note(over));
  assert.equal(go({ tipId: 't1' }), '/dashboard/tips/t1');
  assert.equal(go({}), '/dashboard/tips');
  assert.equal(go({ kind: 'weekly_report' }), '/dashboard/reports/2026-W51');
  assert.equal(go({ kind: 'business_invitation' }), '/dashboard/work');
  assert.equal(
    go({ kind: 'business_verified', businessId: 'b1' }),
    '/dashboard/business?business=b1',
  );
  assert.equal(go({ kind: 'collect_bank_approved' }), '/dashboard/withdraw');
  assert.equal(go({ kind: 'referral_first_tip' }), '/dashboard/referrals');
  assert.equal(go({ kind: 'something_new' }), null);
});

test('its icon: a heart for a tip, people for a business, the arrow for money', () => {
  assert.equal(noticeIcon('tip'), 'tips');
  assert.equal(noticeIcon('business_invitation'), 'user2');
  assert.equal(noticeIcon('business_share_held_back'), 'withdraw');
  assert.equal(noticeIcon('business_bank_refused'), 'withdraw');
  assert.equal(noticeIcon('weekly_report'), 'cal');
  assert.equal(noticeIcon('something_new'), 'bell');
});
