import { useId, type CSSProperties } from 'react';

export type StickerKind = 'heart' | 'coin' | 'bell';

/**
 * The glossy sticker props (heart, coin, bell). Decorative: aria-hidden, not focusable. A click
 * spins it (the driver adds .spin). The coin shows `symbol` (naira unless told otherwise).
 */
export function Sticker({
  kind,
  symbol = '₦',
  className,
  style,
}: {
  kind: StickerKind;
  symbol?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const cls = ['stk', className].filter(Boolean).join(' ');
  return (
    <span className={cls} style={style} aria-hidden="true">
      {kind === 'heart' && (
        <svg viewBox="0 0 64 60" aria-hidden="true">
          <defs>
            <linearGradient id={`h${id}`} x1="0" y1="0" x2=".6" y2="1">
              <stop offset="0" stopColor="#c9a9ff" />
              <stop offset=".45" stopColor="#7A32F9" />
              <stop offset="1" stopColor="#4a16b5" />
            </linearGradient>
          </defs>
          <path
            transform="translate(2 2) scale(1.875)"
            d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
            fill={`url(#h${id})`}
            stroke="#fff"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <ellipse
            cx="19"
            cy="17"
            rx="7"
            ry="4.5"
            fill="#fff"
            opacity=".55"
            transform="rotate(-28 19 17)"
          />
          <ellipse cx="43" cy="15" rx="3" ry="2" fill="#fff" opacity=".45" />
        </svg>
      )}
      {kind === 'coin' && (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <radialGradient id={`c${id}`} cx=".35" cy=".3" r=".8">
              <stop offset="0" stopColor="#d6c2ff" />
              <stop offset=".5" stopColor="#7A32F9" />
              <stop offset="1" stopColor="#3d1296" />
            </radialGradient>
          </defs>
          <circle
            cx="32"
            cy="32"
            r="29"
            fill={`url(#c${id})`}
            stroke="#fff"
            strokeWidth="3"
          />
          <circle
            cx="32"
            cy="32"
            r="21"
            fill="none"
            stroke="#fff"
            strokeOpacity=".45"
            strokeWidth="2"
          />
          <text
            x="32"
            y="42"
            textAnchor="middle"
            fontFamily="var(--font-manrope-face), sans-serif"
            fontWeight="800"
            fontSize="28"
            fill="#fff"
          >
            {symbol}
          </text>
          <ellipse
            cx="21"
            cy="17"
            rx="7"
            ry="3.5"
            fill="#fff"
            opacity=".5"
            transform="rotate(-30 21 17)"
          />
        </svg>
      )}
      {kind === 'bell' && (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <linearGradient id={`b${id}`} x1="0" y1="0" x2=".5" y2="1">
              <stop offset="0" stopColor="#c9a9ff" />
              <stop offset=".55" stopColor="#7A32F9" />
              <stop offset="1" stopColor="#4a16b5" />
            </linearGradient>
            <linearGradient id={`m${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#9c98a3" />
            </linearGradient>
          </defs>
          <rect
            x="29"
            y="10"
            width="6"
            height="9"
            rx="3"
            fill={`url(#m${id})`}
            stroke="#fff"
            strokeWidth="1.5"
          />
          <circle
            cx="32"
            cy="9"
            r="5"
            fill={`url(#m${id})`}
            stroke="#fff"
            strokeWidth="1.5"
          />
          <path
            d="M9 46a23 23 0 0 1 46 0z"
            fill={`url(#b${id})`}
            stroke="#fff"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect
            x="4"
            y="45"
            width="56"
            height="10"
            rx="5"
            fill="#0b0b0b"
            stroke="#fff"
            strokeWidth="2.5"
          />
          <ellipse
            cx="22"
            cy="30"
            rx="6"
            ry="3"
            fill="#fff"
            opacity=".5"
            transform="rotate(-35 22 30)"
          />
        </svg>
      )}
    </span>
  );
}
