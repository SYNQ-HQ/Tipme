import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import { EMAIL_LABELS, emailPrefKeys } from '../src/lib/notification-prefs.ts';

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
