'use client';
/* eslint-disable @next/next/no-img-element -- small local art, stacked and swapped by CSS */
import { useEffect, useRef, type CSSProperties } from 'react';

const ART = '/illustrations/tip-heart-';

/**
 * How the heart looks: glad, puzzled (nothing here, or not found), busy (making something), sorry
 * (making it failed). Never on a failed payment or withdrawal (owner, 24 Dec 2026).
 */
export type HeartMood = 'glad' | 'wonder' | 'busy' | 'oops';

/** Where the eyes sit, the mouth and the brows, all on the art's 640 grid. */
const MOODS: Record<
  HeartMood,
  { eyes: [number, number]; mouth: string; brows: string[] }
> = {
  glad: { eyes: [0, 0], mouth: 'M250 334Q320 384 393 334', brows: [] },
  wonder: {
    eyes: [10, -9],
    mouth: 'M290 352Q305 338 320 350T350 348',
    brows: ['M214 214Q240 192 272 204', 'M366 192Q396 170 424 192'],
  },
  busy: {
    eyes: [0, 7],
    mouth: 'M300 350L342 350',
    brows: ['M218 222Q246 214 274 224', 'M364 224Q392 214 420 222'],
  },
  oops: {
    eyes: [-4, 3],
    mouth: 'M282 362Q320 328 360 362',
    brows: ['M212 226Q240 220 268 198', 'M372 198Q400 220 428 226'],
  },
};
const EYES = [249, 389];

/** The heart with a face. Decoration: the words beside it say everything. */
export function Heart({ mood }: { mood: HeartMood }) {
  const face = MOODS[mood];
  return (
    <span className="dr-heart" data-mood={mood} aria-hidden="true">
      <img src={`${ART}blank.webp`} alt="" />
      <span
        className="dr-heart__eyes"
        style={
          {
            '--x': `${face.eyes[0] / 6.4}%`,
            '--y': `${face.eyes[1] / 6.4}%`,
          } as CSSProperties
        }
      >
        {EYES.map((x) => (
          <img
            key={x}
            src={`${ART}eye.webp`}
            alt=""
            style={{ left: `${(x - 29.5) / 6.4}%` }}
          />
        ))}
      </span>
      <svg viewBox="0 0 640 640" focusable="false">
        <path
          className="dr-heart__light"
          d={face.mouth}
          transform="translate(0 8)"
        />
        <path className="dr-heart__mouth" d={face.mouth} />
        {face.brows.map((brow) => (
          <path key={brow} className="dr-heart__brow" d={brow} />
        ))}
      </svg>
    </span>
  );
}

/** The heart with its eyes open, or shut in a happy squeeze. Each new `beat` is one squeeze. */
export function SqueezedHeart({ shut, beat }: { shut: boolean; beat: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (beat === 0 || still) return;
    const squeeze = box.current?.animate(
      [
        { transform: 'none' },
        { transform: 'scale(1.09, 0.88)', offset: 0.35 },
        { transform: 'scale(0.97, 1.04)', offset: 0.7 },
        { transform: 'none' },
      ],
      { duration: 380, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
    );
    return () => squeeze?.cancel();
  }, [beat]);
  return (
    <span
      ref={box}
      className="dr-heart dr-heart--count"
      data-shut={shut || undefined}
      aria-hidden="true"
    >
      <img src={`${ART}idle.webp`} alt="" />
      <img src={`${ART}squeeze.webp`} alt="" />
    </span>
  );
}
