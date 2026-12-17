'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Wordmark as WordmarkBand } from '@/components/landing/wordmark';
import { usePaymentMode } from '@/components/payment-mode-context';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import {
  paintWordmark,
  wordmarkRemaining,
} from '@/lib/landing/wordmark-motion';

/**
 * The band's slide and settle, as the landing paints it (lib/landing/wordmark-motion.ts). The
 * poster frame has no page-wide scroll driver to join (only Home's pit and Tips' ropes listen, each
 * for itself), so this is the band's own passive listener, painting at most once a frame. Reduced
 * motion and lite: never moves, the word sits settled and whole.
 */
function useBandMotion(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const band = root.current;
    if (!band) return;
    const still =
      readDashboardLite(window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) return;
    const slides = Array.from(
      band.querySelectorAll<HTMLElement>('[data-slide]'),
    );
    const ends = Array.from(band.querySelectorAll<HTMLElement>('[data-end]'));
    let raf = 0;
    const paint = () => {
      raf = 0;
      const vh = window.innerHeight;
      const rem = wordmarkRemaining({
        still: false,
        vh,
        scrollHeight: document.documentElement.scrollHeight,
        scrollY: window.scrollY,
      });
      paintWordmark(slides, ends, rem, vh, window.innerWidth);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      for (const e of [...slides, ...ends]) e.style.translate = '';
    };
  }, [root]);
}

/**
 * The poster frame's footer (reference: Home's last line; the landing's `tipme` band): it stands in for
 * the site footer, which the poster frame hides. The year is Lagos's; the payment-mode note is the
 * one the site footer shows (components/footer.tsx), from the client's view of the mode.
 *
 * Rendered by PosterFrame after its children (plan Task 14), on every poster page.
 */
export function PosterFooter() {
  const foot = useRef<HTMLElement>(null);
  useBandMotion(foot);
  const copy = paymentModeCopy(usePaymentMode());
  const [year] = useState(() =>
    new Date().toLocaleDateString('en-GB', {
      year: 'numeric',
      timeZone: 'Africa/Lagos',
    }),
  );
  return (
    <footer ref={foot} className="dps-foot">
      <p className="dps-foot-line">
        <span>© {year} TipMe. A little tip goes a long way.</span>
        {copy.footerNote && <span>{copy.footerNote}</span>}
        <Link href="/legal/privacy">Privacy</Link>
        <Link href="/legal/terms">Terms</Link>
      </p>
      {/* The landing's own band (owner, 14 Dec 2026), whole: not the reference's cut word. */}
      <WordmarkBand />
    </footer>
  );
}
