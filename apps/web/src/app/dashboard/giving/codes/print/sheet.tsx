'use client';
import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  drawLocationSign,
  printedLink,
  type SignLogo,
} from '@/lib/business-sign';
import { givingSignWords, type GivingCode } from '@/lib/giving/codes';
import type { QrStyle } from '@/lib/qr-render';

const WORDS = GIVING_COPY.setup.codes;
export const FORMATS = ['sign', 'tent'] as const;
export type Format = (typeof FORMATS)[number];

/**
 * One printed code: an A5 sign or an A6 table tent, drawn on a canvas, one per printed page. Moved
 * out of print-view.tsx unchanged, so today's page and the poster print the same sheet; the poster
 * only adds its own class and tilt around it (`className`, `style`), on screen.
 */
export function Sheet({
  code,
  organisation,
  format,
  style,
  logo,
  className,
  tilt,
}: {
  code: GivingCode;
  organisation: GivingOrganisationDetail;
  format: Format;
  style: QrStyle;
  logo: SignLogo | null | undefined;
  className?: string;
  tilt?: CSSProperties;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || logo === undefined) return;
    drawLocationSign(canvas.current, {
      ...givingSignWords(code, organisation),
      style,
      // About 200 dpi on A5, more on A6: crisp on paper.
      width: 1240,
      logo,
    });
  }, [code, organisation, style, logo]);
  const caption = `${organisation.name} · ${code.label}`;
  return (
    <figure
      className={`business-print__sheet business-print__sheet--${format}${className ? ` ${className}` : ''}`}
      style={tilt}
    >
      <canvas
        ref={canvas}
        className="business-print__canvas"
        role="img"
        aria-label={WORDS.signLabel(caption, printedLink(code.url))}
      />
      <figcaption className="print-hide">{caption}</figcaption>
    </figure>
  );
}
