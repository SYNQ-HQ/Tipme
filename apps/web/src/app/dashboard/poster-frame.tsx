'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import { Wordmark } from '@/components/brand';
import {
  reducedMotion,
  wireRipple,
  wireTapFx,
} from '@/components/dashboard-poster/effects';
import {
  playSound,
  SoundToggle,
} from '@/components/dashboard-poster/sound-toggle';
import { PosterFooter } from '@/components/dashboard-poster/lower/poster-footer';
import {
  PosterOnContext,
  usePosterCursor,
} from '@/components/dashboard-poster/device-prefs';
import {
  StickerBomb,
  StickerFrame,
  useModalOpen,
} from '@/components/dashboard-poster/sticker-bomb';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { effectRuns } from '@/lib/dashboard-prefs';
import {
  WIPE_EASE,
  WIPE_FADE_MS,
  WIPE_MS,
  WIPE_WAIT_MS,
  wipeColour,
  wipeTarget,
} from '@/lib/dashboard-fx';
import { stickersShown } from '@/lib/sticker-bomb';
import { EverywhereHints } from '@/components/dashboard-poster/hints';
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

/** A wipe on screen: its element, the path it is going to, and its give-up timer. */
type Wiping = { el: HTMLElement; to: string; timer: number };

/** The colour fades off the next screen (reference: 300ms), then is removed. */
function fadeWipe(wiping: { current: Wiping | null }) {
  const w = wiping.current;
  if (!w) return;
  wiping.current = null;
  window.clearTimeout(w.timer);
  const fade = w.el.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: WIPE_FADE_MS,
    fill: 'forwards',
  });
  fade.onfinish = () => w.el.remove();
  fade.oncancel = () => w.el.remove();
}

