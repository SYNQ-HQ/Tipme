'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { Heart, type HeartMood } from '@/components/dashboard-redesign/heart';

/** How many letters take the heart's eyes from one side of the field to the other. */
const ACROSS = 22;

/**
 * The white card of signing up, signing in and getting back in, with the heart peeking over its
 * edge (owner, 25 Dec 2026). While it is glad its eyes follow what is typed. No `peek` where someone
 * is locked out, paused or about to lose something: a face there could look careless. `inside`: a
 * short card with nothing to fill in, where the heart is the picture.
 */
export function JoinCard({
  peek,
  inside,
  wide = false,
  children,
}: {
  peek?: HeartMood | null | undefined;
  inside?: HeartMood | undefined;
  wide?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = box.current;
    if (!card || peek !== 'glad') return;
    const look = (event: Event) => {
      const eyes = card.querySelector<HTMLElement>('.pub-peek .dr-heart__eyes');
      if (!eyes || !(event.target instanceof HTMLInputElement)) return;
      const along = Math.min(1, event.target.value.length / ACROSS);
      eyes.style.setProperty('--x', `${along * 4 - 2}%`);
      eyes.style.setProperty('--y', '1.6%');
    };
    card.addEventListener('input', look);
    return () => card.removeEventListener('input', look);
  }, [peek]);
  return (
    <div ref={box} className="pub-join" data-wide={wide || undefined}>
      {peek && !inside && (
        <div className="pub-peek" aria-hidden="true">
          <span>
            <Heart mood={peek} />
          </span>
        </div>
      )}
      <section className="pub-card" data-inside={inside ? true : undefined}>
        {inside && (
          <div className="pub-inside">
            <Heart mood={inside} />
          </div>
        )}
        {children}
      </section>
    </div>
  );
}
