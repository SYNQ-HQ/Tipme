'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { Wordmark } from '@/components/brand';
import { ThemeToggle } from './theme-toggle';

const LINKS = [
  ['#how', 'How it works'],
  ['#pricing', 'Pricing'],
  ['#faq', 'FAQ'],
  ['#business', 'Business'],
] as const;

const FOCUSABLE = 'a[href], button:not([disabled])';

/**
 * The phone nav (CSS shows it where the nav links hide): a menu button and a full-screen dialog
 * that slides in from the right. Focus moves in and stays in; Escape or the close button shut it
 * and hand focus back to the button. html.menu-open locks the page scroll and lifts the nav over
 * the sections. A section link closes the menu first, then scrolls to its section.
 */
export function MobileMenu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    document.documentElement.classList.remove('menu-open');
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);

  const show = () => {
    document.documentElement.classList.add('menu-open');
    setOpen(true);
  };

  useEffect(() => {
    if (open) closer.current?.focus();
  }, [open]);

  useEffect(() => {
    // Growing past the phone layout hides the button, so the menu closes with it.
    const wide = window.matchMedia('(min-width: 761px)');
    const onChange = () => {
      if (
        wide.matches &&
        document.documentElement.classList.contains('menu-open')
      )
        close();
    };
    wide.addEventListener('change', onChange);
    return () => {
      wide.removeEventListener('change', onChange);
      document.documentElement.classList.remove('menu-open');
    };
  }, [close]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as Element).closest('a');
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    if (!href.startsWith('#')) {
      document.documentElement.classList.remove('menu-open');
      return;
    }
    e.preventDefault();
    close();
    const target = document.getElementById(href.slice(1));
    if (!target) return;
    history.pushState(null, '', href);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: still ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="menub"
        aria-expanded={open}
        aria-controls="lp-menu"
        aria-label="Menu"
        onClick={show}
      >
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
      </button>
      <div
        ref={panel}
        id="lp-menu"
        className={open ? 'menu open' : 'menu'}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        inert={!open}
        onKeyDown={onKeyDown}
        onClick={onClick}
      >
        <div className="menuh">
          <Wordmark label={null} />
          <button
            ref={closer}
            type="button"
            className="menub menux"
            aria-label="Close menu"
            onClick={close}
          >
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
          </button>
        </div>
        <ul className="menul">
          {LINKS.map(([href, label], i) => (
            <li key={href} style={{ '--i': i } as React.CSSProperties}>
              <a href={href}>{label}</a>
            </li>
          ))}
          <li style={{ '--i': LINKS.length } as React.CSSProperties}>
            <Link href="/sign-in">Sign in</Link>
          </li>
        </ul>
        <div className="menuf">
          <div className="menut">
            <span>Theme</span>
            <ThemeToggle id="themeBtnMenu" />
          </div>
          <a className="pill pill-purple" href="#claim">
            Claim your handle →
          </a>
        </div>
      </div>
    </>
  );
}