export function PosterFrame({
  pathname,
  tabs,
  more,
  needsFix,
  newUpdates,
  who,
  theme,
  darkPage = false,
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
  /** The page says it is built for dark though its path is not in DARK_READY (the 404). */
  darkPage?: boolean;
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
  // Not on the welcome either: its board (account entry A7) allows three effects only, none of them
  // the stickers.
  const stickers =
    stickersShown({ pathname, modalOpen: useModalOpen() }) && !welcome;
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
  // The press ripple on every pill (MOTION §1).
  useEffect(() => {
    const root = view.current?.closest('main');
    if (!root) return;
    return wireRipple(root, {
      reduced: reducedMotion,
      lite: () => readDashboardLite(window),
    });
  }, []);
  // The heart pointer (reference 675–678): mouse and pen only, never reduced or lite, and only
  // while the person keeps the Heart cursor (Settings, On this device). On every poster screen,
  // calm ones like Settings too. Followed live, so turning reduced motion on, or choosing Normal
  // (in this tab or another), takes it away at once.
  const [cursor] = usePosterCursor();
  useEffect(() => {
    const root = view.current?.closest('main');
    if (!root) return;
    const fine = matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () =>
      root.classList.toggle(
        'dps-heart',
        effectRuns('heart', {
          cursor,
          moments: true,
          fine: fine.matches,
          reduced: reduced.matches,
          lite: readDashboardLite(window),
        }),
      );
    apply();
    fine.addEventListener('change', apply);
    reduced.addEventListener('change', apply);
    return () => {
      fine.removeEventListener('change', apply);
      reduced.removeEventListener('change', apply);
      root.classList.remove('dps-heart');
    };
  }, [cursor]);
  // The screen wipe (MOTION §6; reference route() 1648–1659): a click on a link to another
  // dashboard screen floods the next scene's colour from the tap point (430ms), then the screen
  // changes and the colour fades (300ms). Never on the first load, under reduced motion or lite.
  // The wipe never takes a tap (pointer-events none) and is gone once the next screen is there.
  const router = useRouter();
  const themeNow = useRef(theme);
  useEffect(() => {
    themeNow.current = theme;
  });
  const wiping = useRef<Wiping | null>(null);
  useEffect(() => {
    const root = view.current?.closest('main');
    if (!root) return;
    let at: [number, number] = [innerWidth / 2, innerHeight / 2];
    const onDown = (e: PointerEvent) => {
      at = [e.clientX, e.clientY];
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || wiping.current) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement)) return;
      const to = wipeTarget({
        href: a.pathname,
        origin: location.origin,
        linkOrigin: a.origin,
        from: location.pathname,
        button: e.button,
        modified: e.metaKey || e.ctrlKey || e.shiftKey || e.altKey,
        target: a.target,
        download: a.hasAttribute('download'),
        reduced: reducedMotion(),
        lite: readDashboardLite(window),
      });
      if (!to) return;
      // Next's Link sees the click handled and leaves it: the wipe navigates when it has flooded.
      e.preventDefault();
      const href = a.pathname + a.search + a.hash;
      const el = document.createElement('div');
      el.className = 'dps-wipe';
      el.setAttribute('aria-hidden', 'true');
      // Inline, as the sparks: it sits on the body, outside the frame's stylesheet scope.
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '70',
        pointerEvents: 'none',
        background: wipeColour(to, themeFor(to, themeNow.current)),
      });
      document.body.appendChild(el);
      playSound('whoosh');
      const circle = `${at[0]}px ${at[1]}px`;
      const flood = el.animate(
        [
          { clipPath: `circle(0px at ${circle})` },
          { clipPath: `circle(150vmax at ${circle})` },
        ],
        { duration: WIPE_MS, easing: WIPE_EASE, fill: 'forwards' },
      );
      // A slow next screen never keeps the colour up: it fades anyway.
      const timer = window.setTimeout(
        () => fadeWipe(wiping),
        WIPE_MS + WIPE_WAIT_MS,
      );
      wiping.current = { el, to, timer };
      flood.onfinish = () => router.push(href);
    };
    root.addEventListener('pointerdown', onDown, true);
    root.addEventListener('click', onClick, true);
    return () => {
      root.removeEventListener('pointerdown', onDown, true);
      root.removeEventListener('click', onClick, true);
      fadeWipe(wiping);
    };
  }, [router]);
  // The next screen is there: the colour fades off it.
  useEffect(() => {
    if (wiping.current && wiping.current.to === pathname) fadeWipe(wiping);
  }, [pathname]);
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
      {/* The welcome is a moment of its own: no top row around it (as in today's shell), only the
          TipMe logo (account entry board A7: the header is the logo). */}
      {welcome && (
        <div className="dps-wrap">
          <header className="dps-nav">
            <Link className="dps-logo" href={logo.href} aria-label={logo.label}>
              <Wordmark label={null} />
            </Link>
          </header>
        </div>
      )}
      {!welcome && (
        <div className="dps-wrap">
          <header className="dps-nav">
            <Link className="dps-logo" href={logo.href} aria-label={logo.label}>
              {/* The real logo (as the landing and today's dashboard): the link names it. */}
              <Wordmark label={null} />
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
            {/* "+ Sticker" goes here when the page has stickers (sticker-bomb.tsx), never over the page. */}
            <span className="dps-stkslot" data-sticker-slot="" />
            <SoundToggle />
            {/* Only the remade pages are built for the dark theme so far (themeFor): the button is there only. */}
            {(darkPage || themeFor(pathname, 'dark') === 'dark') && (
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
                {/* Its own box, so a long first name ends in "…" rather than push the row past
                    the page's edge (PR #486 review). */}
                <span className="dps-me-name">
                  {who.name.trim().split(/\s+/)[0]}
                </span>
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
                <span className="dps-me-name">{meLabel}</span>
              </button>
            )}
          </header>
        </div>
      )}
      <div ref={view} className="dps-view">
        {banners}
        {/* The one sticker bomb: stickers on a fixed layer; "+ Sticker" in the top row's slot, or
            here, at the top of the flow, on narrow phones. Up here it only ever scrolls away from
            the phone's fixed tab bar, so it never covers a control (lower down it slid under More). */}
        {stickers && <StickerBomb fromFrame />}
        <PosterOnContext.Provider value={true}>
          {children}
        </PosterOnContext.Provider>
        {/* The poster's own footer line and giant wordmark: the site footer is not shown here. Not
            on the welcome, whose board draws none. */}
        {!welcome && <PosterFooter />}
      </div>
      {/* The dashboard's "Everywhere" hints (owner, 15 Dec 2026): + Sticker, sound, money moments
          and the heart cursor. Not in the admin, and not on the welcome (no top row there). */}
      {pathname.startsWith('/dashboard') && !welcome && (
        <EverywhereHints pathname={pathname} />
      )}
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
    </StickerFrame.Provider>
  );
}
