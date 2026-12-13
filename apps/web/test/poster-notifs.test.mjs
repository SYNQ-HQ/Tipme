import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notifIcon, notifWhen } from '../src/lib/poster-notifs.ts';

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
