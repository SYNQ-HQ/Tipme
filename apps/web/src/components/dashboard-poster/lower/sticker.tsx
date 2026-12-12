'use client';
import { useId, useState, type CSSProperties } from 'react';
import { HEART_PATH } from './icons';

/**
 * The reference's stk() heart and bell, as buttons that spin when pressed (no spin with reduced
 * motion: the CSS drops the animation). Decorative: the name says what pressing does.
 */
export function LowerSticker({
  kind,
  style,
}: {
  kind: 'heart' | 'bell';
  style?: CSSProperties;
}) {
  const id = useId().replace(/:/g, '');
  const [spinning, setSpinning] = useState(false);
  return (
    <button
      type="button"
      className={`dp-stk${spinning ? ' dp-spin' : ''}`}
      aria-label="Spin the sticker"
      style={style}
      onClick={() => setSpinning(true)}
      onAnimationEnd={() => setSpinning(false)}
    >
      {kind === 'heart' ? (
        <svg viewBox="0 0 64 60" aria-hidden="true">
          <defs>
            <linearGradient id={`sh${id}`} x1="0" y1="0" x2=".6" y2="1">
              <stop offset="0" stopColor="#c9a9ff" />
              <stop offset=".45" stopColor="#7A32F9" />
              <stop offset="1" stopColor="#4a16b5" />
            </linearGradient>
          </defs>
          <path
            transform="translate(2 2) scale(1.875)"
            d={HEART_PATH}
            fill={`url(#sh${id})`}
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
        </svg>
      ) : (
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <linearGradient id={`sb${id}`} x1="0" y1="0" x2=".5" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset=".55" stopColor="#d6c2ff" />
              <stop offset="1" stopColor="#9b6bff" />
            </linearGradient>
          </defs>
          <rect
            x="29"
            y="10"
            width="6"
            height="9"
            rx="3"
            fill="#e8e5df"
            stroke="#fff"
            strokeWidth="1.5"
          />
          <circle
            cx="32"
            cy="9"
            r="5"
            fill="#e8e5df"
            stroke="#fff"
            strokeWidth="1.5"
          />
          <path
            d="M9 46a23 23 0 0 1 46 0z"
            fill={`url(#sb${id})`}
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
        </svg>
      )}
    </button>
  );
}
