// The dashboard's navigation, shared by today's bar and the poster frame (plan
// 2026-12-12-dashboard-home-fidelity, Task 1). Relative imports only: node --test reads this file.

export const WHATS_NEW = '/dashboard/whats-new';
export const REFERRALS = '/dashboard/referrals';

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

/** The reference's top row (every-screen.html, NAV), in its order. */
export const POSTER_TAB_HREFS = [
  '/dashboard',
  '/dashboard/tips',
  '/dashboard/earnings',
  '/dashboard/withdraw',
  '/dashboard/campaigns',
  '/dashboard/qr',
  '/dashboard/settings',
] as const;

const WITHDRAW: NavLink = {
  href: '/dashboard/withdraw',
  label: 'Withdraw',
  phone: false,
};

const isPosterTab = (href: string) =>
  (POSTER_TAB_HREFS as readonly string[]).includes(href);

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

/** Every link that is not a top-row tab, in `all`'s order (the More sheet's links). */
export function moreLinks(all: readonly NavLink[]): NavLink[] {
  return all.filter((link) => !isPosterTab(link.href));
}

/** The frame's scene per page: Home is the purple poster; every other page keeps the cream. */
export function sceneFor(pathname: string): 'purple' | null {
  return pathname === '/dashboard' ? 'purple' : null;
}
