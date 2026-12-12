'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import type { Cur } from '@/lib/landing/context';
import { CUR, fmtMoney } from '@/lib/landing/money';
import { usePlayCurrency } from './play-state';

const HOLD_MS = 2400;
const HINT = 'Tap for the smallest tip. Hold for more.';

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  s: number;
  t: string;
  life: number;
}

type Phase = 'idle' | 'hold' | 'sent';

/**
 * "Hold to tip": press and hold and the amount climbs until you let go (a tap is the smallest
 * tip), then hearts burst. A keyboard press sends the smallest tip. Demo only: no money moves.
 * The burst is drawn on this tile's own canvas, and window.tmBurst is also called (the driver's
 * wrapper turns that into a phone buzz) without ever being replaced. Reduced motion: no burst.
 */
export function HoldToTip() {
  const { cur } = usePlayCurrency();
  const [st, setSt] = useState<{ cur: Cur; phase: Phase; amt: number }>({
    cur,
    phase: 'idle',
    amt: CUR[cur].min,
  });
  const s =
    st.cur === cur ? st : { cur, phase: 'idle' as Phase, amt: CUR[cur].min };
  const btn = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef({ holding: false, amt: 0, raf: 0 });
  const bits = useRef<Bit[]>([]);
  const braf = useRef(0);

  useEffect(() => {
    const r = run.current;
    return () => {
      cancelAnimationFrame(r.raf);
      cancelAnimationFrame(braf.current);
    };
  }, []);

  // Changing currency mid-hold cancels the hold: no tip is sent and the bar resets.
  useEffect(() => {
    const r = run.current;
    r.holding = false;
    cancelAnimationFrame(r.raf);
    btn.current?.style.setProperty('--h', '0');
  }, [cur]);

  const burst = (sym: string) => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = c.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    c.width = r.width * d;
    c.height = r.height * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    // next/font's generated name for Manrope (the bare name is not defined on this site).
    const face = getComputedStyle(document.documentElement)
      .getPropertyValue('--font-manrope-face')
      .trim();
    const font = (px: number) =>
      `800 ${px}px ${face ? `${face}, ` : ''}sans-serif`;
    for (let i = 0; i < 44; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const v = 5 + Math.random() * 9;
      bits.current.push({
        x: r.width / 2,
        y: r.height * 0.42,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        r: (Math.random() - 0.5) * 0.3,
        a: Math.random() * 6,
        s: 16 + Math.random() * 22,
        t: Math.random() < 0.55 ? '♥' : sym,
        life: 1,
      });
    }
    cancelAnimationFrame(braf.current);
    const step = () => {
      ctx.clearRect(0, 0, r.width, r.height);
      bits.current = bits.current.filter((p) => p.life > 0);
      for (const p of bits.current) {
        p.vy += 0.32;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.a += p.r;
        p.life -= 0.012;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.a);
        ctx.fillStyle = p.t === '♥' ? '#ffffff' : '#0b0b0b';
        ctx.font = font(p.s);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.t, 0, 0);
        ctx.restore();
      }
      if (bits.current.length) braf.current = requestAnimationFrame(step);
      else ctx.clearRect(0, 0, r.width, r.height);
    };
    step();
  };

  const finish = (at: Cur) => {
    const r = run.current;
    if (!r.holding) return;
    r.holding = false;
    cancelAnimationFrame(r.raf);
    btn.current?.style.setProperty('--h', '0');
    setSt({ cur: at, phase: 'sent', amt: r.amt });
    burst(CUR[at].s);
    window.tmBurst?.(CUR[at].s);
  };

  const reset = () => setSt({ cur, phase: 'idle', amt: CUR[cur].min });

  const onDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (s.phase === 'sent') return reset();
    const r = run.current;
    if (r.holding) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture is only a nicety */
    }
    const C = CUR[cur];
    const t0 = performance.now();
    const n = Math.round((C.hmax - C.min) / C.hstep);
    r.holding = true;
    r.amt = C.min;
    const step = (now: number) => {
      if (!r.holding) return;
      const p = Math.min(1, (now - t0) / HOLD_MS);
      r.amt = C.min + Math.round(p * n) * C.hstep;
      btn.current?.style.setProperty('--h', p.toFixed(3));
      const amt = r.amt;
      setSt((prev) =>
        prev.cur === cur && prev.phase === 'hold' && prev.amt === amt
          ? prev
          : { cur, phase: 'hold', amt },
      );
      if (p >= 1) return finish(cur);
      r.raf = requestAnimationFrame(step);
    };
    step(t0);
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.repeat) return;
    if (s.phase === 'sent') return reset();
    const r = run.current;
    r.holding = true;
    r.amt = CUR[cur].min;
    finish(cur);
  };

  const sent = s.phase === 'sent';
  return (
    <div
      className="tile p rr holdtile"
      style={{ '--d': '.1s' } as CSSProperties}
    >
      <canvas ref={canvas} id="burst" aria-hidden="true" />
      <div className="lbl">Hold to tip</div>
      <button
        ref={btn}
        className="hold"
        id="hold"
        type="button"
        aria-describedby="holdHint"
        onPointerDown={onDown}
        onPointerUp={() => finish(cur)}
        onPointerCancel={() => finish(cur)}
        onKeyDown={onKey}
      >
        <span id="holdLbl">{sent ? 'Sent' : 'Hold'}</span>
      </button>
      <div className="holdinfo">
        <div className="big holdamt" id="holdAmt">
          {fmtMoney(s.amt, cur)}
        </div>
        <div className="mut" id="holdHint">
          {sent ? 'Demo only. No money moved. Tap to reset.' : HINT}
        </div>
      </div>
      <span className="sr" role="status">
        {sent ? `Sent ${fmtMoney(s.amt, cur)}. Demo only, no money moved.` : ''}
      </span>
    </div>
  );
}
