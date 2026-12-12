'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, type ReactNode } from 'react';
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

export function PosterMore({
  open,
  onClose,
  more,
  needsFix,
  newUpdates,
  who,
  children,
}: {
  open: boolean;
  onClose: () => void;
  more: NavLink[];
  needsFix: ReadonlySet<string>;
  newUpdates: boolean;
  who: PosterWho | null;
  /** The account switcher, or Sign out. */
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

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
    if (dy > SWIPE_CLOSE) onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="dps-sheet"
      aria-labelledby={titleId}
      // Escape (and the browser's own close) end here: keep the state in step.
      onClose={onClose}
      // A click on the backdrop lands on the dialog itself.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
          <h2 id={titleId}>More</h2>
          <button
            type="button"
            className="dps-icon"
            aria-label="Close"
            onClick={onClose}
          >
            <NavIcon name="x" />
          </button>
        </div>
      </div>
      <div className="dps-sb">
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
      </div>
    </dialog>
  );
}
