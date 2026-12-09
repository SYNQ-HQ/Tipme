'use client';
import { useLayoutEffect, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import './cover-change.css';

/** The input's accessible name (global copy: "Preview cover accessible name"). */
export const COVER_CHANGE_NAME = 'Change cover photo';
const ACCEPT = 'image/jpeg,image/png,image/webp';

/** The cover box, in the page's own coordinates (CSS px of the preview document). */
export interface CoverBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * A real file input laid over the preview's cover box (spec 2026-12-07-studio-cover-upload §4.4,
 * controller ruling R-A): a tap or a press of Enter or Space on it opens the device's own chooser
 * inside that same gesture, which iPhone Safari requires (a message to the editor can't open one).
 * The input is see-through, not hidden: it keeps the focus ring, drawn at the same size on screen
 * at any preview scale (`k`, 1 ÷ the frame's scale). The words under it are a picture of its name
 * for sighted people, shown on hover and focus.
 */
export function CoverChangeInput({
  box,
  k,
  onFile,
}: {
  box: CoverBox;
  k: number;
  onFile(file: File): void;
}) {
  const changed = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Cleared, so choosing the same photo again still counts as a change.
    event.currentTarget.value = '';
    if (file) onFile(file);
  };
  return (
    <div
      className="cover-change"
      style={{
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
        ['--cover-k' as string]: String(k),
      }}
    >
      <input
        type="file"
        accept={ACCEPT}
        aria-label={COVER_CHANGE_NAME}
        className="cover-change__input"
        onChange={changed}
      />
      <span className="cover-change__words" aria-hidden="true">
        {COVER_CHANGE_NAME}
      </span>
    </div>
  );
}

/** The cover box the page draws: a style's cover slot, or Classic's cover. */
function coverBox(): CoverBox | null {
  for (const el of document.querySelectorAll('.studio-cover, .profile-cover')) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    return {
      top: r.top + window.scrollY,
      left: r.left + window.scrollX,
      width: r.width,
      height: r.height,
    };
  }
  return null;
}

/**
 * The input, placed over the cover box and following it as the page changes (a new draft, a
 * style's layout, late photos and fonts), in a layer outside the inert page.
 */
export function CoverChange({
  version,
  k,
  onFile,
}: {
  /** Changes with every draft drawn, so the box is measured again. */
  version: unknown;
  k: number;
  onFile(file: File): void;
}) {
  const [box, setBox] = useState<CoverBox | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const next = coverBox();
      setBox((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next,
      );
    };
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(place);
    observer.observe(document.body);
    window.addEventListener('resize', place);
    document.addEventListener('load', place, true);
    document.fonts.addEventListener('loadingdone', place);
    // A backstop, as the check's marks have: a move the observer doesn't see.
    const backstop = window.setInterval(place, 1000);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('load', place, true);
      document.fonts.removeEventListener('loadingdone', place);
      window.clearInterval(backstop);
    };
  }, [version]);
  if (!box) return null;
  return createPortal(
    <CoverChangeInput box={box} k={k} onFile={onFile} />,
    document.body,
  );
}
