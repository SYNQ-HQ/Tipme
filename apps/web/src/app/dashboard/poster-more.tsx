'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AvatarImage } from '@/components/avatar';
import { iconFor, NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { hasAvatar } from '@/lib/avatar-source';
import { WHATS_NEW, type NavLink } from '@/lib/dashboard-nav';

// The poster frame's More sheet (plan 2026-12-12-dashboard-home-fidelity, Task 2): the reference's
// moreSheet (every-screen.html; COMPONENTS §15 sheet), drawn by the shared PosterSheet (a native
// modal dialog: focus stays in it, Escape closes it, focus goes back to the button that opened it).

/** The signed-in page, as the account chip and the More sheet show it. */
export type PosterWho = {
  name: string;
  handle: string;
  pro: boolean;
  avatarPath: string | null;
};

/** The reference's `.av`: the page's photo, or its first letter on purple. */
export function PosterAvatar({ who, size }: { who: PosterWho; size: number }) {
  return (
    <span className="dps-av" aria-hidden="true">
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

/** A group of links in the admin's All screens sheet (admin.html's `.omore`). */
export type PosterMoreGroup = {
  label: string;
  links: { href: string; label: string; current: boolean }[];
};

export function PosterMore({
  open,
  onClose,
  more,
  needsFix,
  newUpdates,
  who,
  title = 'More',
  groups,
  children,
}: {
  open: boolean;
  onClose: () => void;
  more: NavLink[];
  needsFix: ReadonlySet<string>;
  newUpdates: boolean;
  who: PosterWho | null;
  /** The sheet's title: More on the dashboard, the admin's "All 25 screens". */
  title?: string;
  /** The admin's grouped list, in place of the dashboard's `more` links. */
  groups?: PosterMoreGroup[];
  /** The account switcher, or Sign out. */
  children: ReactNode;
}) {
  return (
    <PosterSheet open={open} onClose={onClose} title={title}>
      {groups ? (
        <div className="dps-omore">
          {groups.map((group) => (
            <div key={group.label}>
              <h3>{group.label}</h3>
              {group.links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={link.current ? 'page' : undefined}
                  onClick={onClose}
                >
                  {link.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="dps-morelist">
          {more.map((link) => (
            <Link key={link.href} href={link.href} onClick={onClose}>
              <span className="dps-ic">
                <NavIcon name={iconFor(link.href)} />
              </span>
              {link.label}
              {(needsFix.has(link.href) ||
                (link.href === WHATS_NEW && newUpdates)) && (
                <i className="dps-dot">
                  <span className="sr-only">
                    {needsFix.has(link.href)
                      ? ' (needs your attention)'
                      : ' (new updates)'}
                  </span>
                </i>
              )}
            </Link>
          ))}
        </div>
      )}
      {who && (
        <div className="dps-who">
          <PosterAvatar who={who} size={34} />
          <span>
            <b>{who.name}</b>
            <span className="dps-mute">
              @{who.handle} · {who.pro ? 'Pro' : 'Free'}
            </span>
          </span>
        </div>
      )}
      {children}
    </PosterSheet>
  );
}
