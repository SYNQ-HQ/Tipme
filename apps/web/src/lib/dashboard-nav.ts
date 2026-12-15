import { isGivingGiftPath } from './poster-giving-gift.ts';
import { isGivingReceiptPath } from './poster-giving-receipt.ts';

// The dashboard's navigation, shared by today's bar and the poster frame (plan
// 2026-12-12-dashboard-home-fidelity, Task 1). Relative imports only: node --test reads this file.

export const WHATS_NEW = '/dashboard/whats-new';
export const REFERRALS = '/dashboard/referrals';
/** The poster Pro (SCREENS §14): in the More sheet only, never in today's bar. */
export const PRO = '/dashboard/pro';

export type NavLink = { href: string; label: string; phone: boolean };

/**
 * The dashboard's navigation: a segmented control on a desktop, the fixed four-item tab bar on a
 * phone (My QR is not in the bar: Show QR sits beside Withdraw on Home; What's new is a small link
 * beside the bell instead, owner's answer of 6 Nov 2026).
 */
export const links = (
  handle: string | null,
  business: {
    business: boolean;
    work: boolean;
    giving?: boolean;
    referrals?: boolean;
  } = {
    business: false,
    work: false,
  },
) =>
  [
    { href: '/dashboard', label: 'Home', phone: true },
    { href: '/dashboard/tips', label: 'Tips', phone: true },
    // Pro insights: earnings for everyone (the basics on Free), and campaign links.
    { href: '/dashboard/earnings', label: 'Earnings', phone: false },
    { href: '/dashboard/campaigns', label: 'Campaigns', phone: false },
    ...(handle ? [{ href: `/@${handle}`, label: 'My page', phone: true }] : []),
    { href: '/dashboard/qr', label: 'My QR', phone: false },
    // Referral links (spec 2026-12-08 §8): every account, only while the referrals switch is on.
    ...(business.referrals
      ? [{ href: REFERRALS, label: 'Referrals', phone: false }]
      : []),
    // TipMe for businesses: only for someone who manages one, or works at or is invited to one.
    // Never in the phone's four-item bar.
    ...(business.business
      ? [{ href: '/dashboard/business', label: 'Business', phone: false }]
      : []),
    ...(business.work
      ? [{ href: '/dashboard/work', label: 'Work', phone: false }]
      : []),
    // TipMe Giving (Task 10): only for someone who helps run an organisation, with the switch on.
    ...(business.giving
      ? [{ href: '/dashboard/giving', label: 'Giving', phone: false }]
      : []),
    { href: WHATS_NEW, label: 'What’s new', phone: false },
    { href: '/dashboard/settings', label: 'Settings', phone: true },
    { href: '/dashboard/help', label: 'Get help', phone: false },
  ] as const;

/**
 * Business sign-up, Task D4: the nav for a login with a business and no page. The personal links
 * are hidden, not greyed; Business (and Referrals, while that switch is on) take places in the
 * phone's bar.
 */
export const accountOnlyLinks = (business: {
  business: boolean;
  work: boolean;
  referrals?: boolean;
}) =>
  [
    ...(business.business
      ? [{ href: '/dashboard/business', label: 'Business', phone: true }]
      : []),
    ...(business.work
      ? [{ href: '/dashboard/work', label: 'Work', phone: true }]
      : []),
    // The link belongs to the login, so a login with no page has it too. It takes a place in the
    // phone's bar: with no page there is no Home and so no More links to reach it from. Business,
    // Work, Referrals and Settings still fit the bar's four places.
    ...(business.referrals
      ? [{ href: REFERRALS, label: 'Referrals', phone: true }]
      : []),
    { href: WHATS_NEW, label: 'What’s new', phone: false },
    { href: '/dashboard/settings', label: 'Settings', phone: true },
    { href: '/dashboard/help', label: 'Get help', phone: false },
  ] as const;

export const isCurrent = (pathname: string, href: string) =>
  href === '/dashboard'
    ? pathname === href
    : !href.startsWith('/@') &&
      (pathname === href || pathname.startsWith(`${href}/`));

