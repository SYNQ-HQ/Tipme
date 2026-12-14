'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { AvatarImage } from '@/components/avatar';
import { iconFor, NavIcon } from '@/components/dashboard-poster/nav-icons';
import { hasAvatar } from '@/lib/avatar-source';
import { WHATS_NEW, type NavLink } from '@/lib/dashboard-nav';

// The poster frame's More sheet (plan 2026-12-12-dashboard-home-fidelity, Task 2): the reference's
// moreSheet (every-screen.html; COMPONENTS §15 sheet). A native modal dialog, so focus stays in it,
// Escape closes it and focus goes back to the button that opened it.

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

// A pull down past this many pixels closes the phone sheet (COMPONENTS §15).
const SWIPE_CLOSE = 110;

/**
 * The reference's sheet (COMPONENTS §15): from the right on a desktop, from the foot on a phone,
 * with the handle, a title and a close button. A native modal dialog. The More sheet, and the
 * admin's confirm sheet, are this.
 *
 * `busy` (a send in flight) keeps it open: Escape, the backdrop, the close button and the swipe do
 * nothing until the answer is back. A key still held from before it opened (the Enter that opened
 * it) presses nothing inside it: its repeats are dropped until a key is let go.
 */
export function PosterSheet({
  open,
  onClose,
  title,
  testId,
  busy = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  testId?: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const heldFromBefore = useRef(false);
  const close = () => {
    if (!busy) onClose();
  };

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      heldFromBefore.current = true;
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Hidden or gone with its page (a link inside it followed; Next keeps the old page mounted,
  // hidden), an open modal would leave the next page taking no clicks: close it. Its close event
  // then ends in onClose. A dialog open again by then (React's dev double run) keeps its state.
  // Mid-send too, on purpose: `busy` holds the sheet against Escape, the backdrop and Close, not
  // against leaving the page; a refusal that lands after the page is gone is not said.
  useLayoutEffect(() => {
    const el = dialog.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  // Swipe down on the handle or title to close (phones).
  const drag = useRef<{ y: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    drag.current = { y: e.clientY, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const el = dialog.current;
    if (!drag.current || !el || e.pointerId !== drag.current.id) return;
    const dy = Math.max(0, e.clientY - drag.current.y);
    el.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const el = dialog.current;
    if (!drag.current || !el) return;
    const dy = e.clientY - drag.current.y;
    drag.current = null;
    el.style.transform = '';
    if (dy > SWIPE_CLOSE) close();
  };

  return (
    <dialog
      ref={dialog}
      className="dps-sheet"
      aria-labelledby={titleId}
      data-testid={testId}
      // Escape (and the browser's own close) end here: keep the state in step.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      // Escape while a send is in flight: stay open.
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      // A click on the backdrop lands on the dialog itself.
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDownCapture={(e) => {
        if (heldFromBefore.current && e.repeat) e.preventDefault();
      }}
      onKeyUpCapture={() => {
        heldFromBefore.current = false;
      }}
    >
      <div
        className="dps-sheet__top"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="dps-grab" aria-hidden="true" />
        <div className="dps-sh">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="dps-icon"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <NavIcon name="x" />
          </button>
        </div>
      </div>
      <div className="dps-sb">{children}</div>
    </dialog>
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
