import { dateOf, dayKey, timeOf } from './lagos-time.ts';
import { tipWhen } from './poster-tips.ts';

// The poster notifications sheet's words (reference notifSheet 1911–1916, plan flags S8 and S9):
// one icon per kind the API writes, and when it came, on Lagos time.

export type NotifIcon = 'heart' | 'withdraw' | 'cal' | 'bell';

/**
 * The icon in a row's black tile. The API writes many kinds (packages/database/src/operations/*);
 * these are the families: a tip or moment is the heart, the weekly report the calendar, money
 * moving (withdrawals, payouts, banks, shares, fee waivers, holds) the withdraw arrow, and any
 * other kind (referrals, invitations, a kind not known yet) the bell.
 */
export function notifIcon(kind: string): NotifIcon {
  if (kind === 'tip' || kind === 'moment') return 'heart';
  if (kind === 'weekly_report') return 'cal';
  if (
    /withdraw|payout|^collect_|^giving_bank_|share|fee_waiver|dispute_hold|same_bank|^payment_account_/.test(
      kind,
    )
  )
    return 'withdraw';
  return 'bell';
}

const DAY_MS = 86_400_000;

/**
 * When a notification came: "Just now", "18 min ago", "Today, 09:05", "Yesterday, 20:13", then
 * "9 days ago" up to a month, then "5 Oct, 14:05". Lagos days (tipWhen's rule for today and
 * yesterday).
 */
export function notifWhen(createdAt: string, now: Date): string {
  const days = Math.round(
    (Date.parse(dayKey(now.toISOString())) - Date.parse(dayKey(createdAt))) /
      DAY_MS,
  );
  if (days >= 2 && days <= 30) return `${days} days ago`;
  if (days > 30) return `${dateOf(createdAt)}, ${timeOf(createdAt)}`;
  return tipWhen(createdAt, now.getTime());
}
