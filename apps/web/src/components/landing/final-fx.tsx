'use client';
import { useEffect, useRef, type CSSProperties } from 'react';
import {
  coinHomes,
  keepCoinSpot,
  separateCoins,
  stepCoin,
  type CoinBody,
} from '@/lib/landing/coins';

// The prototype's four coins and the ₿ coin: symbol, parallax strength, resting spot (wide
// screens; up to 600px the stylesheet pins them to the corners and the top centre) and animation
// delay.
const COINS: {
  n: number;
  sym: string;
  par: string;
  pos: CSSProperties;
  delay?: string;
}[] = [
  { n: 1, sym: '₦', par: '0.35', pos: { left: '7%', top: '16%' } },
  {
    n: 2,
    sym: '$',
    par: '-0.25',
    pos: { right: '9%', top: '22%' },
    delay: '-2s',
  },
  {
    n: 3,
    sym: '€',
    par: '0.18',
    pos: { right: '16%', bottom: '12%' },
    delay: '-3.5s',
  },
  {
    n: 4,
    sym: '£',
    par: '-0.3',
    pos: { left: '14%', bottom: '10%' },
    delay: '-1s',
  },
  {
    n: 5,
    sym: '₿',
    par: '0.22',
    pos: { right: '4%', bottom: '4%' },
    delay: '-4.2s',
  },
];

const PHONE_MAX = 600;

interface Coin extends CoinBody {
  el: HTMLElement;
  free: boolean;
  restore: () => void;
}

/**
 * The final CTA's backdrop and toys: the `#fx` box (the smoke shader draws on a canvas it puts in
 * there) and five coins you can grab and throw. Server-rendered as plain markup; after mount, the
 * coins get pointer physics (the shared stepCoin/separateCoins) and, after `load` and an idle
 * moment, the shader module is fetched with import() (never in lite mode). No WebGL or lite shows
 * the CSS gradient instead; the shader draws only while the section is on screen; reduced motion
 * draws one still frame and throws no coins. It adds no scroll listener (the page's driver owns
 * that). Cleanup leaves the markup as the server sent it (coins in their spots, no canvas): Next
 * hides the page in React's Activity and runs this again when it is shown.
 */
