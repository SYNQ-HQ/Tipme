'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  NavIcon,
  type NavIconName,
} from '@/components/dashboard-poster/nav-icons';
import { wireTapFx } from '@/components/dashboard-poster/effects';
import {
  playSound,
  SoundToggle,
} from '@/components/dashboard-poster/sound-toggle';
import { PosterFooter } from '@/components/dashboard-poster/lower/poster-footer';
import {
  StickerBomb,
  StickerFrame,
  useModalOpen,
} from '@/components/dashboard-poster/sticker-bomb';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { stickersShown } from '@/lib/sticker-bomb';
import {
  isCurrent,
  TABBAR_HREFS,
  themeFor,
  type NavLink,
} from '@/lib/dashboard-nav';
import {
  PosterAvatar,
  PosterMore,
  type PosterMoreGroup,
  type PosterWho,
} from './poster-more';

// The poster dashboard's frame (plan 2026-12-12-dashboard-home-fidelity, Task 1): the reference's
// desktop top row (tipme-dashboard skill, COMPONENTS §2; every-screen.html `.navx`) in place of
// today's bar, behind the dashboard_poster switch. Styles: dashboard-poster-shell.css, under .dps.

export type PosterTheme = 'light' | 'dark';

// The reference's key (and the landing's), so one choice holds on both.
const THEME_KEY = 'tm-theme';

// Who to tell when the theme changes in this tab (storage events only reach other tabs).
const themeListeners = new Set<() => void>();

