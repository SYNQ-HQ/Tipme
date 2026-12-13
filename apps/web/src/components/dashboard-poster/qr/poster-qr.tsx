'use client';
import { useState } from 'react';
import { useQr } from '@/app/dashboard/qr/use-qr';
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
  const model = useQr();
  const {
    profile,
    link,
    label,
    design,
    art,
    previewing,
    preview,
    big,
    stage,
    style,
    setSaved,
  } = model;
  const [printing, setPrinting] = useState(false);
  const [printSrc, setPrintSrc] = useState<string | null>(null);

  // Print card: a copy of what is on the page now (the canvas card, or the API's picture).
  const openPrint = () => {
    setPrintSrc(
      design
        ? (art.url ?? null)
        : (preview.current?.toDataURL('image/png') ?? null),
    );
    setPrinting(true);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setSaved('Link copied');
    } catch {
      setSaved('We couldn’t copy the link. Please copy it from the page.');
    }
  };
  const exit = () => void document.exitFullscreen().catch(() => undefined);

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
            preview={preview}
          />
        </div>
        <div className="dp-c5 dp-rr">
          <div className="dpq-card-controls">
            <QrControls
              model={model}
              copyLink={() => void copyLink()}
              onPrint={openPrint}
            />
          </div>
        </div>
      </div>
      <StickerBomb />
      {/* The full screen (reference .qfull): black, the code large, a tap anywhere closes. Shown
          only while the browser has it full screen; Escape closes it too. */}
      <div ref={stage} className="dpq-full" onClick={exit}>
        <div className="dpq-full-q">
          {design && !previewing && art.ready ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private image from the API
            <img src={art.url ?? undefined} alt={`QR code for ${label}`} />
          ) : (
            <canvas ref={big} role="img" aria-label={`QR code for ${label}`} />
          )}
        </div>
        <b className="dpq-full-handle">@{profile.handle}</b>
        <small>{FULL_SCREEN_HINT}</small>
        <button type="button" className="dpq-full-close" onClick={exit}>
          Close
        </button>
      </div>
      <QrPrintSheet
        open={printing}
        onClose={() => setPrinting(false)}
        src={printSrc}
        label={label}
      />
    </div>
  );
}
