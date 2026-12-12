'use client';
import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import { actWords, type ActBeat } from '@/lib/poster-withdraw';
import { buzz, reducedMotion, shake } from '../effects';
import { NavIcon } from '../nav-icons';
import { playSound } from '../sound-toggle';
import { burst } from './burst';

const COINS = 12;
const COUNT_MS = 1500;

/** A number counting from `from` to `to` in `el` (reference countTo); at once under reduced motion. */
function countTo(el: HTMLElement, from: bigint, to: bigint, ms: number) {
  if (reducedMotion()) {
    el.textContent = formatNaira(to);
    return;
  }
  const t0 = performance.now();
  const span = Number(to - from);
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    // Whole naira while it moves; the exact figure at the end.
    const now = k >= 1 ? to : from + BigInt(Math.round((span * e) / 100) * 100);
    el.textContent = formatNaira(now);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Coins from one node to another (reference flyCoins, WAAPI), 95 ms apart. */
function flyCoins(
  box: HTMLElement,
  from: HTMLElement,
  to: HTMLElement,
  done?: () => void,
) {
  const A = from.getBoundingClientRect();
  const B = to.getBoundingClientRect();
  const x0 = A.left + A.width / 2;
  const y0 = A.top + A.height / 2;
  const x1 = B.left + B.width / 2;
  const y1 = B.top + B.height / 2;
  let left = COINS;
  for (let i = 0; i < COINS; i += 1) {
    const coin = document.createElement('i');
    coin.className = 'dpw-mc';
    coin.textContent = '₦';
    box.appendChild(coin);
    const lift = -(50 + Math.random() * 110);
    const jx = (Math.random() - 0.5) * 50;
    const animation = coin.animate(
      [
        { transform: `translate(${x0}px,${y0}px) scale(.4)`, opacity: 0 },
        { opacity: 1, offset: 0.15 },
        {
          transform: `translate(${(x0 + x1) / 2 + jx}px,${(y0 + y1) / 2 + lift}px) scale(1.2)`,
          offset: 0.5,
        },
        {
          transform: `translate(${x1}px,${y1}px) scale(.55)`,
          opacity: 1,
          offset: 0.92,
        },
        { transform: `translate(${x1}px,${y1}px) scale(.2)`, opacity: 0 },
      ],
      {
        duration: 850 + Math.random() * 300,
        delay: i * 95,
        easing: 'cubic-bezier(.4,0,.2,1)',
        fill: 'both',
      },
    );
    const end = () => {
      coin.remove();
      left -= 1;
      if (left === 0) done?.();
    };
    animation.onfinish = () => {
      playSound('coin');
      buzz(5);
      end();
    };
    animation.oncancel = end;
  }
}

/**
 * The money act (COMPONENTS §14, MOTION §4; reference moneyAct): a full-screen purple moment that
 * shows where a withdrawal is. `beat` comes only from the real withdrawal (beatOf/nextBeat in
 * poster-withdraw.tsx): it never lands on a timer. Landed turns it black with the LANDED stamp,
 * the burst and the kaching; a failed one says so, with Try again and Get help.
 */
export function MoneyAct({
  beat,
  amountMinor,
  receiveMinor,
  beforeMinor,
  bank,
  lite,
  burstCanvas,
  onClose,
  onRetry,
}: {
  beat: ActBeat;
  amountMinor: bigint;
  receiveMinor: bigint;
  beforeMinor: bigint;
  bank: string;
  lite: boolean;
  burstCanvas: React.RefObject<HTMLCanvasElement | null>;
  onClose: () => void;
  onRetry: () => void;
}) {
  const titleId = useId();
  const words = actWords(beat, {
    amount: formatNaira(amountMinor),
    receive: formatNaira(receiveMinor),
    bank,
  });
  const inner = useRef<HTMLDivElement>(null);
  const src = useRef<HTMLDivElement>(null);
  const srcFigure = useRef<HTMLElement>(null);
  const mid = useRef<HTMLElement>(null);
  const dst = useRef<HTMLDivElement>(null);
  const dstFigure = useRef<HTMLElement>(null);
  const coins = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // On open: Done takes focus, Escape closes, and the balance starts to leave.
  useEffect(() => {
    done.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => {
      if (srcFigure.current)
        countTo(
          srcFigure.current,
          beforeMinor,
          beforeMinor - amountMinor,
          COUNT_MS,
        );
      if (
        !reducedMotion() &&
        !lite &&
        coins.current &&
        src.current &&
        mid.current
      )
        flyCoins(coins.current, src.current, mid.current);
    }, 500);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
    // Once per act: the figures are the request's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The endings, each once: what the real withdrawal says, never a timer.
  const ended = useRef<ActBeat | null>(null);
  useEffect(() => {
    if (ended.current) return;
    if (beat === 'landed') {
      ended.current = beat;
      const land = () => {
        if (!reducedMotion() && !lite && burstCanvas.current)
          burst(burstCanvas.current);
        if (!reducedMotion() && inner.current) shake(inner.current);
        playSound('kaching');
        buzz([20, 50, 20, 50, 40]);
      };
      if (dstFigure.current)
        countTo(dstFigure.current, BigInt(0), receiveMinor, COUNT_MS);
      if (
        !reducedMotion() &&
        !lite &&
        coins.current &&
        mid.current &&
        dst.current
      )
        flyCoins(coins.current, mid.current, dst.current, land);
      else land();
    }
    if (beat === 'failed' || beat === 'reversed') {
      ended.current = beat;
      playSound('thud');
      if (srcFigure.current)
        srcFigure.current.textContent = formatNaira(beforeMinor);
      if (
        !reducedMotion() &&
        !lite &&
        coins.current &&
        mid.current &&
        src.current
      )
        flyCoins(coins.current, mid.current, src.current);
    }
  }, [beat, receiveMinor, beforeMinor, burstCanvas, lite]);

  const final = beat === 'failed' || beat === 'reversed';
  const className = [
    'dpw-act',
    beat === 'landed' ? 'landed' : '',
    final ? 'dark' : '',
    beat === 'way' ? 'way' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={className}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        className="dpw-actx"
        aria-label="Close"
        onClick={onClose}
      >
        <NavIcon name="x" />
      </button>
      <div className="dpw-act-in" ref={inner}>
        <h2 id={titleId} className="dp-hi" aria-live="polite">
          {words.title}
        </h2>
        <div className="dpw-lbig">
          <span className="dpw-cur">₦</span>
          {formatNaira(amountMinor).replace(/^₦/, '')}
        </div>
        <div className="dpw-wire">
          <div className="dpw-node" ref={src}>
            <small>Your TipMe balance</small>
            <b ref={srcFigure}>{formatNaira(beforeMinor)}</b>
          </div>
          <i className="dpw-mid" ref={mid} aria-hidden="true" />
          <i className="dpw-runner" aria-hidden="true" />
          <div className="dpw-node dpw-slip" ref={dst}>
            <small>{bank}</small>
            <b ref={dstFigure}>{formatNaira(0)}</b>
            {beat === 'landed' && (
              <span className="dpw-tag dpw-tag-ok">Landed</span>
            )}
          </div>
        </div>
        {words.stamp && (
          <div className="dpw-stampx" aria-hidden="true">
            {words.stamp}
          </div>
        )}
        <p className="dpw-lsay" aria-live="polite">
          {words.say}
        </p>
        <div className="dpw-acts">
          {final && (
            <button
              type="button"
              className="dp-pill dp-pill-white"
              onClick={onRetry}
            >
              Try again
            </button>
          )}
          <button
            ref={done}
            type="button"
            className={
              final ? 'dp-pill dp-pill-black' : 'dp-pill dp-pill-white'
            }
            onClick={onClose}
          >
            Done
          </button>
          {final && (
            <Link className="dpw-act-link" href="/dashboard/help">
              Get help
            </Link>
          )}
        </div>
      </div>
      <div ref={coins} aria-hidden="true" />
    </div>
  );
}
