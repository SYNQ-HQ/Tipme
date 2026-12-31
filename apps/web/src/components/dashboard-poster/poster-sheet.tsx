'use client';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { NavIcon } from './nav-icons';

// The poster's sheet (COMPONENTS §15; the reference's moreSheet and withdrawReview), moved out of
// the frame's More sheet so Withdraw's sheets are the same one. A native modal dialog, so focus stays
// in it, Escape closes it and focus goes back to the button that opened it. At ≤700px the frame's
// CSS makes it a bottom sheet with a grab handle; a pull down past SWIPE_CLOSE closes it.

// A pull down past this many pixels closes the phone sheet (COMPONENTS §15).
const SWIPE_CLOSE = 110;

/**
 * The admin's confirm sheets (plan 2026-12-14-ops-poster-shell) are this sheet too. `busy` (a send
 * in flight) keeps it open: Escape, the backdrop, the close button and the swipe do nothing until
 * the answer is back. A key still held from before it opened (the Enter that opened it) presses
 * nothing inside it: its repeats are dropped until a key is let go.
 */
export function PosterSheet({
  open,
  onClose,
  title,
  children,
  className,
  labelledBy,
  testId,
  busy = false,
  held = false,
  onHeldDismiss,
  onBack,
  backTo,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Classes beside `dps-sheet`. */
  className?: string;
  /** The heading's id, when the caller needs to know it; one is made otherwise. */
  labelledBy?: string;
  testId?: string;
  /** A send in flight: the sheet stays open until it is back. */
  busy?: boolean;
  /**
   * Its own button is the only way out (a secret shown once: owner, M6): Escape, the backdrop and
   * the swipe do nothing, and there is no close button.
   */
  held?: boolean;
  /**
   * Escape, the backdrop or the swipe on a held sheet: the caller asks in the sheet instead
   * (a secret not yet copied: owner, 19 Dec 2026). The sheet stays open either way.
   */
  onHeldDismiss?: () => void;
  /** One step in: a button before the title goes back to what was here before. */
  onBack?: () => void;
  /** What it goes back to, in words: "your links". */
  backTo?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const madeId = useId();
  const titleId = labelledBy ?? madeId;
  const heldFromBefore = useRef(false);
  const close = () => {
    if (busy) return;
    if (held) onHeldDismiss?.();
    else onClose();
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
  // `leaving` marks that close as the page's, so a held sheet doesn't open itself again behind
  // the next page (or throw, detached).
  const leaving = useRef(false);
  useLayoutEffect(() => {
    const el = dialog.current;
    leaving.current = false;
    return () => {
      leaving.current = true;
      if (el?.open) el.close();
    };
  }, []);

  // Chrome closes a dialog on a later Escape even when its cancel is prevented, so mid-send the key
  // itself is stopped. On the document: the pressed button is disabled, so focus may have left it.
  useEffect(() => {
    if (!open || !busy) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault();
    };
    document.addEventListener('keydown', stop, true);
    return () => document.removeEventListener('keydown', stop, true);
  }, [open, busy]);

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
      className={className ? `dps-sheet ${className}` : 'dps-sheet'}
      aria-labelledby={titleId}
      data-testid={testId}
      // Escape (and the browser's own close) end here: keep the state in step.
      onClose={() => {
        const el = dialog.current;
        if (!el || el.open) return;
        // Held or mid-send, and closed by the browser anyway (a second Escape or Android's Back can
        // skip cancel): open it again, as it was.
        if (
          (held || busy) &&
          open &&
          !leaving.current &&
          el.isConnected &&
          // Never out of sight, where it would still hold the page and take no tap.
          !el.closest('[hidden]')
        )
          el.showModal();
        else onClose();
      }}
      // Escape while a send is in flight, or on a held sheet: stay open.
      onCancel={(e) => {
        if (busy || held) e.preventDefault();
        if (!busy && held) onHeldDismiss?.();
      }}
      // A click on the backdrop lands on the dialog itself.
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDownCapture={(e) => {
        if (heldFromBefore.current && e.repeat) e.preventDefault();
        if (held && e.key === 'Escape') {
          e.preventDefault();
          if (!busy && !e.repeat) onHeldDismiss?.();
        }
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
          {onBack && (
            <button
              type="button"
              className="dps-icon dps-back"
              aria-label={`Back to ${backTo ?? 'the list'}`}
              disabled={busy}
              onClick={onBack}
            >
              <NavIcon name="chev" />
            </button>
          )}
          <h2 id={titleId}>{title}</h2>
          {!held && (
            <button
              type="button"
              className="dps-icon"
              aria-label="Close"
              disabled={busy}
              onClick={close}
            >
              <NavIcon name="x" />
            </button>
          )}
        </div>
      </div>
      <div className="dps-sb">{children}</div>
    </dialog>
  );
}
