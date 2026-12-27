// The redesigned account menu and notifications as pure functions (batch 4, approved 24 Dec 2026).
// Relative imports only: node --test reads this file.
import type { NotificationView } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  POSTER_TAB_HREFS,
  PRO,
  REFERRALS,
  WHATS_NEW,
  type NavLink,
} from './dashboard-nav.ts';
import { DEVELOPERS } from './developers/developer-paths.ts';
import type { Hat } from './hats.ts';
import { notificationLink } from './notification-link.ts';
import { dayKey } from './lagos-time.ts';
import { notifIcon } from './poster-notifs.ts';

/** What the person is to a place in the menu: "You own it", "You work at Surulere". */
export function hatWords(hat: Hat, pro: boolean): string {
  if (hat.kind === 'page') return `${pro ? 'Pro' : 'Free'}, @${hat.handle}`;
  if (hat.kind === 'work') return `You work at ${hat.locationName}`;
  if (hat.kind === 'giving') return GIVING_COPY.setup.hatDetail(hat.role);
  const role = hat.kind === 'owner' ? 'You own it' : 'You manage it';
  if (hat.status === 'pending') return `${role}, waiting for TipMe`;
  if (hat.status === 'suspended') return `${role}, paused by TipMe`;
  return role;
}

/** The menu's own names, where they differ from today's bar. */
const NAMES: Readonly<Record<string, string>> = {
  '/dashboard/help': 'Help',
};
const isMyPage = (href: string) => href.startsWith('/@');

/** The board's order; a page not named here goes before Settings. */
const ORDER = [
  '/dashboard/earnings',
  '/dashboard/campaigns',
  '/@',
  PRO,
  REFERRALS,
  DEVELOPERS,
  '',
  '/dashboard/settings',
  WHATS_NEW,
  '/dashboard/help',
];
const place = (href: string) => {
  const at = ORDER.indexOf(isMyPage(href) ? '/@' : href);
  return at === -1 ? ORDER.indexOf('') : at;
};

/** A page each kind of place already opens, so it isn't repeated as a link under them. */
const PLACE: Readonly<Record<string, readonly Hat['kind'][]>> = {
  '/dashboard/business': ['owner', 'manager'],
  '/dashboard/work': ['work'],
  '/dashboard/giving': ['giving'],
};

export type MenuLink = {
  href: string;
  label: string;
  /** In the menu along the top already: shown on phones only. */
  phone: boolean;
};

/**
 * The menu's links: every page the phone's bar lacks (`more`, from moreLinks), less the places
 * listed above them. Someone invited to a business but not on its team yet has no place there, so
 * their Work link stays.
 */
export function menuLinks(
  more: readonly NavLink[],
  hats: readonly Hat[],
): MenuLink[] {
  const listed = more.filter(
    (link) =>
      !PLACE[link.href]?.some((kind) => hats.some((h) => h.kind === kind)),
  );
  return [...listed]
    .sort((a, b) => place(a.href) - place(b.href))
    .map((link) => ({
      href: link.href,
      label: isMyPage(link.href)
        ? 'See my page'
        : (NAMES[link.href] ?? link.label),
      phone: (POSTER_TAB_HREFS as readonly string[]).includes(link.href),
    }));
}

const DAY_MS = 86_400_000;

/**
 * The week a weekly report is about: the one before the week it was written in, on Lagos days.
 * "2026-W51".
 */
export function reportWeek(createdAt: string): string {
  const day = new Date(Date.parse(dayKey(createdAt)) - 7 * DAY_MS);
  // The ISO week belongs to the year its Thursday is in.
  const thursday = new Date(
    day.getTime() + (4 - (day.getUTCDay() || 7)) * DAY_MS,
  );
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(
    ((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7,
  );
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * The page a notification is about. Today's bell links only the ones that ask for something; here
 * each opens its page, and one with no page of its own (null) is plain words.
 */
export function noticeHref(
  n: Pick<
    NotificationView,
    'kind' | 'tipId' | 'givingOrganisationId' | 'businessId' | 'createdAt'
  >,
): string | null {
  const today = notificationLink(n.kind, n.givingOrganisationId, n.businessId);
  if (today) return today.href;
  switch (n.kind) {
    case 'tip':
      return n.tipId ? `/dashboard/tips/${n.tipId}` : '/dashboard/tips';
    case 'weekly_report':
      return `/dashboard/reports/${reportWeek(n.createdAt)}`;
    case 'business_verified':
      return n.businessId
        ? `/dashboard/business?business=${encodeURIComponent(n.businessId)}`
        : '/dashboard/business';
    case 'collect_reminder':
    case 'collect_verified':
    case 'collect_name_recheck':
    case 'collect_bank_review':
    case 'collect_bank_approved':
    case 'dispute_hold':
      return '/dashboard/withdraw';
    default:
      return null;
  }
}

export type NoticeIcon = 'tips' | 'withdraw' | 'cal' | 'user2' | 'bell';

export function noticeIcon(kind: string): NoticeIcon {
  const icon = notifIcon(kind);
  // A business's money (a share held back, its bank) is the money arrow; the rest is people.
  if (kind.startsWith('business_') && icon !== 'withdraw') return 'user2';
  return icon === 'heart' ? 'tips' : icon;
}
