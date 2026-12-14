'use client';
import Link from 'next/link';
import { PosterSheet } from '../poster-sheet';

/**
 * "Print card" (reference qrprint sheet): the card as it prints, with the dashed line to cut along.
 * The picture is a copy of what is on the page now, so the code is the same. Printing itself is
 * today's print page (formats, the print dialog), reached from the button.
 */
export function QrPrintSheet({
  open,
  onClose,
  src,
  label,
}: {
  open: boolean;
  onClose: () => void;
  src: string | null;
  label: string;
}) {
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Print card"
      className="dpq-sheet"
    >
      <div className="dpq-tent" data-testid="qr-tent">
        {src && (
          // eslint-disable-next-line @next/next/no-img-element -- a copy of the card drawn on the page
          <img src={src} alt={`QR code for ${label}`} />
        )}
      </div>
      <p className="dpq-cut">The dashed line is where to cut.</p>
      <Link
        className="dpq-pill dpq-pill-p dpq-sheet-act"
        href="/dashboard/qr/print"
      >
        Open the print page
      </Link>
    </PosterSheet>
  );
}
