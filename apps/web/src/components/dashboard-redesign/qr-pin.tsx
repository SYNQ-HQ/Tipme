'use client';
import { useEffect, useState, type RefObject } from 'react';
import type { useQr } from '@/app/dashboard/qr/use-qr';
import { CodePicture, SquareCard } from './qr-card';

/** Whether `shown` has scrolled off the top, all but its last quarter. */
function useScrolledPast(shown: RefObject<HTMLElement | null>): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const node = shown.current;
    if (!node) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry)
          setPast(
            entry.intersectionRatio < 0.25 && entry.boundingClientRect.top < 0,
          );
      },
      { threshold: [0, 0.25] },
    );
    seen.observe(node);
    return () => seen.disconnect();
  }, [shown]);
  return past;
}

/**
 * On a phone the styles are under the code, so it scrolls away as they are tried. This keeps a small
 * one at the top until the big one is back (owner, 27 Dec 2026); a tap goes up to it. A computer
 * keeps the whole card beside the styles instead (the sheet hides this there).
 */
export function PinnedCode({
  model,
  card,
  square,
  whole,
}: {
  model: ReturnType<typeof useQr>;
  card: { card: string; text: string };
  /** The big square: this shows only once it has gone. */
  square: RefObject<HTMLElement | null>;
  /** Its panel, where a tap goes. */
  whole: RefObject<HTMLElement | null>;
}) {
  const { design, art, finding, previewing, style } = model;
  if (!useScrolledPast(square)) return null;
  const name = design?.name ?? style.name;
  const failed = design !== null && !art.ready && Boolean(art.error);
  const waiting = finding || (design !== null && !art.ready);
  const words = finding
    ? 'Finding that campaign'
    : failed
      ? 'That didn’t draw. See why'
      : waiting
        ? 'Drawing it'
        : previewing
          ? 'A Pro design. Preview only'
          : 'See it bigger';
  return (
    <button
      type="button"
      className="dr-qrpin"
      onClick={() => {
        // Focus goes with it: this leaves once the big one is back.
        whole.current?.focus({ preventScroll: true });
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
      }}
    >
      <span className="dr-qrpin__code" aria-hidden="true">
        {!waiting && (
          <SquareCard
            card={card}
            handle={model.profile.handle}
            lettered={false}
          >
            <CodePicture model={model} />
          </SquareCard>
        )}
      </span>
      <span className="dr-row__words">
        <b>{name}</b>
        <small>{words}</small>
      </span>
    </button>
  );
}
