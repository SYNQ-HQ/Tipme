'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TmContext } from '@/lib/landing/context';
import { useTmContext } from '@/lib/landing/use-tm-context';

// [left %, top %, size px, delay s]: the reference's festive sparkle positions.
const SPARKS: [number, number, number, number][] = [
  [8, 12, 16, 0],
  [86, 8, 12, 1.1],
  [18, 70, 10, 2],
  [92, 62, 18, 0.6],
  [50, 4, 12, 1.7],
  [70, 86, 14, 2.4],
  [4, 44, 12, 1.3],
];

const NOGL_NOTE =
  'Your browser couldn’t start 3D graphics, so the floating objects aren’t shown here.';
// The hint as the server sends it; the scene changes it while it runs.
const HINT = 'Drag to turn. Tap the coin or the heart.';

const QUERY = '(prefers-reduced-motion: reduce)';
const readCalm = () => window.matchMedia(QUERY).matches;
const subscribeCalm = (cb: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/**
 * The 3D hero's host and hint, rendered inside the stage over the poster. Nothing loads during
 * render: after the page's `load` and an idle moment the scene module is fetched with import()
 * (so three.js is never in the first bundle) and mounted; it puts its own labelled canvas in the
 * host (never React's: Next keeps "/" hidden in React's Activity after a soft nav and runs this
 * effect again on the way back, and a canvas whose context was given back cannot draw again).
 * Never in lite mode (then the hint says so and the poster stays). The poster fades when the
 * first frame is drawn; hiding the page puts the poster and the hint back. Festive sparkles are
 * drawn after mount (once the effect styles are in) only on the festive dates and never with
 * reduced motion.
 */
export function HeroStage() {
  const hostRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const ctx = useTmContext();
  const calm = useSyncExternalStore(subscribeCalm, readCalm, () => true);
  // The sparkles' rules are in the effect styles (styles/effects.css): draw them once it is in.
  const [fx, setFx] = useState(false);
  useEffect(() => {
    let live = true;
    void import('./effects').then(
      () => {
        if (live) setFx(true);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const hint = hintRef.current;
    const host = hostRef.current;
    const stage = host?.parentElement;
    if (!hint || !host || !stage) return;
    if (window.tmLite) {
      hint.textContent = 'Lite view, to save your data and battery.';
      return;
    }
    let off = false;
    let stop: (() => void) | undefined;
    let idle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = async () => {
      if (off) return;
      const c: TmContext = window.tmContext ?? {
        period: 'afternoon',
        local: 'NGN',
        sym: '₦',
        special: null,
      };
      try {
        const { mountHero } = await import('./hero-scene');
        if (off) return;
        stop = mountHero(stage, {
          host,
          ctx: c,
          reduced: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches,
          theme: () =>
            document.documentElement.dataset.theme === 'light'
              ? 'light'
              : 'dark',
          hint,
          onFirstFrame: () =>
            document.getElementById('poster')?.classList.add('gone'),
        });
      } catch {
        // The import or the mount failed (mountHero frees what it made before it throws): the
        // poster stays and the hint stops promising interaction.
        stop?.();
        stop = undefined;
        hint.textContent = NOGL_NOTE;
      }
    };
    const whenIdle = () => {
      if ('requestIdleCallback' in window)
        idle = window.requestIdleCallback(() => void start(), {
          timeout: 1200,
        });
      else timer = setTimeout(() => void start(), 300);
    };
    if (document.readyState === 'complete') whenIdle();
    else window.addEventListener('load', whenIdle, { once: true });
    return () => {
      off = true;
      window.removeEventListener('load', whenIdle);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) clearTimeout(timer);
      stop?.();
      // Back to the server's markup, so the next mount (or the poster alone) starts clean.
      document.getElementById('poster')?.classList.remove('gone');
      hint.textContent = HINT;
    };
  }, []);

  return (
    <>
      {/* The sparkles come before the scene's host, so the canvas is drawn over them: a sparkle
          never sits on top of a 3D object. */}
      {ctx?.special === 'festive' && !calm && fx
        ? SPARKS.map(([l, t, s, d]) => (
            <div
              key={`${l}-${t}`}
              className="spark"
              aria-hidden="true"
              style={
                {
                  left: `${l}%`,
                  top: `${t}%`,
                  '--s': `${s}px`,
                  '--dl': `${d}s`,
                } as React.CSSProperties
              }
            >
              <svg viewBox="0 0 24 24" width="100%" height="100%">
                <path
                  fill="currentColor"
                  d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z"
                />
              </svg>
            </div>
          ))
        : null}
      <div ref={hostRef} />
      <div className="hint" id="stageHint" ref={hintRef}>
        {HINT}
      </div>
    </>
  );
}
