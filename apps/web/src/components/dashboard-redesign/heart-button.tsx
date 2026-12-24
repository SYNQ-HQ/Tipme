'use client';
/* eslint-disable @next/next/no-img-element -- small local art, stacked and swapped by CSS */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Heart, type HeartMood } from './heart';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Little hearts still rising at once, at most. */
const RISING = 3;

/**
 * The heart to squeeze (approved on the review board, 24 Dec 2026): its eyes follow the mouse, and a
 * press shuts them. For a page with nothing else to do; never on a failed payment or withdrawal.
 */
export function HeartButton({
  mood,
  small = false,
  onSqueeze,
}: {
  mood: HeartMood;
  small?: boolean;
  /** How many squeezes so far. */
  onSqueeze?: (count: number) => void;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const opens = useRef(0);
  const [count, setCount] = useState(0);
  const [shut, setShut] = useState(false);
  useEffect(() => () => window.clearTimeout(opens.current), []);
  useEffect(() => {
    if (still()) return;
    const look = (event: PointerEvent) => {
      const eyes = box.current?.querySelector<HTMLElement>('.dr-heart__eyes');
      if (event.pointerType === 'touch' || !box.current || !eyes) return;
      const at = box.current.getBoundingClientRect();
      const x = event.clientX - at.left - at.width / 2;
      const y = event.clientY - at.top - at.height * 0.42;
      const far = Math.hypot(x, y) || 1;
      const reach = Math.min(1, far / 160) * 2.6;
      eyes.style.setProperty('--x', `${(x / far) * reach}%`);
      eyes.style.setProperty('--y', `${(y / far) * reach}%`);
    };
    window.addEventListener('pointermove', look);
    return () => window.removeEventListener('pointermove', look);
  }, []);
  const squeeze = () => {
    const next = count + 1;
    setCount(next);
    onSqueeze?.(next);
    setShut(true);
    window.clearTimeout(opens.current);
    opens.current = window.setTimeout(() => setShut(false), 650);
    if (still()) return;
    box.current?.getAnimations().forEach((a) => a.cancel());
    box.current?.animate(
      [
        { transform: 'none' },
        { transform: 'scale(1.09, 0.88)' },
        { transform: 'scale(0.97, 1.04)' },
        { transform: 'none' },
      ],
      // The curve by its numbers: by its name, Tailwind reads a class and ships it on every page.
      { duration: 380, easing: 'cubic-bezier(0, 0, 0.58, 1)' },
    );
  };
  const rising = Array.from(
    { length: Math.min(count, RISING) },
    (_, i) => count - i,
  );
  return (
    <button
      type="button"
      className={small ? 'dr-squeeze dr-squeeze--small' : 'dr-squeeze'}
      aria-label="Squeeze the heart"
      data-shut={shut || undefined}
      onClick={squeeze}
    >
      <span ref={box} className="dr-squeeze__box">
        <Heart mood={mood} />
        <img
          className="dr-squeeze__shut"
          src="/illustrations/tip-heart-squeeze.webp"
          alt=""
        />
      </span>
      {rising.map((n) => (
        <i
          key={n}
          className="dr-squeeze__up"
          // Each rises from another place across the heart, without chance.
          style={{ '--left': `${22 + ((n * 37) % 48)}%` } as CSSProperties}
        />
      ))}
    </button>
  );
}
