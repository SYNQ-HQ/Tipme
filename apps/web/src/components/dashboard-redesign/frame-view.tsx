'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AvatarImage } from '@/components/avatar';
import { Wordmark } from '@/components/brand';
import {
  iconFor,
  NavIcon,
  type NavIconName,
} from '@/components/dashboard-poster/nav-icons';
import { hasAvatar } from '@/lib/avatar-source';
import { isCurrent, TABBAR_HREFS, type NavLink } from '@/lib/dashboard-nav';
import { Dot } from './dot';

/** The signed-in page, as the account button and the More sheet show it. */
export type Who = {
  name: string;
  handle: string;
  pro: boolean;
  avatarPath: string | null;
};

/** The page's photo, or its first letter on purple. Decoration: something beside it names it. */
export function Avatar({ who, size }: { who: Who; size: number }) {
  return (
    <span
      className="dr-avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      {hasAvatar(who.avatarPath) ? (
        <AvatarImage
          src={who.avatarPath}
          name={who.name}
          width={size}
          height={size}
          sizes={`${size}px`}
        />
      ) : (
        (Array.from(who.name.trim())[0] ?? '').toUpperCase()
      )}
    </span>
  );
}

const BOTTOM: readonly { href: string; label: string; icon: NavIconName }[] = [
  { href: '/dashboard', label: 'Home', icon: 'home' },
  { href: '/dashboard/tips', label: 'Tips', icon: 'tips' },
  { href: '/dashboard/qr', label: 'My QR', icon: 'qr' },
  { href: '/dashboard/withdraw', label: 'Withdraw', icon: 'withdraw' },
];

/**
 * The redesigned dashboard's frame, as the approved board draws it (24 Dec 2026): the logo, the
 * menu, the bell and the account button on top; on a phone the menu is the bar at the bottom.
 * Drawing only: frame.tsx holds its state.
 */
export function RedesignFrameView({
  pathname,
  tabs,
  needsFix,
  who,
  bell,
  online,
  banners,
  moreOpen,
  onMore,
  children,
}: {
  pathname: string;
  tabs: readonly NavLink[];
  /** The pages with something to fix: a dot in the menu. */
  needsFix: ReadonlySet<string>;
  who: Who | null;
  bell: ReactNode;
  online: boolean;
  /** Notices above the page: the pilot notice, a paused page, things to fix. */
  banners: ReactNode;
  moreOpen: boolean;
  onMore: () => void;
  children: ReactNode;
}) {
  const current = (href: string) =>
    // A week or a month is a look back from Earnings; the design is Settings' My page.
    isCurrent(
      pathname.startsWith('/dashboard/reports/')
        ? '/dashboard/earnings'
        : pathname === '/dashboard/studio'
          ? '/dashboard/settings'
          : pathname,
      href,
    )
      ? 'page'
      : undefined;
  const fix = (href: string) =>
    needsFix.has(href) && <Dot words="needs your attention" />;
  // On a phone a page that needs fixing may sit under More.
  const fixUnderMore = [...needsFix].some(
    (href) => !TABBAR_HREFS.includes(href),
  );
  // A login with no page has no Home, Tips, QR or Withdraw: its own pages stand there instead.
  const bottom = who
    ? BOTTOM
    : tabs.slice(0, 4).map((link) => ({ ...link, icon: iconFor(link.href) }));
  return (
    <>
      <div className="dr-in">
        <header className="dr-bar">
          <Link className="dr-logo" href="/dashboard" aria-label="TipMe, home">
            <Wordmark label={null} />
          </Link>
          <nav className="dr-menu" aria-label="Main">
            {tabs.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={current(link.href)}
              >
                {link.label}
                {fix(link.href)}
              </Link>
            ))}
          </nav>
          {bell}
          <button
            type="button"
            className={who ? 'dr-me' : 'dps-icon'}
            aria-label="Your account and more pages"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            onClick={onMore}
          >
            {who ? <Avatar who={who} size={44} /> : <NavIcon name="more" />}
          </button>
        </header>
        <div className="dr-page">
          {!online && (
            <div className="dr-notice dr-notice--quiet" role="status">
              <NavIcon name="info" />
              <span>You’re offline. Showing what we last had.</span>
            </div>
          )}
          {banners}
          {children}
        </div>
      </div>
      <nav
        className="dr-bottom"
        aria-label="Main, bottom"
        data-items={bottom.length + 1}
      >
        {bottom.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current(link.href)}
          >
            <NavIcon name={link.icon} />
            {link.label}
            {fix(link.href)}
          </Link>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          onClick={onMore}
        >
          <NavIcon name="more" />
          More
          {fixUnderMore && <Dot words="needs your attention" />}
        </button>
      </nav>
    </>
  );
}
