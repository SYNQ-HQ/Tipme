'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PRINT_SIZES, printHref, type PrintSize } from '@/lib/poster-qr';
import { PosterSheet } from '../poster-sheet';

/**
 * "Print card" (reference qrprint sheet): the card as it prints, with the dashed line to cut along,
 * and the size to print it at (reference seg: Table tent, Sticker, A6; A6, today's, is the default).
 * The picture is a copy of what is on the page now, so the code is the same. Printing itself is
 * today's print page (formats, the print dialog), reached from the button with the size and the
 * link picked here. "Download for print" is the vector file, where the style has one.
 */
export function QrPrintSheet({
  open,
  onClose,
  src,
  label,
  which,
  onDownloadSvg,
}: {
  open: boolean;
  onClose: () => void;
  src: string | null;
  label: string;
  /** The "Which link?" pick, carried to the print page. */
  which: string;
  /** Absent for a Pro design: the server draws those as pictures, so there is no vector. */
  onDownloadSvg?: () => void;
}) {
  const [size, setSize] = useState<PrintSize>('a6');
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Print card"
      className="dpq-sheet"
    >
      <div className="dpq-seg" role="group" aria-label="Size">
        {PRINT_SIZES.map((option) => (
          <button
            key={option.id}
            type="button"
            className="dpq-segbtn"
            aria-pressed={size === option.id}
            onClick={() => setSize(option.id)}
          >
            {option.name}
          </button>
        ))}
      </div>
      <div className={`dpq-tent dpq-tent-${size}`} data-testid="qr-tent">
        {src && (
          // eslint-disable-next-line @next/next/no-img-element -- a copy of the card drawn on the page
          <img src={src} alt={`QR code for ${label}`} />
        )}
      </div>
      <p className="dpq-cut">The dashed line is where to cut.</p>
      <Link
        className="dpq-pill dpq-pill-p dpq-sheet-act"
        href={printHref(size, which)}
      >
        Open the print page
      </Link>
      {onDownloadSvg && (
        <button
          type="button"
          className="dpq-pill dpq-pill-plain dpq-sheet-act"
          onClick={onDownloadSvg}
        >
          Download for print
        </button>
      )}
    </PosterSheet>
  );
}
