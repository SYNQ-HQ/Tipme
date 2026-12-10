import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import {
  accountOnlyEmailPrefKeys,
  EMAIL_LABELS,
  emailPrefKeys,
} from '../src/lib/notification-prefs.ts';

// Settings, Notifications, Emails: the daily referral summary switch.

test('the referral summary switch shows only while referrals are on', () => {
  assert.deepEqual(emailPrefKeys(false), [
    'tipEmails',
    'weeklyReports',
    'milestones',
    'guideEmails',
    'newsEmails',
  ]);
  assert.deepEqual(emailPrefKeys(true), [
    'tipEmails',
    'weeklyReports',
    'milestones',
    'referralSummaryEmails',
    'guideEmails',
    'newsEmails',
  ]);
});

test("its label is the notice copy's", () => {
  assert.equal(
    EMAIL_LABELS.referralSummaryEmails,
    REFERRAL_NOTICE_COPY.summaryPref,
  );
});

// A login with no page (a business owner or manager) can be a referrer or a BRM too.

test('with no page, Settings lists only the referral summary switch, and only while referrals are on', () => {
  assert.deepEqual(accountOnlyEmailPrefKeys(false), []);
  assert.deepEqual(accountOnlyEmailPrefKeys(true), ['referralSummaryEmails']);
});

const source = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('Settings with no page draws the referral summary switch through the shared form', () => {
  const view = source('app/dashboard/settings/settings-view.tsx');
  const accountOnly = view.slice(
    view.indexOf('function AccountOnlySettings'),
    view.indexOf('export function SettingsView'),
  );
  assert.match(accountOnly, /<AccountOnlyNotifications \/>/);
  const section = source('app/dashboard/settings/sections/notifications.tsx');
  const block = section.slice(
    section.indexOf('export function AccountOnlyNotifications'),
  );
  assert.match(block, /<PrefsForm/);
  assert.match(block, /accountOnlyEmailPrefKeys\(referralsOn\)/);
  assert.match(block, /EMAIL_LABELS\[key\]/);
});

test('the bell shows for every signed-in login, with a page or not', () => {
  const shell = source('app/dashboard/dashboard-shell.tsx');
  assert.match(shell, /\{signedIn && <NotificationBell \/>\}/);
  assert.doesNotMatch(shell, /\{profile && <NotificationBell \/>\}/);
});
