'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  codeUrl,
  drawStaffBadge,
  printedLink,
  SIGN_STYLES,
} from '@/lib/business-sign';
import { downloadCanvas, useWebOrigin } from '@/lib/business/codes-api';

const NIGHT = SIGN_STYLES[0]!;

/** A person's badge at a place: exactly the picture that is saved, opening their tip page there. */
export function StaffBadge({
  path,
  name,
  business,
  label,
  fileName,
  children,
}: {
  /** The code's address, without the site. */
  path: string;
  name: string;
  business: string;
  /** Whose badge it is, for a screen reader. */
  label: string;
  fileName: string;
  /** Between the picture and its button; gets the button's action. */
  children: (download: () => void) => ReactNode;
}) {
  const origin = useWebOrigin();
  const canvas = useRef<HTMLCanvasElement>(null);
  const url = origin
    ? codeUrl(origin, path.includes('?') ? path : `${path}?src=qr`)
    : '';
  useEffect(() => {
    if (url && canvas.current)
      drawStaffBadge(canvas.current, {
        url,
        name,
        business,
        style: NIGHT,
        width: 680,
      });
  }, [url, name, business]);
  const download = () => {
    const big = document.createElement('canvas');
    drawStaffBadge(big, { url, name, business, style: NIGHT, width: 1020 });
    void downloadCanvas(big, fileName);
  };
  return (
    <>
      <canvas
        ref={canvas}
        className="dr-workbadge"
        role="img"
        aria-label={`${label}: QR code for ${printedLink(url)}`}
      />
      {children(download)}
    </>
  );
}
