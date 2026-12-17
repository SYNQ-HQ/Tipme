'use client';
import { useEffect, useRef } from 'react';
import { Sticker } from '@/components/landing/sticker';

const SPIN_MS = 700;

/**
 * The poster's heart sticker (board .stk): a press spins it (board effect 1 of 3), never under
 * reduced motion. Decorative: hidden from screen readers and never focusable.
 */
export function HeartSticker() {
  const box = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const spin = () => {
    const el = box.current?.firstElementChild;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('acx-spin');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('acx-spin');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => el.classList.remove('acx-spin'),
      SPIN_MS,
    );
  };
  return (
    <span ref={box} className="acx-stkbox" onPointerDown={spin}>
      <Sticker kind="heart" className="acx-stk" />
    </span>
  );
}
