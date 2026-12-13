'use client';
import { useMemo } from 'react';
import { roundedQr, sampleQr } from '@/lib/poster-business-qr';

const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';

/**
 * A QR code as the reference draws a place's code (qrSvg, "Rounded", colours "k"): white square,
 * black rounded modules, purple finders and the heart in the middle. Decorative: the card around
 * it names the address in words. With `sample`, a fixed drawing that decodes to nothing (the
 * Create card: owner, 13 Dec 2026), never what was typed.
 */
export function QrCode(props: { text: string } | { sample: true }) {
  const text = 'text' in props ? props.text : null;
  const { n, d, eyes, logo } = useMemo(
    () => (text === null ? sampleQr() : roundedQr(text)),
    [text],
  );
  const cx = n / 2;
  return (
    <svg
      viewBox={`-1 -1 ${n + 2} ${n + 2}`}
      aria-hidden="true"
      focusable="false"
      data-sample={text === null ? 'true' : undefined}
    >
      <rect x={-1} y={-1} width={n + 2} height={n + 2} fill="#fff" />
      {eyes.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect
            x={x + 0.5}
            y={y + 0.5}
            width={6}
            height={6}
            rx={2}
            fill="none"
            stroke="#7a32f9"
            strokeWidth={1}
          />
          <rect
            x={x + 2}
            y={y + 2}
            width={3}
            height={3}
            rx={1}
            fill="#7a32f9"
          />
        </g>
      ))}
      <path d={d} fill="#0b0b0b" />
      <rect
        x={cx - logo / 2}
        y={cx - logo / 2}
        width={logo}
        height={logo}
        rx={1.8}
        fill="#7a32f9"
      />
      <path
        transform={`translate(${cx - 2.1} ${cx - 2}) scale(.135)`}
        d={HEART}
        fill="#fff"
      />
    </svg>
  );
}
