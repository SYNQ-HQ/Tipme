'use client';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { Wordmark } from '@/components/brand';
import { DASHBOARD_HREF } from '@/lib/landing/member';
import { ThemeToggle } from './theme-toggle';

const LINKS = [
  ['#how', 'How it works'],
  ['#pricing', 'Pricing'],
  ['#faq', 'FAQ'],
  ['#business', 'Business'],
] as const;

const FOCUSABLE = 'a[href], button:not([disabled])';
/** Shown, so focusable: the guest or member twin CSS hides (display: none) is left out. */
const shown = (el: HTMLElement) => el.getClientRects().length > 0;
const noSubscribe = () => () => {};
const isClient = () => true;
const isServer = () => false;

/** Where focus goes when the menu closes: its button, the desktop nav (it grew past phones), or nowhere (leaving the page). */
type Then = 'button' | 'wide' | 'none';

/** Longest transition on the element, in ms (0 with reduced motion's instant states). */
function transitionMs(el: Element) {
  const s = getComputedStyle(el);
  const list = (v: string) => v.split(',').map((x) => parseFloat(x) || 0);
  const d = list(s.transitionDuration);
  const w = list(s.transitionDelay);
  return Math.max(0, ...d.map((x, i) => (x + (w[i] ?? 0)) * 1000));
}

/** Makes everything but `keep` (and its ancestors) inert; returns the undo. */
function inertOutside(keep: Element) {
  const done: Element[] = [];
  for (
    let el: Element | null = keep;
    el && el !== document.body;
    el = el.parentElement
  )
    for (const sib of el.parentElement?.children ?? [])
      if (sib !== el && !sib.hasAttribute('inert')) {
        sib.setAttribute('inert', '');
        done.push(sib);
      }
  return () => done.forEach((el) => el.removeAttribute('inert'));
}

/**
 * The phone nav (CSS shows it where the nav links hide): a menu button and a full-screen dialog
 * that slides in from the right. Without JavaScript the button is a link to the dialog, which
 * shows as the page's target. With it: focus moves in and stays in (the rest of the page is inert),
 * Escape, the close button or the phone's Back close it and hand focus back to the button.
 * html.menu-open locks the page scroll; the nav stays raised (menu-closing) until the slide out
 * ends. A section link closes the menu, then scrolls to its section; a link opened in a new tab
 * leaves the menu as it is. `links` and `claimHref` are for the website's other pages
 * (components/site), whose links lead back to Home's sections; Home passes neither.
 */
