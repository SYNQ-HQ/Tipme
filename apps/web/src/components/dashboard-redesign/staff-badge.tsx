'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { codeUrl, printedLink } from '@/lib/business-sign';
import { downloadCanvas, useWebOrigin } from '@/lib/business/codes-api';
import { posterCardFont } from '@/lib/poster-share-card';
import { drawBadge, SIGN_INKS } from '@/lib/redesign-sign';

/** Sharp at 85 mm wide on paper. */
const draw = (
  canvas: HTMLCanvasElement,
  input: { url: string; name: string; business: string; font: string },
) =>
  drawBadge(canvas, {
    ...input,
    host: location.host,
    ink: SIGN_INKS[0],
    width: 1020,
  });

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
    if (!url) return;
    let live = true;
    void posterCardFont().then((font) => {
      if (live && canvas.current)
        draw(canvas.current, { url, name, business, font });
    });
    return () => {
      live = false;
    };
  }, [url, name, business]);
  const download = async () => {
    const saved = document.createElement('canvas');
    draw(saved, { url, name, business, font: await posterCardFont() });
    await downloadCanvas(saved, fileName);
  };
  return (
    <>
      <canvas
        ref={canvas}
        className="dr-workbadge"
        role="img"
        aria-label={`${label}: QR code for ${printedLink(url)}`}
      />
      {children(() => void download())}
    </>
  );
}
