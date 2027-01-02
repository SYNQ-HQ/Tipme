'use client';
import { JOURNEY_STILL } from '@/lib/landing/journey';
import { useEffect } from 'react';
import { applyLandingRoot } from '@/lib/landing/root-state';
import { pickScene, type Scene } from '@/lib/landing/scenes';
import { pinTravel, statementProgress, wordsOn } from '@/lib/landing/statement';
import { emitScroll, resetScroll, setPinned } from '@/lib/landing/scroll-bus';
import {
  paintWordmark,
  wordmarkRemaining,
} from '@/lib/landing/wordmark-motion';

declare global {
  interface Window {
    tmBurst?: (s?: unknown) => void;
  }
}

const PRESS = '.pill,.tabs button,.cur button,.arrows button,.theme,.sw';
const BUZZ =
  '.pill, .stk, .orb, #hold, .cur button, .tabs button, .arrows button, .theme, .sw';

// Every query is scoped to the landing's own root, so nothing outside the page is touched.
const lpRoot = () => document.querySelector<HTMLElement>('.lp');
const all = <T extends Element = HTMLElement>(sel: string) =>
  Array.from(lpRoot()?.querySelectorAll<T>(sel) ?? []);

/**
 * The home page's one client root. It owns every document-level effect: the <html> state (theme,
 * period, lite), the single rAF-throttled scroll frame (wordmark slide, parallax, statement
 * words, stacking steps, the pinned carousel, colour scenes), reveals, press ripple and pop,
 * off-screen pausing, haptics and sticker spins. Sections only mark their DOM with the
 * prototype's ids and attributes; any that are missing are skipped. Everything is undone on
 * unmount. Renders nothing.
 */
