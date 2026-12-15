'use client';
import { useEffect, useRef } from 'react';
import { HeroPoster } from '@/components/landing/hero-poster';
import { resolveContext } from '@/lib/landing/context';
import { hasWebGL, readDashboardLite } from '@/lib/dashboard-lite';

/**
 * Home's 3D stage (the reference's .lstage): the landing's floating heart, coins, padlock, QR and
 * bell. The still SVG poster paints first; after the page's `load` and an idle moment the scene
 * module (the only importer of three.js) is fetched with import() and mounted, and the poster
 * fades on its first frame. Never in lite mode (MOTION §9: no three.js request at all) or without
 * WebGL (checked before the import), and a
 * failure keeps the poster. Decorative throughout.
 */
export function PosterStage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const host = hostRef.current;
    const hint = hintRef.current;
    const poster = posterRef.current;
    if (!stage || !host || !hint || !poster) return;
    // Lite, or no WebGL to draw with: the still poster, and three.js is never fetched.
    if (readDashboardLite(window) || !hasWebGL(document)) return;
    let off = false;
    let stop: (() => void) | undefined;
    let idle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = async () => {
      if (off) return;
      try {
        const { mountHero } = await import('@/components/landing/hero-scene');
        if (off) return;
        stop = mountHero(stage, {
          host,
          ctx: resolveContext({
            now: new Date(),
            search: location.search,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            language: navigator.language,
          }),
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          // Home's purple is the same in both themes.
          theme: () => 'light',
          hint,
          onFirstFrame: () => poster.classList.add('dp-gone'),
        });
      } catch {
        // The import or the mount failed: the poster stays.
        stop?.();
        stop = undefined;
      }
      // The attempt is over, mounted or not: e2e waits for this before it checks for errors.
      if (!off) stage.dataset.tried = '';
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
      poster.classList.remove('dp-gone');
    };
  }, []);

  return (
    <div className="dp-stage-slot dp-rr">
      <div ref={stageRef} className="dp-stage">
        <div ref={posterRef} className="dp-poster">
          <HeroPoster />
        </div>
        <div ref={hostRef} />
        {/* The scene writes its hint here; the reference hides it on Home. */}
        <div ref={hintRef} className="dp-stage-hint" aria-hidden="true" />
      </div>
    </div>
  );
}