export function MobileMenu({
  links = LINKS,
  claimHref = '#claim',
}: {
  links?: readonly (readonly [href: string, label: string])[];
  claimHref?: string;
}) {
  const hydrated = useSyncExternalStore(noSubscribe, isClient, isServer);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  // Opening adds a history entry, so the phone's Back closes the menu instead of leaving the page.
  const pushed = useRef(false);
  const goAfterBack = useRef<string | null>(null);
  const closing = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  // Lifts the rest of the page's inert; close() runs it at once so focus can land back there.
  const uninert = useRef<(() => void) | null>(null);

  const close = useCallback((then: Then = 'button', fromBack = false) => {
    if (!openRef.current) return;
    openRef.current = false;
    const root = document.documentElement;
    root.classList.remove('menu-open');
    root.classList.add('menu-closing');
    window.clearTimeout(closing.current);
    const ms = panel.current ? transitionMs(panel.current) : 0;
    const lower = () => root.classList.remove('menu-closing');
    if (ms > 0) closing.current = window.setTimeout(lower, ms);
    else lower();
    setOpen(false);
    uninert.current?.();
    uninert.current = null;
    if (pushed.current) {
      pushed.current = false;
      if (!fromBack) history.back();
    }
    if (then === 'button') button.current?.focus({ preventScroll: true });
    if (then === 'wide')
      document
        .querySelector<HTMLElement>('.lp .nav .logo')
        ?.focus({ preventScroll: true });
  }, []);

  // `fromTap`: the menu link was tapped before the script arrived, so its #lp-menu entry is
  // already there; it becomes the menu's (and loses the hash) rather than adding a second.
  const show = useCallback((fromTap = false) => {
    openRef.current = true;
    window.clearTimeout(closing.current);
    document.documentElement.classList.remove('menu-closing');
    document.documentElement.classList.add('menu-open');
    if (fromTap)
      // Only our key: the router adds its own and, seeing a new address, follows it.
      history.replaceState(
        { lpMenu: true },
        '',
        location.pathname + location.search,
      );
    else history.pushState({ lpMenu: true }, '');
    pushed.current = true;
    setOpen(true);
  }, []);

  // Open: focus moves in, the rest of the page goes inert, and the keyboard stays inside.
  useEffect(() => {
    if (!open || !panel.current) return;
    const box = panel.current;
    closer.current?.focus();
    const undo = inertOutside(box);
    uninert.current = undo;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        shown,
      );
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      const inside = at instanceof HTMLElement && items.includes(at);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (uninert.current === undo) uninert.current = null;
      undo();
    };
  }, [open, close]);

  useEffect(() => {
    const root = document.documentElement;
    // Growing past the phone layout hides the button, so the menu closes and focus goes to the
    // logo, which shows at every width.
    const wide = window.matchMedia('(min-width: 761px)');
    const onWide = () => {
      if (wide.matches) close('wide');
    };
    // The phone's Back while open: the entry it leaves is the one opening added.
    const onPop = () => {
      if (openRef.current) {
        close('button', true);
        return;
      }
      const href = goAfterBack.current;
      if (href) {
        goAfterBack.current = null;
        router.push(href);
      }
    };
    wide.addEventListener('change', onWide);
    window.addEventListener('popstate', onPop);
    // Tapped before the script arrived: open it now (next frame, once hydrated).
    const tapped =
      location.hash === '#lp-menu'
        ? requestAnimationFrame(() => show(true))
        : 0;
    return () => {
      cancelAnimationFrame(tapped);
      wide.removeEventListener('change', onWide);
      window.removeEventListener('popstate', onPop);
      window.clearTimeout(closing.current);
      root.classList.remove('menu-open', 'menu-closing');
    };
  }, [close, show, router]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as Element).closest('a');
    if (!link || !openRef.current) return;
    // A new tab or window: this page and its menu stay as they are.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return;
    const href = link.getAttribute('href') ?? '';
    e.preventDefault();
    if (!href.startsWith('#')) {
      // Leaving the page: take the menu's history entry back first, then go.
      if (pushed.current) goAfterBack.current = href;
      const wasPushed = pushed.current;
      close('none');
      if (!wasPushed) router.push(href);
      return;
    }
    // A section: the menu's history entry becomes the section's, as a plain link would add.
    pushed.current = false;
    close('none');
    const state = { ...(history.state as Record<string, unknown> | null) };
    delete state.lpMenu;
    history.replaceState(state, '', href);
    const target = document.getElementById(href.slice(1));
    if (!target) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: still ? 'auto' : 'smooth',
      block: 'start',
    });
    button.current?.focus({ preventScroll: true });
  };

  const menuIcon = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 8h16M4 16h16" />
    </svg>
  );
  const closeIcon = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );

  return (
    <>
      {hydrated ? (
        <button
          ref={button}
          type="button"
          className="menub"
          aria-expanded={open}
          aria-controls="lp-menu"
          aria-label="Menu"
          onClick={() => show()}
        >
          {menuIcon}
        </button>
      ) : (
        <a className="menub" href="#lp-menu" aria-label="Menu">
          {menuIcon}
        </a>
      )}
      <div
        ref={panel}
        id="lp-menu"
        className={open ? 'menu open' : 'menu'}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        inert={hydrated && !open}
        onClick={onClick}
      >
        <div className="menuh">
          <Wordmark label={null} />
          {hydrated ? (
            <button
              ref={closer}
              type="button"
              className="menub menux"
              aria-label="Close menu"
              onClick={() => close()}
            >
              {closeIcon}
            </button>
          ) : (
            <a className="menub menux" href="#top" aria-label="Close menu">
              {closeIcon}
            </a>
          )}
        </div>
        <ul className="menul">
          {links.map(([href, label], i) => (
            <li key={href} style={{ '--i': i } as CSSProperties}>
              <a href={href}>{label}</a>
            </li>
          ))}
          <li
            className="for-guest"
            style={{ '--i': links.length } as CSSProperties}
          >
            {/* A plain link: the menu takes its history entry back first, then navigates. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/sign-in">Sign in</a>
          </li>
        </ul>
        <div className="menuf">
          <div className="menut">
            <span>Theme</span>
            <ThemeToggle id="themeBtnMenu" />
          </div>
          <a className="pill pill-purple for-guest" href={claimHref}>
            Claim your handle →
          </a>
          {/* Signed in (owner, 15 Dec 2026): the dashboard instead of Sign in and Claim. A plain
              link, as Sign in above: the menu takes its history entry back first, then goes. */}
          <a className="pill pill-purple for-member" href={DASHBOARD_HREF}>
            Open dashboard →
          </a>
        </div>
      </div>
    </>
  );
}
