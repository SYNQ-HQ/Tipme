'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { STACK_NOTES } from '@/lib/landing/copy';
import { STACK_AMOUNTS } from '@/lib/landing/money';
import { usePlayCurrency } from './play-state';

const SLOTS = [
  'rotate(-2deg)',
  'translateY(-14px) scale(.94) rotate(2deg)',
  'translateY(-28px) scale(.88) rotate(-3deg)',
];

function Heart() {
  return (
    <svg viewBox="0 0 32 30" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z"
      />
    </svg>
  );
}

/**
 * "Every tip comes with a note": three example notes in a stack. Tap, or swipe the top one away,
 * to see the next. The notes are examples; names are optional. With reduced motion the top note
 * just changes. The amounts follow the chosen currency.
 */
export function NoteStack() {
  const { cur } = usePlayCurrency();
  const [top, setTop] = useState(0);
  const [dx, setDx] = useState<number | null>(null);
  const [leaving, setLeaving] = useState<1 | -1 | null>(null);
  const still = useRef(false);
  const drag = useRef<{ x: number } | null>(null);
  const moved = useRef(false);
  const timer = useRef(0);

  useEffect(() => {
    still.current = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    return () => window.clearTimeout(timer.current);
  }, []);

  const fling = (dir: 1 | -1) => {
    if (leaving) return;
    if (still.current) {
      setTop((t) => t + 1);
      setDx(null);
      return;
    }
    setLeaving(dir);
    setDx(null);
    timer.current = window.setTimeout(() => {
      setTop((t) => t + 1);
      setLeaving(null);
    }, 320);
  };

  const onDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (leaving) return;
    drag.current = { x: e.clientX };
    moved.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture is only a nicety */
    }
  };
  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag.current || still.current) return;
    const d = e.clientX - drag.current.x;
    if (Math.abs(d) > 6) moved.current = true;
    if (moved.current) setDx(d);
  };
  const end = (e: React.PointerEvent<HTMLButtonElement>, cancel: boolean) => {
    if (!drag.current) return;
    const d = e.clientX - drag.current.x;
    drag.current = null;
    if (!moved.current) return;
    if (!cancel && Math.abs(d) > 70) fling(d > 0 ? 1 : -1);
    else setDx(null);
  };

  return (
    <div className="tile p rr" style={{ '--d': '.15s' } as CSSProperties}>
      <div className="lbl">Every tip comes with a note</div>
      <button
        className="stack"
        id="stack"
        type="button"
        aria-label="Show the next note"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        onClick={() => {
          if (moved.current) {
            moved.current = false;
            return;
          }
          fling(1);
        }}
      >
        {STACK_NOTES.map(([words, who, why, when], i) => {
          const k = (i - (top % 3) + 3) % 3;
          const named = who === 'Chidi';
          let style: CSSProperties = {
            transform: SLOTS[k],
            zIndex: 3 - k,
            filter: `brightness(${1 - k * 0.06})`,
          };
          let cls = 'ncard';
          if (k === 0 && leaving)
            style = {
              ...style,
              transform: `translate(${leaving * 130}%,-30px) rotate(${leaving * 22}deg)`,
              opacity: 0,
            };
          else if (k === 0 && dx !== null) {
            cls = 'ncard drag';
            style = {
              ...style,
              transform: `translateX(${dx}px) rotate(${(dx * 0.06).toFixed(2)}deg)`,
            };
          }
          return (
            <span
              key={`${top}-${i}`}
              className={cls}
              data-top={k === 0 ? '' : undefined}
              style={style}
            >
              <span className="nh">
                <span className={named ? 'nava' : 'nava anon'}>
                  {named ? who.charAt(0) : <Heart />}
                </span>
                <span className="nwho">
                  <b>{who}</b>
                  <i>
                    {why} · {when}
                  </i>
                </span>
                <span className="nstamp money">{STACK_AMOUNTS[cur][i]}</span>
              </span>
              <q>{words}</q>
              <span className="nft">
                <span className="nrep">
                  <Heart />
                  Say thanks
                </span>
                <span>Only you see this</span>
              </span>
            </span>
          );
        })}
      </button>
      <div className="mut">
        Swipe or tap the stack. Example notes. Names are optional.
      </div>
    </div>
  );
}