/** The reference's top row (every-screen.html, NAV), in its order, and Giving. */
export const POSTER_TAB_HREFS = [
  '/dashboard',
  '/dashboard/tips',
  '/dashboard/earnings',
  '/dashboard/withdraw',
  '/dashboard/campaigns',
  '/dashboard/qr',
  // Giving board Q4 (owner, 15 Dec 2026): only for people who help run an organisation, so only
  // when `all` has it (links() adds it for them alone).
  '/dashboard/giving',
  '/dashboard/settings',
] as const;

const WITHDRAW: NavLink = {
  href: '/dashboard/withdraw',
  label: 'Withdraw',
  phone: false,
};

/**
 * The poster frame's top-row tabs: the reference's seven, in its order. Withdraw is a tab there,
 * though today's nav reaches it from Home only; the rest come from `all`, with its labels.
 */
export function posterTabs(all: readonly NavLink[]): NavLink[] {
  return POSTER_TAB_HREFS.flatMap((href) => {
    if (href === WITHDRAW.href) return [WITHDRAW];
    const link = all.find((l) => l.href === href);
    return link ? [link] : [];
  });
}

/** The phone tab bar's own pages (poster-frame.tsx): More holds every other one. */
export const TABBAR_HREFS: readonly string[] = [
  '/dashboard',
  '/dashboard/tips',
  '/dashboard/qr',
  '/dashboard/withdraw',
];

/**
 * The More sheet's links, as the reference's moreSheet(): every page the phone tab bar lacks, in
 * `all`'s order (Earnings and Campaigns first) with Settings moved before What's new and Get help.
 * More is the only way to these on a phone and up to 1100px, so none of them may be left out.
 */
export function moreLinks(all: readonly NavLink[]): NavLink[] {
  const rest = all.filter((link) => !TABBAR_HREFS.includes(link.href));
  const settings = rest.filter((link) => link.href === '/dashboard/settings');
  const others = rest.filter((link) => link.href !== '/dashboard/settings');
  const tail = others.findIndex((link) => link.href === WHATS_NEW);
  const ordered =
    tail === -1
      ? [...others, ...settings]
      : [...others.slice(0, tail), ...settings, ...others.slice(tail)];
  // TipMe Pro is listed as the reference's moreSheet() has it: before the business pages, or before
  // Settings when there are none. It is not in `all`, so today's bar never shows it.
  const before = ordered.findIndex((link) =>
    [
      '/dashboard/business',
      '/dashboard/work',
      '/dashboard/giving',
      '/dashboard/settings',
    ].includes(link.href),
  );
  const at = before === -1 ? ordered.length : before;
  return [
    ...ordered.slice(0, at),
    { href: PRO, label: 'TipMe Pro', phone: false },
    ...ordered.slice(at),
  ];
}

/** Page Studio (SCREENS §9: L2, lilac). */
const STUDIO = '/dashboard/studio';

/** A page of the tip list: Tips itself, or one tip's link (/dashboard/tips/<id>). */
const isTips = (pathname: string) =>
  pathname === '/dashboard/tips' || pathname.startsWith('/dashboard/tips/');

/** My QR itself; its print page (/dashboard/qr/print) is still today's. */
const isQr = (pathname: string) =>
  pathname === '/dashboard/qr' || pathname === '/dashboard/qr/';
/** Earnings, the page itself. */
const isEarnings = (pathname: string) =>
  pathname === '/dashboard/earnings' || pathname === '/dashboard/earnings/';
/** The list of campaigns, or the New campaign sheet over it (/dashboard/campaigns/new). A campaign's
 * own page (/dashboard/campaigns/<id>) is not in the reference and stays today's page. */
const isCampaigns = (pathname: string) =>
  pathname === '/dashboard/campaigns' ||
  pathname === '/dashboard/campaigns/new';

/** A monthly recap (/dashboard/reports/month/<month>). */
const isMonthRecap = (pathname: string) =>
  /^\/dashboard\/reports\/month\/[^/]+\/?$/.test(pathname);

