'use client';
import { useEffect, useRef, useState } from 'react';
import { pitCoins, stillPile } from '@/lib/coin-pit';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { drawCoins, fitCanvas } from './coin-pit-draw';
import { hintDone, useHint, useHintWatch } from '../hints';

/** Still: lite, or motion reduced. Then the pile is drawn once and nothing moves. */
const stillWanted = () =>
  typeof window !== 'undefined' &&
  (readDashboardLite(window) ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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
  hidden,
  onHit,
}: {
  shownMinor: string;
  /** The eye hid the balance: the pit stays empty, so its coins cannot be counted (review I-2). */
  hidden: boolean;
  /** The coin sound, when the poster's sound is on (plan Task 3). */
  onHit?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [still] = useState(stillWanted);
  const count = pitCoins(shownMinor, hidden);
  // H3 (hints board): no words, the line already says it; the middle coin hops once. Never for a
  // still or empty pit.
  const hop = useRef<(() => void) | null>(null);
  const h3 = useHint('H3', !still && count > 0);
  useHintWatch(canvas, 'H3', h3, {
    delay: 1900,
    nudge: () => {
      if (!hop.current) return false;
      hop.current();
    },
  });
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
        if (gone) return;
        const pit = startPit(cv, count, {
          onHit,
          onGrab: () => hintDone('H3'),
        });
        stop = pit;
        hop.current = pit.hop;
      });
    });
    observer.observe(cv);
    return () => {
      gone = true;
      observer.disconnect();
      stop?.();
      hop.current = null;
    };
  }, [still, count, onHit]);
  return (
    <section className="dp-pit dp-rv" aria-labelledby="dp-pit">
      <h2 id="dp-pit" className="dp-pith">
        Your balance, in coins.
      </h2>
      <p>
        {hidden
          ? 'Your balance is hidden, so the coins are too.'
          : still
            ? 'Each coin is ₦5,000.'
            : 'Each coin is ₦5,000. Grab one. Throw it. Scroll and they jump.'}
      </p>
      <canvas
        ref={canvas}
        role="img"
        data-coins={count}
        aria-label={
          hidden
            ? 'An empty pit: your balance is hidden'
            : 'A pile of coins, one for every ₦5,000 in your balance'
        }
      />
    </section>
  );
}
