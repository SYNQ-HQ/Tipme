import type { NavIconName } from './nav-icon';

// The icons themselves are in nav-icon.tsx, which public pages may draw too; which dashboard page has
// which is here.
export { NavIcon, type NavIconName } from './nav-icon';

/** The icon for a dashboard link in the More sheet (the reference's ROUTES and moreSheet). */
export function iconFor(href: string): NavIconName {
  if (href.startsWith('/@')) return 'page';
  const ICONS: Record<string, NavIconName> = {
    '/dashboard': 'home',
    '/dashboard/tips': 'tips',
    '/dashboard/earnings': 'earn',
    '/dashboard/withdraw': 'withdraw',
    '/dashboard/campaigns': 'camp',
    '/dashboard/qr': 'qr',
    '/dashboard/settings': 'set',
    '/dashboard/whats-new': 'news',
    '/dashboard/help': 'help',
    '/dashboard/business': 'user2',
    '/dashboard/work': 'user2',
    '/dashboard/referrals': 'share',
    '/dashboard/giving': 'tips',
    '/dashboard/pro': 'star',
    '/dashboard/developers': 'code',
  };
  return ICONS[href] ?? 'chev';
}
