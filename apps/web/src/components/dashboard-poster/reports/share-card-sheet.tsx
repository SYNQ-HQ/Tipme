'use client';
import { useId, type RefObject } from 'react';
import { maskAmounts, useAmountsHidden } from '../hidden-amount';
import { NavIcon } from '../nav-icons';
import { PosterSheet } from '../poster-sheet';

/**
 * "Your card" (reference shareCardSheet): the card on clipped paper, the "Show my total on the card"
 * switch, then Share and Download image. The card is the poster's drawn 4:5 image
 * (poster-share-card.ts, heart sticker included) on `canvas`, so what is shown is exactly what is
 * shared; `label` says what is on it. The month's card is black, the week's purple. With Hide
 * balance on, the label's amounts are said as hidden (G2 round 2, re-review I-B).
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
  const hidden = useAmountsHidden();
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
        <canvas
          ref={canvas}
          role="img"
          aria-label={hidden ? maskAmounts(label) : label}
        />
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
