import { styledQr, type QrStyle } from '@/lib/landing/qr';

/**
 * A placeholder QR drawing (never a scannable code), labelled for screen readers. The same style
 * and seed always draw the same picture.
 */
export function StyledQr({
  style,
  seed,
  label,
}: {
  style: QrStyle;
  seed: number;
  label: string;
}) {
  const q = styledQr(style, seed);
  return (
    <svg className="mockqr" viewBox={q.viewBox} role="img" aria-label={label}>
      {q.paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          className={p.cls}
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={p.stroke ? 1 : undefined}
          fillRule={p.evenodd ? 'evenodd' : undefined}
        />
      ))}
      {q.logo && (
        <>
          <rect
            x="8.2"
            y="8.2"
            width="4.6"
            height="4.6"
            rx="1.3"
            fill="#7A32F9"
          />
          {q.logo === 'h' ? (
            <path
              transform="translate(10.5 10.6) scale(.72) translate(-10.5 -10.45)"
              d="M10.5 12.3c-1.6-1-2.2-1.8-2.2-2.6 0-.7.5-1.1 1.1-1.1.5 0 .9.3 1.1.7.2-.4.6-.7 1.1-.7.6 0 1.1.4 1.1 1.1 0 .8-.6 1.6-2.2 2.6z"
              fill="#fff"
            />
          ) : (
            <text
              x="10.5"
              y="11.75"
              textAnchor="middle"
              fontFamily="var(--font-manrope-face), sans-serif"
              fontWeight="800"
              fontSize="3.6"
              fill="#fff"
            >
              t
            </text>
          )}
        </>
      )}
    </svg>
  );
}
