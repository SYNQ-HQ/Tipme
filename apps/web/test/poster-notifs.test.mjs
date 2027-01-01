import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REFERRAL_NOTIFICATION_KINDS } from '@tipme/contracts/copy';
import { notificationLink } from '../src/lib/notification-link.ts';
import {
  notifIcon,
  notifTapHint,
  notifWhen,
} from '../src/lib/poster-notifs.ts';

// The poster notifications sheet's words (plan 2026-12-13-dashboard-small-screens-1, Task 5).

test('notifIcon: a tip is the heart, a moment too', () => {
  assert.equal(notifIcon('tip'), 'heart');
  assert.equal(notifIcon('moment'), 'heart');
});

test('notifIcon: money leaving or arriving is the withdraw arrow', () => {
  for (const kind of [
    'giving_withdrawal_paid',
    'giving_withdrawal_failed',
    'payout_bank_rejected',
    'collect_verified',
    'collect_bank_refused',
    'giving_bank_approved',
    'business_bank_approved',
    'business_share_held_back',
    'fee_waiver_started',
    'dispute_hold',
    'payment_account_setup_failed',
  ])
    assert.equal(notifIcon(kind), 'withdraw', kind);
});

test('notifIcon: the weekly report is the calendar', () => {
  assert.equal(notifIcon('weekly_report'), 'cal');
});

test('notifIcon: an unknown kind is the bell', () => {
  assert.equal(notifIcon('something_new'), 'bell');
  assert.equal(notifIcon('referral_signed_up'), 'bell');
  assert.equal(notifIcon(''), 'bell');
});

const now = new Date('2026-12-13T11:00:00Z'); // 12:00 in Lagos

test('notifWhen: minutes, then today, yesterday, days', () => {
  assert.equal(notifWhen('2026-12-13T10:59:30Z', now), 'Just now');
  assert.equal(notifWhen('2026-12-13T10:42:00Z', now), '18 min ago');
  assert.equal(notifWhen('2026-12-13T06:05:00Z', now), 'Today, 07:05');
  assert.equal(notifWhen('2026-12-12T19:13:00Z', now), 'Yesterday, 20:13');
  assert.equal(notifWhen('2026-12-04T10:00:00Z', now), '9 days ago');
});

test('notifWhen: past a month it is the date', () => {
  assert.equal(notifWhen('2026-10-05T13:05:00Z', now), '5 Oct, 14:05');
});

test('notifWhen: Lagos days, not UTC ones', () => {
  // 23:30 UTC on the 12th is 00:30 on the 13th in Lagos: today.
  assert.equal(notifWhen('2026-12-12T23:30:00Z', now), 'Today, 00:30');
});

// Owner, 13 Dec 2026: "Should each notification say what tapping it does? Yes." Worked out from the
// row's real link, so the words never promise a page the tap does not open.

test('notifTapHint: a page by its nav name', () => {
  assert.equal(notifTapHint('/dashboard'), 'Opens Home');
  assert.equal(notifTapHint('/dashboard/withdraw'), 'Opens Withdraw');
  assert.equal(notifTapHint('/dashboard/tips'), 'Opens Tips');
  assert.equal(notifTapHint('/dashboard/referrals'), 'Opens Referrals');
  assert.equal(notifTapHint('/dashboard/work'), 'Opens Work');
  assert.equal(notifTapHint('/dashboard/qr'), 'Opens My QR');
  assert.equal(notifTapHint('/dashboard/help'), 'Opens Get help');
  assert.equal(notifTapHint('/dashboard/settings'), 'Opens Settings');
});

test('notifTapHint: one tip opens the tip', () => {
  assert.equal(notifTapHint('/dashboard/tips/abc-123'), 'Opens the tip');
});

test('notifTapHint: a settings section by its title', () => {
  assert.equal(
    notifTapHint('/dashboard/settings#get-paid'),
    'Opens Settings › Bank account',
  );
  assert.equal(
    notifTapHint('/dashboard/settings#plan'),
    'Opens Settings › Plan',
  );
  assert.equal(
    notifTapHint('/dashboard/settings#notifications'),
    'Opens Settings › Notifications',
  );
  // A section it does not know still opens Settings.
  assert.equal(notifTapHint('/dashboard/settings#nope'), 'Opens Settings');
});

test('notifTapHint: Giving by section, whatever the organisation', () => {
  const org = '?org=9f1c';
  assert.equal(notifTapHint(`/dashboard/giving${org}`), 'Opens Giving');
  assert.equal(
    notifTapHint(`/dashboard/giving${org}#verification`),
    'Opens Giving › Verification',
  );
  assert.equal(
    notifTapHint(`/dashboard/giving${org}#route`),
    'Opens Giving › How gifts reach you',
  );
  assert.equal(
    notifTapHint(`/dashboard/giving${org}#bank`),
    'Opens Giving › Your organisation’s bank',
  );
  assert.equal(
    notifTapHint(`/dashboard/giving/settlement${org}`),
    'Opens Giving › Settlement',
  );
});

test('notifTapHint: a Business Pro notice opens the plan', () => {
  assert.equal(
    notifTapHint('/dashboard/business?business=biz-1#plan'),
    'Opens Business › Plan',
  );
});

test('notifTapHint: a page it does not know says nothing', () => {
  assert.equal(notifTapHint('/somewhere/else'), null);
  assert.equal(notifTapHint('https://example.com/dashboard'), null);
  assert.equal(notifTapHint(''), null);
});

test('every link a notification can have says where it goes', () => {
  const kinds = [
    ...REFERRAL_NOTIFICATION_KINDS,
    'business_invitation',
    'business_pro_ending',
    'business_pro_ended',
    'business_pro_renewal_failed',
    'collect_bank_refused',
    'collect_page_paused',
    'payout_bank_rejected',
    'giving_verified',
    'giving_more_needed',
    'giving_route_switched',
    'giving_direct_account_ready',
    'giving_direct_account_action_needed',
    'giving_bank_approved',
    'giving_bank_refused',
    'business_bank_approved',
    'business_bank_refused',
    'business_name_approved',
    'business_name_refused',
    'giving_withdrawal_paid',
    'giving_withdrawal_failed',
  ];
  for (const kind of kinds) {
    const link = notificationLink(kind, 'org-1', 'biz-1');
    assert.ok(link, `${kind} has a link`);
    assert.match(notifTapHint(link.href) ?? '', /^Opens /, kind);
  }
});

test('the row shows the hint only inside its link, so the link’s name includes it', () => {
  const row = readFileSync(
    new URL(
      '../src/components/dashboard-poster/notifs/notif-row.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(row, /notifTapHint\(link\.href\)/);
  // The hint is rendered by the link branch only: a row with no link says nothing.
  const linkBranch = row.slice(row.indexOf('<Link'), row.indexOf('</Link>'));
  const divBranch = row.slice(
    row.indexOf('</Link>'),
    row.indexOf('function TapHint'),
  );
  assert.match(linkBranch, /<TapHint hint=\{notifTapHint\(link\.href\)\}/);
  assert.doesNotMatch(divBranch, /TapHint|notifTapHint/);
  // The › is drawn, not read: a screen reader hears a comma.
  const hint = row.slice(row.indexOf('function TapHint'));
  assert.match(hint, /className="dpnt-go"/);
  assert.match(hint, /aria-hidden="true"> › </);
  assert.match(hint, /className="sr-only">, </);
});
