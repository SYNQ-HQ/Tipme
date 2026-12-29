'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Wordmark } from '@/components/brand';
import { PosterOnContext } from '@/components/dashboard-poster/device-prefs';
import {
  NavIcon,
  type NavIconName,
} from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { OpsCalm } from '@/components/ops/ops-calm';
import { OpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  opsMenuCurrent,
  opsMenuGroups,
  type OpsMenuFeatures,
} from '@/lib/ops-menu';
import {
  opsPhoneTabs,
  opsPosterGroups,
  opsPosterRedesigned,
} from '@/lib/ops-poster';
import { opsGroupPages, opsRedesignTabs, opsTabMark } from '@/lib/ops-redesign';

const APPROVALS = '/ops/approvals';
const under = (href: string, pathname: string) =>
  href === '/ops'
    ? pathname === '/ops'
    : pathname === href || pathname.startsWith(`${href}/`);

/**
 * The admin in the redesigned dashboard's look (owner, 27 Dec 2026), behind the ops_redesign switch:
 * the dashboard's own top row and phone bar, with the pages of the open group beside each other and
 * every page one press away. The menu is today's (opsMenuGroups: the same permissions and switched-on
 * features), grouped as the poster admin groups it, and the pages are the poster's own, drawn calmly
 * (ops-calm.tsx).
 */
export function OpsRedesignFrame({
  permissions,
  features,
  pathname,
  approvals,
  role,
  onLeave,
  children,
}: {
  permissions: readonly string[];
  features?: OpsMenuFeatures;
  pathname: string;
  /** Requests this person could decide now (null: not read). */
  approvals: number | null;
  role: string;
  onLeave: () => void;
  /** The fresh-code prompt, the notices and the page. */
  children: ReactNode;
}) {
  // Open on one address only: moving to another page closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const menu = opsMenuGroups(permissions, features);
  const groups = opsPosterGroups(menu);
  const tabs = opsRedesignTabs(groups);
  const phone = opsPhoneTabs(groups);
  const beside = opsGroupPages(groups, pathname);
  // On a phone the row slides: the open page's link is brought into it.
  const row = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const nav = row.current;
    const link = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && link)
      nav.scrollLeft =
        link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2;
    // The menu can arrive after the page: its row is new then.
  }, [pathname, beside?.links.length]);
  const here = opsMenuCurrent(
    menu.flatMap((group) => group.links),
    pathname,
  );
  const count = groups.reduce((n, group) => n + group.links.length, 0);
  const waiting = approvals !== null && approvals > 0 ? approvals : null;
  const badge = waiting !== null && (
    <span className="opr-count">
      {waiting}
      <span className="sr-only"> waiting for you</span>
    </span>
  );
  const bottom: { href: string; label: string; icon: NavIconName }[] = [
    { href: '/ops', label: 'Overview', icon: 'home' },
    { href: APPROVALS, label: 'Approvals', icon: 'check' },
    ...(phone.issues
      ? [{ href: '/ops/issues', label: 'Issues', icon: 'help' as const }]
      : []),
    ...(phone.people
      ? [{ href: '/ops/users', label: 'People', icon: 'user2' as const }]
      : []),
  ];

  return (
    <main
      id="main"
      tabIndex={-1}
      className="dashboard-page dps ops-dps opr"
      data-area="ops"
      data-theme="light"
    >
      <div className="opr-in">
        <header className="opr-bar">
          <Link
            className="opr-logo"
            href="/ops"
            aria-label="TipMe admin overview"
          >
            <Wordmark label={null} />
          </Link>
          <nav className="opr-menu" aria-label="Admin">
            {tabs.map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={opsTabMark(tab, pathname, beside)}
              >
                {tab.label}
                {tab.href === APPROVALS && badge}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            className="opr-all"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpenAt(pathname)}
          >
            All {count} pages
          </button>
          <button type="button" className="opr-leave" onClick={onLeave}>
            Leave admin
          </button>
        </header>
        <p className="opr-strip" role="note">
          Staff area · every view and action is recorded
        </p>
        {beside && (
          <nav
            ref={row}
            className="opr-beside"
            aria-label={`${beside.label} pages`}
          >
            {beside.links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={link.current ? 'page' : undefined}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="opr-page">
          <PosterOnContext.Provider value={true}>
            <OpsPosterOn.Provider value={true}>
              <OpsCalm.Provider value={true}>
                {opsPosterRedesigned(pathname) ? (
                  children
                ) : (
                  // A page the poster admin never drew: today's, its parts on the new cards.
                  <div className="ops-page opr-today">{children}</div>
                )}
              </OpsCalm.Provider>
            </OpsPosterOn.Provider>
          </PosterOnContext.Provider>
        </div>
      </div>
      <nav
        className="opr-bottom"
        aria-label="Admin, bottom"
        data-items={bottom.length + 1}
      >
        {bottom.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            aria-current={
              under(link.href, pathname)
                ? 'page'
                : beside?.links.some((one) => one.href === link.href)
                  ? 'true'
                  : undefined
            }
          >
            <NavIcon name={link.icon} />
            {link.label}
            {link.href === APPROVALS && badge}
          </Link>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpenAt(pathname)}
        >
          <NavIcon name="more" />
          More
        </button>
      </nav>
      <PosterSheet
        open={open}
        onClose={() => setOpenAt(null)}
        title={`All ${count} pages`}
        className="opr-more"
        testId="ops-all-pages"
      >
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h3>{group.label}</h3>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={here?.href === link.href ? 'page' : undefined}
                    onClick={() => setOpenAt(null)}
                  >
                    {link.label}
                    {link.href === APPROVALS && badge}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="opr-who">
          <span>
            Your role <b>{role === 'owner' ? 'Owner' : role}</b>
          </span>
          <button type="button" className="opr-leave" onClick={onLeave}>
            Leave admin
          </button>
        </div>
      </PosterSheet>
    </main>
  );
}
