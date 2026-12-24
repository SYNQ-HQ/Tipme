'use client';
import { useEffect, useRef, useState } from 'react';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { trackOwnPage } from '@/lib/analytics';
import { FULL_SCREEN_HINT } from '@/lib/poster-qr';
import { StickerBomb } from '../sticker-bomb';
import { QrControls } from './qr-controls';
import { QrHead } from './qr-head';
import { QrPrintSheet } from './qr-print-sheet';
import { QrStage } from './qr-stage';
import { QrTape } from './qr-tape';

/**
 * The poster My QR behind the dashboard_poster switch (plan 2026-12-13-dashboard-qr-fidelity): the
 * reference's #/qr on the lilac scene. Presentation only: the code, the styles, the saving, the
 * download, the share and the full screen all come from useQr(), the hook today's page calls too,
 * so the encoded address is the same.
 */
export function PosterQr() {
  const model = useQr({ extras: true });
  const {
    profile,
    link,
    label,
    design,
    art,
    previewing,
    stage,
    style,
    paper,
    paperPicture,
    lettered,
    setSaved,
    fullOpen,
    opener,
    closeFullScreen,
  } = model;
  const closeBtn = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Focus goes to Close when the full screen opens and back to the opener when it ends.
  useEffect(() => {
    if (fullOpen) closeBtn.current?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = fullOpen;
  }, [fullOpen, opener]);
  const [printing, setPrinting] = useState(false);
  const [printSrc, setPrintSrc] = useState<string | null>(null);

  // Print card: a copy of what is on the page now (the paper card, or the API's picture).
  const openPrint = async () => {
    // The card is lettered in the page's font once it has loaded: wait, so the copy is never blank.
    await document.fonts?.ready;
    setPrintSrc(
      design
        ? (art.url ?? null)
        : (await paperPicture(640)).toDataURL('image/png'),
    );
    setPrinting(true);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setSaved('Link copied');
      trackOwnPage('recipient_shared_link', {
        handle: profile.handle,
        surface: 'qr',
      });
    } catch {
      setSaved('We couldn’t copy the link. Please copy it from the page.');
    }
  };

  return (
    <div className="dp dpq">
      <QrHead />
      <QrTape handle={profile.handle} />
      <div className="dp-grid dpq-grid">
        <div className="dp-c7 dp-rs">
          <QrStage
            design={design}
            art={art}
            previewing={previewing}
            label={label}
            style={style}
            paper={paper}
            lettered={lettered}
            handle={profile.handle}
          />
        </div>
        <div className="dp-c5 dp-rr">
          <div className="dpq-card-controls">
            <QrControls
              model={model}
              copyLink={() => void copyLink()}
              onPrint={() => void openPrint()}
            />
          </div>
        </div>
      </div>
      <StickerBomb />
      {/* The full screen (reference .qfull): black, the code large, a tap anywhere closes. The
          browser's real full screen where it has one, else the same view as an overlay on the page.
          Escape closes it; Tab stays on Close, the only control. */}
      <div
        ref={stage}
        className="dpq-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${model.id}-full-title`}
        data-open={fullOpen ? 'true' : undefined}
        hidden={!fullOpen}
        onClick={closeFullScreen}
        onKeyDown={(e) => {
          if (e.key === 'Escape') closeFullScreen();
          else if (e.key === 'Tab') {
            e.preventDefault();
            closeBtn.current?.focus();
          }
        }}
      >
        <h2 id={`${model.id}-full-title`} className="dpq-full-title">
          Scan to tip
        </h2>
        <div className="dpq-full-q">
          {design && !previewing && art.ready ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
            <img src={art.url ?? undefined} alt={`QR code for ${label}`} />
          ) : (
            // The card's own code, large (reference qfull: the code box's drawing, on white).
            <div
              className="dpq-full-svg"
              role="img"
              aria-label={`QR code for ${label}`}
              dangerouslySetInnerHTML={{ __html: paper.svg }}
            />
          )}
        </div>
        <b className="dpq-full-handle">@{profile.handle}</b>
        <small>{FULL_SCREEN_HINT}</small>
        <button
          ref={closeBtn}
          type="button"
          className="dpq-full-close"
          onClick={(e) => {
            e.stopPropagation();
            closeFullScreen();
          }}
        >
          Close
        </button>
      </div>
      <QrPrintSheet
        open={printing}
        onClose={() => setPrinting(false)}
        src={printSrc}
        label={label}
        which={model.target}
        onDownloadSvg={design ? undefined : model.downloadSvg}
      />
    </div>
  );
}