export function LandingDriver() {
  useEffect(() => {
    // The styles for states only the page's scripts set (scenes, ripple, pop, …) are their own
    // sheet (effects.ts), fetched now instead of holding up the first paint.
    void import('./effects').catch(() => undefined);
    const undo: (() => void)[] = [];
    const on = <K extends keyof WindowEventMap>(
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      window.addEventListener(type, fn, opts);
      undo.push(() => window.removeEventListener(type, fn, opts));
    };
    const onDoc = <K extends keyof DocumentEventMap>(
      type: K,
      fn: (e: DocumentEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      document.addEventListener(type, fn, opts);
      undo.push(() => document.removeEventListener(type, fn, opts));
    };
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    undo.push(() => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    });

    undo.push(applyLandingRoot(window));
    const root = document.documentElement;
    const lp = lpRoot();
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let alive = true;
    undo.push(() => {
      alive = false;
    });

    // Reveals.
    const rv = all('.rv,.rl,.rr,.rs');
    if (reduced || !('IntersectionObserver' in window)) {
      rv.forEach((e) => e.classList.add('in'));
    } else {
      const io = new IntersectionObserver(
        (en) =>
          en.forEach((x) => {
            if (x.isIntersecting) {
              x.target.classList.add('in');
              io.unobserve(x.target);
            }
          }),
        { rootMargin: '0px 0px -12% 0px', threshold: 0.08 },
      );
      rv.forEach((e) => io.observe(e));
      undo.push(() => io.disconnect());
    }
    undo.push(() => rv.forEach((e) => e.classList.remove('in')));

    // Off-screen sections: pause CSS and SVG animations.
    if ('IntersectionObserver' in window) {
      const paused = all('section, .ticker, .mega');
      const zz = new IntersectionObserver(
        (en) =>
          en.forEach((x) => {
            const el = x.target as HTMLElement;
            el.classList.toggle('zz', !x.isIntersecting);
            el.querySelectorAll('svg').forEach((g) => {
              if (x.isIntersecting && !reduced) g.unpauseAnimations?.();
              else g.pauseAnimations?.();
            });
          }),
        { rootMargin: '200px 0px' },
      );
      paused.forEach((el) => zz.observe(el));
      undo.push(() => {
        zz.disconnect();
        paused.forEach((el) => {
          el.classList.remove('zz');
          el.querySelectorAll('svg').forEach((g) => g.unpauseAnimations?.());
        });
      });
    }
    // The reduced-motion promise for the Journey's SVG: held still on one good moment.
    if (reduced)
      all<SVGSVGElement>('#jsvg, #jsvgm').forEach((j) => {
        j.pauseAnimations?.();
        j.setCurrentTime?.(JOURNEY_STILL);
      });

    // Press ripple and pop (not with reduced motion).
    if (!reduced) {
      onDoc('pointerdown', (e) => {
        const b = (e.target as Element | null)?.closest<HTMLElement>(PRESS);
        if (!b || !lp?.contains(b) || b.classList.contains('sw')) return;
        const r = b.getBoundingClientRect();
        const s = Math.max(r.width, r.height) * 2.2;
        const k = document.createElement('span');
        k.className = 'ripple';
        k.setAttribute('aria-hidden', 'true');
        k.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
        b.appendChild(k);
        k.addEventListener('animationend', () => k.remove());
      });
      // One timer per element and class: a second click restarts it instead of being cut short
      // by the first click's timer.
      const classTimers = new WeakMap<Element, Record<string, number>>();
      const restart = (el: HTMLElement, cls: string, ms: number) => {
        const t = classTimers.get(el) ?? {};
        classTimers.set(el, t);
        if (t[cls]) {
          window.clearTimeout(t[cls]);
          timers.delete(t[cls]);
        }
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
        const id = window.setTimeout(() => {
          timers.delete(id);
          el.classList.remove(cls);
        }, ms);
        timers.add(id);
        t[cls] = id;
      };
      onDoc('click', (e) => {
        const t = e.target as Element | null;
        const b = t?.closest<HTMLElement>(PRESS);
        if (b && lp?.contains(b)) restart(b, 'pop', 650);
        const s = t?.closest<HTMLElement>('.stk');
        if (s && lp?.contains(s)) restart(s, 'spin', 750);
      });
      undo.push(() => {
        all('.ripple').forEach((k) => k.remove());
        all('.pop, .spin').forEach((k) => k.classList.remove('pop', 'spin'));
      });
    }

    // Haptics: a light tap on Android.
    const buzz = (p: number | number[]) => {
      try {
        if (!reduced && navigator.vibrate) navigator.vibrate(p);
      } catch {
        /* vibration is not available */
      }
    };
    onDoc(
      'pointerdown',
      (e) => {
        if ((e.target as Element | null)?.closest(BUZZ)) buzz(8);
      },
      { passive: true },
    );
    const burst = window.tmBurst;
    window.tmBurst = (s) => {
      buzz([14, 40, 22]);
      burst?.(s);
    };
    undo.push(() => {
      if (burst) window.tmBurst = burst;
      else delete window.tmBurst;
    });

    // Arrow keys move the "who" carousel.
    const car = document.getElementById('car');
    if (car) {
      const keys = (e: KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        document
          .getElementById(e.key === 'ArrowRight' ? 'next' : 'prev')
          ?.click();
      };
      car.addEventListener('keydown', keys);
      undo.push(() => car.removeEventListener('keydown', keys));
    }

    // Step cards tilt toward the mouse.
    if (!reduced) {
      for (const c of all('.step')) {
        const move = (e: PointerEvent) => {
          if (e.pointerType !== 'mouse') return;
          const r = c.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width - 0.5;
          const y = (e.clientY - r.top) / r.height - 0.5;
          c.style.setProperty('--ry', `${(x * 6).toFixed(2)}deg`);
          c.style.setProperty('--rx', `${(-y * 6).toFixed(2)}deg`);
        };
        const leave = () => {
          c.style.setProperty('--ry', '0deg');
          c.style.setProperty('--rx', '0deg');
        };
        c.addEventListener('pointermove', move);
        c.addEventListener('pointerleave', leave);
        undo.push(() => {
          c.removeEventListener('pointermove', move);
          c.removeEventListener('pointerleave', leave);
          c.style.removeProperty('--ry');
          c.style.removeProperty('--rx');
        });
      }
    }

    // The scroll frame.
    const stmt = document.getElementById('stmt');
    const words = stmt
      ? Array.from(stmt.querySelectorAll<HTMLElement>('.w'))
      : [];
    const who = document.getElementById('who');
    const carEl = document.getElementById('car');
    const pars = all('[data-par]');
    const slides = all('[data-slide]');
    const ends = all('[data-end]');
    const sceneEls = all('[data-scene]');
    let travel = 0;
    let pinned = false;
    let curScene: Scene = 'base';
    let ticking = false;
    let raf = 0;

    const setupPin = () => {
      if (!who || !carEl) return;
      who.classList.remove('pinned');
      who.style.height = '';
      carEl.style.transform = '';
      pinned = false;
      setPinned(false);
      if (reduced || window.innerWidth < 860 || window.innerHeight < 620)
        return;
      who.classList.add('pinned');
      const sl = carEl.querySelectorAll('.slide');
      const last = sl[sl.length - 1];
      travel = pinTravel({
        reduced,
        width: window.innerWidth,
        height: window.innerHeight,
        overflow: last
          ? Math.ceil(
              last.getBoundingClientRect().right -
                carEl.getBoundingClientRect().right,
            )
          : 0,
      });
      if (!travel) {
        who.classList.remove('pinned');
        return;
      }
      who.style.height = `${window.innerHeight + travel + Math.round(window.innerHeight * 0.35)}px`;
      pinned = true;
      setPinned(true);
    };

    const stacks = () => {
      for (const g of all('.steps:not([hidden])')) {
        const cards = Array.from(g.querySelectorAll<HTMLElement>('.step'));
        cards.forEach((c, i) => {
          const nx = cards[i + 1];
          if (!nx) {
            c.style.scale = '';
            c.style.filter = '';
            return;
          }
          const a = c.getBoundingClientRect();
          const b = nx.getBoundingClientRect();
          const k = Math.min(1, Math.max(0, 1 - (b.top - a.top) / a.height));
          c.style.scale = String(1 - k * 0.06);
          c.style.filter = `brightness(${1 - k * 0.18})`;
        });
      }
    };

    const frame = () => {
      ticking = false;
      if (!alive) return;
      const vh = window.innerHeight;
      // The wordmark band's rows and letters (the same formula paints the dashboard's footer).
      const rem = wordmarkRemaining({
        still: reduced,
        vh,
        scrollHeight: root.scrollHeight,
        scrollY: window.scrollY,
      });
      paintWordmark(slides, ends, rem, vh, window.innerWidth);
      const parallax = !reduced && window.innerWidth >= 860;
      for (const e of pars) {
        if (!e.dataset.par) continue;
        if (!parallax) {
          e.style.translate = '';
          continue;
        }
        const r = e.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) continue;
        const c = r.top + r.height / 2 - vh / 2;
        e.style.translate = `0 ${(-c * Number(e.dataset.par)).toFixed(1)}px`;
      }
      if (stmt && words.length) {
        const sr = stmt.getBoundingClientRect();
        const n = reduced
          ? words.length
          : wordsOn(statementProgress(sr.top, sr.height, vh), words.length);
        words.forEach((w, i) => w.classList.toggle('on', i < n));
      }
      if (pinned && who && carEl) {
        const wr = who.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, -wr.top / travel));
        carEl.style.transform = `translate3d(${(-p * travel).toFixed(1)}px,0,0)`;
        carEl.querySelectorAll<HTMLElement>('.prop').forEach((pr) => {
          const r = pr.getBoundingClientRect();
          pr.style.setProperty(
            '--px',
            `${((r.left + r.width / 2 - window.innerWidth / 2) * -0.07).toFixed(1)}px`,
          );
        });
      }
      if (!reduced) stacks();
      const cur = pickScene(
        sceneEls.map((el) => {
          const r = el.getBoundingClientRect();
          return {
            top: r.top,
            bottom: r.bottom,
            scene: (el.dataset.scene as Scene) || 'base',
          };
        }),
        vh,
      );
      if (cur !== curScene) {
        curScene = cur;
        if (cur === 'base') delete root.dataset.scene;
        else root.dataset.scene = cur;
      }
      emitScroll(window.scrollY);
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      raf = requestAnimationFrame(frame);
    };
    if (reduced) words.forEach((w) => w.classList.add('on'));
    on('scroll', onScroll, { passive: true });
    on('resize', () => {
      setupPin();
      onScroll();
    });
    onDoc('click', (e) => {
      if ((e.target as Element | null)?.closest('[role="tab"]'))
        later(onScroll, 30);
    });
    setupPin();
    frame();
    document.fonts?.ready.then(() => {
      if (!alive) return;
      setupPin();
      onScroll();
    });
    if (document.readyState !== 'complete')
      on('load', () => {
        setupPin();
        onScroll();
      });

    undo.push(() => {
      cancelAnimationFrame(raf);
      resetScroll();
      for (const e of [...slides, ...ends, ...pars]) e.style.translate = '';
      words.forEach((w) => w.classList.remove('on'));
      for (const c of all('.step')) {
        c.style.scale = '';
        c.style.filter = '';
      }
      if (who) {
        who.classList.remove('pinned');
        who.style.height = '';
      }
      if (carEl) {
        carEl.style.transform = '';
        carEl
          .querySelectorAll<HTMLElement>('.prop')
          .forEach((p) => p.style.removeProperty('--px'));
      }
      delete root.dataset.scene;
    });

    return () => {
      for (const u of undo.reverse()) u();
    };
  }, []);

  return null;
}
