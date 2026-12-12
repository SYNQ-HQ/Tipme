'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { NavIcon } from './nav-icons';

// The poster's sheet (COMPONENTS §15; the reference's moreSheet and withdrawReview), moved out of
// the frame's More sheet so Withdraw's sheets are the same one. A native modal dialog, so focus stays
// in it, Escape closes it and focus goes back to the button that opened it. At ≤700px the frame's
// CSS makes it a bottom sheet with a grab handle; a pull down past SWIPE_CLOSE closes it.

// A pull down past this many pixels closes the phone sheet (COMPONENTS §15).
const SWIPE_CLOSE = 110;

export function PosterSheet({
  open,
  onClose,
  title,
  children,
  className,
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Classes beside `dps-sheet`. */
  className?: string;
  /** The heading's id, when the caller needs to know it; one is made otherwise. */
  labelledBy?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const madeId = useId();
  const titleId = labelledBy ?? madeId;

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
      className={className ? `dps-sheet ${className}` : 'dps-sheet'}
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
          <h2 id={titleId}>{title}</h2>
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
      <div className="dps-sb">{children}</div>
    </dialog>
  );
}
