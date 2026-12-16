'use client';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Sticker, type StickerKind } from '@/components/landing/sticker';

// The public posters' shared pieces (the public pages board's chip, headline, pills, sticker and
// the 404/error head, pb1.js lost()). Presentation only; every rule is in public-poster.css.

const SPIN_MS = 700;

/**
 * A glossy sticker (board .stk): a press spins it, never under reduced motion. Decorative: hidden
 * from screen readers and never focusable.
 */
export function PosterSticker({
  kind,
  tilt,
  coin = false,
}: {
  kind: StickerKind;
  /** Its lean (board --sr). */
  tilt: string;
  /** The coin's place, low on the right (board .stk.c2). */
  coin?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const spin = () => {
    const el = box.current?.firstElementChild;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('pbx-spin');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('pbx-spin');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => el.classList.remove('pbx-spin'),
      SPIN_MS,
    );
  };
  return (
    <span ref={box} className="pbx-stkbox" onPointerDown={spin}>
      <Sticker
        kind={kind}
        className={coin ? 'pbx-stk pbx-stk--coin' : 'pbx-stk'}
        style={{ '--sr': tilt } as CSSProperties}
      />
    </span>
  );
}

/** The warning triangle (board ic('warn')). Decoration. */
export function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The tick (board tick()). Decoration. */
export function TickIcon({ weight = 2.6 }: { weight?: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The busy dots inside a pressed pill (board .acdots). Decoration: the pill says aria-busy. */
export function BusyDots() {
  return (
    <span className="pbx-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * A 404 or error head (board lost()): the heart, the chip, the headline, the giant word (404s
 * only), one sentence with its highlight, the one way on, and the quiet line under it.
 */
export function QuietHead({
  chip,
  title,
  word,
  say,
  action,
  foot,
  sticker = true,
}: {
  chip: ReactNode;
  title: string;
  word?: string;
  say: ReactNode;
  action: ReactNode;
  foot?: ReactNode;
  sticker?: boolean;
}) {
  return (
    <section className="pbx-hd" aria-labelledby="pbx-title">
      {sticker && <PosterSticker kind="heart" tilt="-16deg" />}
      <span className="pbx-chip">{chip}</span>
      <h1 id="pbx-title" className="pbx-h1" tabIndex={-1}>
        {title}
      </h1>
      {word && (
        <div
          className="pbx-word"
          style={{ '--n': word.length } as CSSProperties}
          aria-hidden="true"
        >
          {word}
        </div>
      )}
      <p className="pbx-say">{say}</p>
      <div className="pbx-acts">{action}</div>
      {foot && <div className="pbx-quiet">{foot}</div>}
    </section>
  );
}