function readTheme(): PosterTheme {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    // Storage blocked: the system's setting.
  }
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function subscribeTheme(onChange: () => void) {
  themeListeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    themeListeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The frame's light or dark theme, as the reference sets it: the saved choice, else the system's.
 * The server cannot know it, so the first paint is light. The scenes (Home's purple) look the same
 * in both themes, so Home does not change when it is read.
 */
export function usePosterTheme(): [PosterTheme, () => void] {
  const theme = useSyncExternalStore<PosterTheme>(
    subscribeTheme,
    readTheme,
    () => 'light',
  );
  const toggle = useCallback(() => {
    try {
      localStorage.setItem(
        THEME_KEY,
        readTheme() === 'dark' ? 'light' : 'dark',
      );
    } catch {
      // Storage blocked: nothing to remember the choice in, so it cannot change.
    }
    themeListeners.forEach((listener) => listener());
  }, []);
  return [theme, toggle];
}

export function PosterFrame({
  pathname,
  tabs,
  more,
  needsFix,
  newUpdates,
  who,
  theme,
  onTheme,
  badge,
  bell,
  account,
  banners,
  children,
  logo = { href: '/dashboard', label: 'TipMe dashboard home' },
  navLabel = 'Dashboard',
  strip,
  current = (href: string) => isCurrent(pathname, href),
  allTab,
  moreTitle,
  moreGroups,
  meLabel,
  tabbar,
}: {
  pathname: string;
  tabs: NavLink[];
  /** The More sheet's links. */
  more: NavLink[];
  /** The links whose page needs the person's attention: a dot on the tab. */
  needsFix: ReadonlySet<string>;
  /** Whether What's new has an update the person has not seen (a dot in More). */
  newUpdates: boolean;
  /** The signed-in page, for the account chip and More; null until it has loaded. */
  who: PosterWho | null;
  theme: PosterTheme;
  onTheme: () => void;
  badge: ReactNode;
  bell: ReactNode;
  /** The account switcher, or Sign out: at the foot of the More sheet. */
  account: ReactNode;
  banners: ReactNode;
  children: ReactNode;
  // The admin (plan 2026-12-14-ops-poster-shell) draws the same frame with its own parts; left
  // out, each is the dashboard's.
  /** The wordmark's link and name. */
  logo?: { href: string; label: string };
  /** The top row's and the tab bar's accessible name. */
  navLabel?: string;
  /** A strip above the top row (the admin's "Staff area" line). */
  strip?: ReactNode;
  /** Whether a top-row tab is the open page's. */
  current?: (href: string) => boolean;
  /** A last tab that opens the More sheet (the admin's "All 25"). */
  allTab?: string;
  /** The More sheet's title and grouped links (the admin's All screens). */
  moreTitle?: string;
  moreGroups?: PosterMoreGroup[];
  /** The account chip's words when there is no page to show (the admin's role). */
  meLabel?: string;
  /** The phone tab bar's items, given the way to open More. */
  tabbar?: (more: { open: () => void; expanded: boolean }) => ReactNode;
}) {
  // Open on one address only: moving to another page closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const moreOpen = openAt === pathname;
  const openMore = () => setOpenAt(pathname);
  const closeMore = useCallback(() => setOpenAt(null), []);
  // More is current on every page that is not one of the tab bar's own four.
  const moreCurrent = !TABBAR_HREFS.some((href) => isCurrent(pathname, href));
  const welcome = pathname === '/dashboard/welcome';
  // The sticker bomb on every screen but Withdraw, and not while a sheet or dialog is open
  // (owner, 13 Dec 2026: DESIGN §13 item 2, option A). The stickers are kept in this browser, so
  // the same ones follow the person from screen to screen.
  const stickers = stickersShown({ pathname, modalOpen: useModalOpen() });
  // Sparks and the tap sound on every pill, tab, icon button and sticker in the frame (MOTION §2).
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = view.current?.closest('main');
    if (!root) return;
    return wireTapFx(root, {
      reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      lite: () => readDashboardLite(window),
      play: playSound,
    });
  }, []);
  const tab = (href: string, label: string, icon: NavIconName) => (
    <Link
      href={href}
      aria-current={isCurrent(pathname, href) ? 'page' : undefined}
    >
      <NavIcon name={icon} />
      {label}
    </Link>
  );

  return (
    <StickerFrame.Provider value={true}>
      {strip}
      {/* The welcome is a moment of its own: no top row around it (as in today's shell). */}
      {!welcome && (
        <div className="dps-wrap">
          <header className="dps-nav">
            <Link className="dps-logo" href={logo.href} aria-label={logo.label}>
              tip<span>me</span>
            </Link>
            <nav className="dps-tabs" aria-label={navLabel}>
              {tabs.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={current(link.href) ? 'page' : undefined}
                >
                  {link.label}
                  {needsFix.has(link.href) && (
                    <i className="dps-dot">
                      <span className="sr-only"> (needs your attention)</span>
                    </i>
                  )}
                </Link>
              ))}
              {allTab && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={moreOpen}
                  onClick={openMore}
                >
                  {allTab}
                </button>
              )}
            </nav>
            {badge}
            <SoundToggle />
            {/* Only Home is built for the dark theme so far (themeFor): the button is there only. */}
            {themeFor(pathname, 'dark') === 'dark' && (
              <button
                type="button"
                className="dps-icon"
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                onClick={onTheme}
              >
                <NavIcon name={theme === 'dark' ? 'sun' : 'moon'} />
              </button>
            )}
            {bell}
            {who && (
              <button
                type="button"
                className="dps-me"
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                onClick={openMore}
              >
                <PosterAvatar who={who} size={34} />
                {who.name.trim().split(/\s+/)[0]}
                {who.pro && <span className="dps-tag">Pro</span>}
              </button>
            )}
            {!who && meLabel && (
              <button
                type="button"
                className="dps-me"
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                onClick={openMore}
              >
                <span className="dps-av" aria-hidden="true">
                  {(Array.from(meLabel)[0] ?? '').toUpperCase()}
                </span>
                {meLabel}
              </button>
            )}
          </header>
        </div>
      )}
      <div ref={view} className="dps-view">
        {banners}
        {children}
        {/* The poster's own footer line and giant wordmark: the site footer is not shown here. */}
        <PosterFooter />
      </div>
      {!welcome && (
        <nav className="dps-tabbar" aria-label={navLabel}>
          {tabbar ? (
            tabbar({ open: openMore, expanded: moreOpen })
          ) : (
            <>
              {tab('/dashboard', 'Home', 'home')}
              {tab('/dashboard/tips', 'Tips', 'tips')}
              <Link
                className="dps-qrb"
                href="/dashboard/qr"
                aria-label="My QR"
                aria-current={
                  isCurrent(pathname, '/dashboard/qr') ? 'page' : undefined
                }
              >
                <NavIcon name="qr" />
              </Link>
              {tab('/dashboard/withdraw', 'Withdraw', 'withdraw')}
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                aria-current={moreCurrent ? 'page' : undefined}
                onClick={openMore}
              >
                <NavIcon name="more" />
                More
              </button>
            </>
          )}
        </nav>
      )}
      <PosterMore
        open={moreOpen}
        onClose={closeMore}
        more={more}
        needsFix={needsFix}
        newUpdates={newUpdates}
        who={who}
        title={moreTitle}
        groups={moreGroups}
      >
        {account}
      </PosterMore>
      {stickers && <StickerBomb fromFrame />}
    </StickerFrame.Provider>
  );
}
