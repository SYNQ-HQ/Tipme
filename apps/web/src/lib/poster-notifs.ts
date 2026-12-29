import {
  GIVING_COPY,
  GIVING_ROUTE_COPY,
  GIVING_SETTLEMENT_COPY,
} from '@tipme/contracts/copy';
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
    /withdraw|payout|^collect_|^(giving|business)_bank_|share|fee_waiver|dispute_hold|same_bank|^payment_account_/.test(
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

// Where a tap goes, by the names the person sees: the nav's page names (dashboard-nav.ts), the
// Settings chapters (settings/sections/section.tsx) and the Giving sections (giving-shell.tsx).
const PAGES: Record<string, string> = {
  '': 'Home',
  tips: 'Tips',
  earnings: 'Earnings',
  campaigns: 'Campaigns',
  qr: 'My QR',
  withdraw: 'Withdraw',
  referrals: 'Referrals',
  business: 'Business',
  work: 'Work',
  giving: 'Giving',
  'whats-new': 'What’s new',
  settings: 'Settings',
  help: 'Get help',
};
// #get-paid and #payments are cards in the Getting paid chapter (#paid), kept for old links.
const SETTINGS: Record<string, string> = {
  page: 'My page',
  yours: 'Make it yours',
  paid: 'Bank account',
  'get-paid': 'Bank account',
  payments: 'Bank account',
  notifications: 'Notifications',
  security: 'Sign-in and security',
  recovery: 'Sign-in and security',
  plan: 'Plan',
  data: 'Your data and page',
};
const GIVING: Record<string, string> = {
  verification: GIVING_COPY.setup.sections.verification,
  route: GIVING_ROUTE_COPY.dashboard.title,
  bank: GIVING_COPY.setup.sections.bank,
};

/**
 * What tapping a notification does, worked out from its link: "Opens Withdraw", "Opens the tip",
 * "Opens Settings › Plan". Null for a link outside the dashboard, or a page not named here: a row
 * says nothing rather than guess (owner, 13 Dec 2026).
 */
export function notifTapHint(href: string): string | null {
  if (!href.startsWith('/dashboard')) return null;
  const url = new URL(href, 'https://tipme.invalid');
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  if (url.pathname.split('/')[1] !== 'dashboard') return null;
  const hash = url.hash.slice(1);
  const [page = '', sub] = parts;
  if (page === 'tips' && sub) return 'Opens the tip';
  if (page === 'giving' && sub === 'settlement')
    return `Opens Giving › ${GIVING_SETTLEMENT_COPY.nav}`;
  if (sub) return null;
  const name = PAGES[page];
  if (!name) return null;
  const section =
    page === 'settings'
      ? SETTINGS[hash]
      : page === 'giving'
        ? GIVING[hash]
        : page === 'business' && hash === 'plan'
          ? 'Plan'
          : undefined;
  return section ? `Opens ${name} › ${section}` : `Opens ${name}`;
}