/** A weekly report (/dashboard/reports/<week>); "month" is the recaps' own segment. */
const isWeekReport = (pathname: string) =>
  /^\/dashboard\/reports\/[^/]+\/?$/.test(pathname) &&
  !/^\/dashboard\/reports\/month\/?$/.test(pathname);
/** Business: the business home and Create your business (not the print page). */
const isBusiness = (pathname: string) =>
  /^\/dashboard\/business(\/apply)?\/?$/.test(pathname);
/** The Giving home (the Giving board's G1); its other pages are still today's. */
const isGivingHome = (pathname: string) =>
  pathname === '/dashboard/giving' || pathname === '/dashboard/giving/';
/** Giving's Transactions (the Giving board's G3): the base scene, built for light and dark. */
const isGivingTransactions = (pathname: string) =>
  pathname === '/dashboard/giving/transactions' ||
  pathname === '/dashboard/giving/transactions/';
/** Giving's Settlement (the Giving board's G6): purple, its withdraw sheet on the theme's colours,
 * so it is built for light and dark as Withdraw is. */
const isGivingSettlement = (pathname: string) =>
  pathname === '/dashboard/giving/settlement' ||
  pathname === '/dashboard/giving/settlement/';
/** A gift (the Giving board's G4): the base scene, built for light and dark. Not its receipt (G7).
 * The poster page's own check, so the frame's theme and the page never disagree. */
const isGivingGift = isGivingGiftPath;
/** A gift's receipt (the Giving board's G7): the base scene, built for light and dark. The poster
 * page's own check, so the frame's theme and the page never disagree. */
const isGivingReceipt = isGivingReceiptPath;

/** Giving's Reports (the Giving board's G5): purple, the same in light and dark (board Q1). */
const isGivingReports = (pathname: string) =>
  pathname === '/dashboard/giving/reports' ||
  pathname === '/dashboard/giving/reports/';

/** The remade pages, built for the dark theme. Every other page is still today's screen with no
 * dark tokens, so it stays light until it is remade. */
const isDarkReady = (pathname: string) =>
  pathname === '/dashboard' ||
  pathname === '/dashboard/withdraw' ||
  pathname === '/dashboard/whats-new' ||
  pathname === '/dashboard/help' ||
  pathname === '/dashboard/settings' ||
  pathname === PRO ||
  pathname === STUDIO ||
  isTips(pathname) ||
  isQr(pathname) ||
  isEarnings(pathname) ||
  isCampaigns(pathname) ||
  isWeekReport(pathname) ||
  isMonthRecap(pathname) ||
  isBusiness(pathname) ||
  isGivingTransactions(pathname) ||
  isGivingSettlement(pathname) ||
  isGivingGift(pathname) ||
  isGivingReceipt(pathname);

/** The frame's theme on a page: the saved or system theme on a remade page, light elsewhere. */
export function themeFor(
  pathname: string,
  theme: 'light' | 'dark',
): 'light' | 'dark' {
  return isDarkReady(pathname) ? theme : 'light';
}

/**
 * The frame's scene per page: Home, Withdraw, What's new, Pro, a weekly report and Giving's Reports
 * are purple posters,
 * Tips (and a tip's link), My QR and Page Studio lilac (reference `studio: 'lilac'`), Earnings,
 * Campaigns, a monthly recap and Business ink (DESIGN §5 scene table; the reference's scene map,
 * week purple, month and business ink); every other page keeps the cream, Settings included (its
 * base scene, SCREENS.md §8).
 */
export function sceneFor(pathname: string): 'purple' | 'lilac' | 'ink' | null {
  if (isCampaigns(pathname)) return 'ink';
  if (
    pathname === '/dashboard' ||
    pathname === '/dashboard/withdraw' ||
    pathname === '/dashboard/whats-new' ||
    pathname === PRO ||
    isWeekReport(pathname) ||
    isGivingSettlement(pathname) ||
    isGivingReports(pathname)
  )
    return 'purple';
  if (
    isEarnings(pathname) ||
    isMonthRecap(pathname) ||
    isBusiness(pathname) ||
    isGivingHome(pathname)
  )
    return 'ink';
  return isTips(pathname) || isQr(pathname) || pathname === STUDIO
    ? 'lilac'
    : null;
}
