'use client';
import { useEffect, useRef, useState } from 'react';
import { coinCount, stillPile } from '@/lib/coin-pit';
import { drawCoins, fitCanvas } from './coin-pit-draw';

/**
 * Lite, as the reference decides it (MOTION §9): Data Saver, 2G or 3G, 2 GB of memory or less, a
 * touch screen with 4 cores or fewer, or a test browser; `?lite=1` forces it on and `?lite=0` off.
 * The shared dashboardLite() of plan Task 7 replaces this once both halves of Home meet.
 */
function pitLite(): boolean {
  const query = new URLSearchParams(location.search).get('lite');
  if (query === '1') return true;
  if (query === '0') return false;
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    deviceMemory?: number;
  };
  if (nav.webdriver) return true;
  if (nav.connection?.saveData) return true;
  if (/2g|3g/.test(nav.connection?.effectiveType ?? '')) return true;
  if ((nav.deviceMemory ?? 8) <= 2) return true;
  return (
    (nav.hardwareConcurrency || 8) <= 4 &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/** Still: lite, or motion reduced. Then the pile is drawn once and nothing moves. */
const stillWanted = () =>
  typeof window !== 'undefined' &&
  (pitLite() || window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** A seeded random, so the still pile is the same on every draw. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * "Your balance, in coins." (reference `.pit`): one coin per ₦5,000 of the balance shown. The live
 * physics loads only when it can run (not lite, motion not reduced) and only once the pit is in
 * view; otherwise the pile is drawn once, still. ₦0 leaves the pit empty.
 */
export function CoinPit({
  shownMinor,
  onHit,
}: {
  shownMinor: string;
  /** The coin sound, when the poster's sound is on (plan Task 3). */
  onHit?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [still] = useState(stillWanted);
  const count = coinCount(shownMinor);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    if (still) {
      const draw = () => {
        const fit = fitCanvas(cv);
        if (fit)
          drawCoins(
            fit.ctx,
            stillPile(count, fit.w, fit.h, seeded(7)),
            fit.w,
            fit.h,
          );
      };
      draw();
      window.addEventListener('resize', draw);
      return () => window.removeEventListener('resize', draw);
    }
    let stop: (() => void) | null = null;
    let gone = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void import('./coin-pit-run').then(({ startPit }) => {
        if (!gone) stop = startPit(cv, count, { onHit });
      });
    });
    observer.observe(cv);
    return () => {
      gone = true;
      observer.disconnect();
      stop?.();
    };
  }, [still, count, onHit]);
  return (
    <section className="dp-pit dp-rv" aria-labelledby="dp-pit">
      <h2 id="dp-pit" className="dp-pith">
        Your balance, in coins.
      </h2>
      <p>
        {still
          ? 'Each coin is ₦5,000.'
          : 'Each coin is ₦5,000. Grab one. Throw it. Scroll and they jump.'}
      </p>
      <canvas
        ref={canvas}
        role="img"
        aria-label="A pile of coins, one for every ₦5,000 in your balance"
      />
    </section>
  );
}