export function FinalFx() {
  const boxRef = useRef<HTMLDivElement>(null);
  const coinsRef = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const box = boxRef.current;
    const fin = box?.parentElement;
    if (!box || !fin) return;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    // ---- coins ----
    const coins: Coin[] = coinsRef.current
      .filter((el): el is HTMLDivElement => !!el)
      .map((el) => ({
        el,
        restore: keepCoinSpot(el),
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        held: false,
        free: false,
      }));
    let raf = 0;
    let last = 0;
    let wide = fin.clientWidth > PHONE_MAX;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const put = (c: Coin) => {
      c.el.style.left = `${c.x.toFixed(1)}px`;
      c.el.style.top = `${c.y.toFixed(1)}px`;
    };
    // The first grab frees every coin from its CSS spot at once (as the prototype does): it keeps
    // where it is on screen and from then on is placed by the physics.
    const freeAll = () => {
      for (const c of coins) {
        if (c.free) continue;
        const ty =
          parseFloat((c.el.style.translate || '0 0').split(' ')[1] ?? '0') || 0;
        c.x = c.el.offsetLeft;
        c.y = c.el.offsetTop + ty;
        c.vx = c.vy = 0;
        c.el.removeAttribute('data-par');
        c.el.style.translate = '';
        c.el.classList.add('free');
        c.el.style.right = c.el.style.bottom = 'auto';
        c.free = true;
        put(c);
      }
    };
    const frame = (now: number) => {
      const dt = Math.min(50, now - (last || now));
      last = now;
      const free = coins.filter((c) => c.free);
      const w = fin.clientWidth;
      const h = fin.clientHeight;
      for (const c of free) {
        const r = c.el.offsetWidth / 2;
        const n = stepCoin(c, { w, h, r }, dt);
        c.x = n.x;
        c.y = n.y;
        c.vx = n.vx;
        c.vy = n.vy;
      }
      for (let i = 0; i < free.length; i++)
        for (let j = i + 1; j < free.length; j++)
          separateCoins(
            free[i]!,
            free[j]!,
            free[i]!.el.offsetWidth / 2,
            free[j]!.el.offsetWidth / 2,
          );
      let moving = false;
      for (const c of free) {
        put(c);
        if (c.held || Math.abs(c.vx) + Math.abs(c.vy) > 0.08) moving = true;
      }
      if (moving) raf = requestAnimationFrame(frame);
      else {
        raf = 0;
        last = 0;
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const undo: (() => void)[] = [];
    for (const c of coins) {
      let st: { x: number; y: number; t: number } | null = null;
      let moved = 0;
      const down = (e: PointerEvent) => {
        e.preventDefault();
        freeAll();
        try {
          c.el.setPointerCapture(e.pointerId);
        } catch {
          /* capture is only a nicety */
        }
        st = { x: e.clientX, y: e.clientY, t: performance.now() };
        moved = 0;
        c.held = true;
        c.vx = c.vy = 0;
        c.el.classList.add('held');
        kick();
      };
      const move = (e: PointerEvent) => {
        if (!st) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        const dt = Math.max(8, performance.now() - st.t);
        moved += Math.abs(dx) + Math.abs(dy);
        c.x += dx;
        c.y += dy;
        c.vx = reduced ? 0 : (dx / dt) * 16;
        c.vy = reduced ? 0 : (dy / dt) * 16;
        st = { x: e.clientX, y: e.clientY, t: performance.now() };
        if (reduced) {
          const n = stepCoin(
            c,
            {
              w: fin.clientWidth,
              h: fin.clientHeight,
              r: c.el.offsetWidth / 2,
            },
            0,
          );
          c.x = n.x;
          c.y = n.y;
          put(c);
        }
      };
      const up = () => {
        if (!st) return;
        st = null;
        c.held = false;
        c.el.classList.remove('held');
        if (moved < 5 && !reduced) {
          // A tap: a little hop and pop.
          c.el.classList.remove('pop');
          void c.el.offsetWidth;
          c.el.classList.add('pop');
          timers.add(setTimeout(() => c.el.classList.remove('pop'), 500));
          c.vy = -6;
          c.vx = (Math.random() - 0.5) * 6;
        }
        kick();
      };
      c.el.addEventListener('pointerdown', down);
      c.el.addEventListener('pointermove', move);
      c.el.addEventListener('pointerup', up);
      c.el.addEventListener('pointercancel', up);
      undo.push(() => {
        c.el.removeEventListener('pointerdown', down);
        c.el.removeEventListener('pointermove', move);
        c.el.removeEventListener('pointerup', up);
        c.el.removeEventListener('pointercancel', up);
      });
    }
    const onResize = () => {
      if (!coins.some((c) => c.free)) return;
      const w = fin.clientWidth;
      const isWide = w > PHONE_MAX;
      if (isWide !== wide) {
        // Crossing the phone breakpoint: send the coins back to their spots for this size.
        wide = isWide;
        const homes = coinHomes(w, fin.clientHeight);
        coins.forEach((c, i) => {
          const home = homes[i];
          if (!home) return;
          c.x = home.x;
          c.y = home.y;
          c.vx = c.vy = 0;
          put(c);
        });
      }
      kick();
    };
    window.addEventListener('resize', onResize);

    // ---- shader ----
    let off = false;
    let stopShader: (() => void) | undefined;
    let idle: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fallback = () => {
      fin.dataset.fx = 'off';
    };
    const start = async () => {
      if (off) return;
      try {
        const { mountFinalShader } = await import('./final-shader');
        if (off) return;
        const stop = mountFinalShader(fin, box, reduced);
        if (stop) stopShader = stop;
        else fallback();
      } catch {
        stopShader?.();
        stopShader = undefined;
        fallback();
      }
    };
    const whenIdle = () => {
      if ('requestIdleCallback' in window)
        idle = window.requestIdleCallback(() => void start(), {
          timeout: 1500,
        });
      else timer = setTimeout(() => void start(), 300);
    };
    // Lite mode never loads the shader: the stylesheet shows the gradient.
    if (!window.tmLite) {
      if (document.readyState === 'complete') whenIdle();
      else window.addEventListener('load', whenIdle, { once: true });
    }

    return () => {
      off = true;
      window.removeEventListener('load', whenIdle);
      window.removeEventListener('resize', onResize);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) clearTimeout(timer);
      timers.forEach(clearTimeout);
      cancelAnimationFrame(raf);
      undo.forEach((fn) => fn());
      coins.forEach((c) => c.restore());
      stopShader?.();
      delete fin.dataset.fx;
    };
  }, []);

  return (
    <>
      <div
        ref={boxRef}
        id="fx"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
        }}
      />
      {COINS.map((c, i) => (
        <div
          key={c.n}
          ref={(el) => {
            coinsRef.current[i] = el;
          }}
          className={`orb o${c.n}`}
          aria-hidden="true"
          data-par={c.par}
          style={{ ...c.pos, animationDelay: c.delay }}
        >
          {c.sym}
        </div>
      ))}
    </>
  );
}
