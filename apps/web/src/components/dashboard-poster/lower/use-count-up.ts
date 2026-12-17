'use client';
import { useEffect, useState } from 'react';

/**
 * The reference's countUp(): from 0 to `to` over 900 ms, easing out; the final number at once with
 * reduced motion, or when `to` is null (nothing to count).
 */
export function useCountUp(to: number | null): number | null {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (to === null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the final number, no motion
      setShown(to);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 900);
      setShown(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return to === null ? null : shown;
}
