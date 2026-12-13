'use client';
import { useId, type CSSProperties, type RefObject } from 'react';
import { NavIcon } from '../nav-icons';
import { PosterSheet } from '../poster-sheet';
import { PosterSticker } from '../poster-sticker';

/**
 * "Your card" (reference shareCardSheet): the card on clipped paper with a heart sticker, the "Show
 * my total on the card" switch, then Share and Download image. The card is today's drawn image
 * (week-card.ts / month-card.ts) on `canvas`, so what is shown is exactly what is shared; `label`
 * says what is on it. The month's card is black, the week's purple.
 */
export function ShareCardSheet({
  open,
  onClose,
  kind,
  canvas,
  label,
  showTotal,
  onShowTotal,
  onShare,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  kind: 'week' | 'month';
  canvas: RefObject<HTMLCanvasElement | null>;
  label: string;
  showTotal: boolean;
  onShowTotal: (on: boolean) => void;
  onShare: () => void;
  onDownload: () => void;
}) {
  const id = useId();
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Your card"
      className="dpr-sheet"
    >
      <div
        className={`dp-paper dpr-card${kind === 'month' ? ' dpr-k' : ''}`}
        data-testid="share-card"
      >
        <PosterSticker
          kind="heart"
          style={{ '--sr': '12deg' } as CSSProperties}
        />
        <canvas ref={canvas} role="img" aria-label={label} />
      </div>
      <div className="dpr-row">
        <div className="dpr-txt">
          <b id={`${id}-l`}>Show my total on the card</b>
          <small id={`${id}-d`}>
            Turn it off to share the moment, not the money.
          </small>
        </div>
        <button
          type="button"
          className="dp-sw"
          role="switch"
          aria-checked={showTotal}
          aria-labelledby={`${id}-l`}
          aria-describedby={`${id}-d`}
          onClick={() => onShowTotal(!showTotal)}
        />
      </div>
      <div className="dpr-btns">
        <button type="button" className="dpr-btn dpr-btn-p" onClick={onShare}>
          <NavIcon name="share" />
          Share
        </button>
        <button type="button" className="dpr-btn" onClick={onDownload}>
          <svg
            className="dps-i"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
          </svg>
          Download image
        </button>
      </div>
    </PosterSheet>
  );
}
