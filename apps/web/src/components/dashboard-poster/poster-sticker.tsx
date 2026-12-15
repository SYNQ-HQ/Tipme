'use client';
import { useEffect, useRef, type CSSProperties } from 'react';
import { Sticker, type StickerKind } from '@/components/landing/sticker';

const SPIN_MS = 700;

/**
 * A sticker on the poster (COMPONENTS §8): the landing's glossy heart, coin or bell. A press spins
 * it (not under reduced motion). Decorative: hidden from screen readers, never focusable.
 */
export function PosterSticker({
  kind,
  symbol,
  style,
}: {
  kind: StickerKind;
  symbol?: string;
  style: CSSProperties;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const spin = () => {
    const el = box.current?.firstElementChild;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('dp-spin');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('dp-spin');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => el.classList.remove('dp-spin'),
      SPIN_MS,
    );
  };
  return (
    <span ref={box} className="dp-stk-box" onPointerDown={spin}>
      <Sticker kind={kind} symbol={symbol} className="dp-stk" style={style} />
    </span>
  );
}
