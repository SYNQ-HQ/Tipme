import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import type { NotificationPrefsView } from '@tipme/contracts';

// Settings, Notifications, Emails: which switches the Emails card lists, and their labels.

export const EMAIL_LABELS = {
  tipEmails: 'Email me about each tip (when my email is verified)',
  weeklyReports: 'Tell me when my weekly report is ready',
  milestones: 'Tell me about milestones and rewards',
  referralSummaryEmails: REFERRAL_NOTICE_COPY.summaryPref,
  guideEmails: 'Send me guides and suggestions for getting started',
  // The owner, 25 Dec 2026: on until the person turns it off.
  updateEmails: 'Greetings, tips and updates from TipMe',
  // The owner, 14 Nov 2026: off until the person turns it on (marketing is opt-in).
  newsEmails: 'News and announcements',
} as const satisfies Partial<Record<keyof NotificationPrefsView, string>>;

export type EmailPrefKey = keyof typeof EMAIL_LABELS;

/**
 * The switches on the Emails card, in order. The referral summary one is listed only while the
 * `referrals` switch is on; hidden, it keeps its saved value (the form sends `{ ...saved, ...draft }`).
 */
export function emailPrefKeys(referralsOn: boolean): readonly EmailPrefKey[] {
  return (Object.keys(EMAIL_LABELS) as EmailPrefKey[]).filter(
    (key) => key !== 'referralSummaryEmails' || referralsOn,
  );
}

/**
 * The switches Settings lists for a login with no page (a business owner or manager, who can still
 * refer or be a BRM). TipMe's updates, which reach every account, and the referral summary while the
 * `referrals` switch is on: the rest are about a page, or not asked for here.
 */
export function accountOnlyEmailPrefKeys(
  referralsOn: boolean,
): readonly EmailPrefKey[] {
  return emailPrefKeys(referralsOn).filter(
    (key) => key === 'referralSummaryEmails' || key === 'updateEmails',
  );
}
