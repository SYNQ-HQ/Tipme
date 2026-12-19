'use client';
import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import { actWords, type ActBeat } from '@/lib/poster-withdraw';
import { buzz, reducedMotion, shake } from '../effects';
import { NavIcon } from '../nav-icons';
import { playSound } from '../sound-toggle';
import { burst } from './burst';
import { hintMomentClosed } from '../hints';
import {
  AmountText,
  HiddenAmount,
  HIDDEN_DIGITS,
  useAmountsHidden,
} from '../hidden-amount';

const COINS = 12;
/** The held act's flights (reference holdAct): 10 coins, 1.4s counts. */
const HELD_COINS = 10;
const HELD_COUNT_MS = 1400;

/** The sentence with its first figure or bank in bold (reference `<em>`), else as it is. */
function emphasise(say: string, values: string[]) {
  for (const value of values) {
    const at = value ? say.indexOf(value) : -1;
    if (at === -1) continue;
    return (
      <>
        {say.slice(0, at)}
        <em>{value}</em>
        {say.slice(at + value.length)}
      </>
    );
  }
  return say;
}
const COUNT_MS = 1500;

/**
 * A number counting from `from` to `to` in `el` (reference countTo); at once under reduced motion.
 * Returns a stop, so a closed act leaves no frame loop behind.
 */
export function countTo(
  el: HTMLElement,
  from: bigint,
  to: bigint,
  ms: number,
): () => void {
  if (reducedMotion()) {
    el.textContent = formatNaira(to);
    return () => {};
  }
  let frame = 0;
  const t0 = performance.now();
  const span = Number(to - from);
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    // Whole naira while it moves; the exact figure at the end.
    const now = k >= 1 ? to : from + BigInt(Math.round((span * e) / 100) * 100);
    el.textContent = formatNaira(now);
    if (k < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/** Coins from one node to another (reference flyCoins, WAAPI), 95 ms apart. */
export function flyCoins(
  box: HTMLElement,
  from: HTMLElement,
  to: HTMLElement,
  done?: () => void,
  count: number = COINS,
) {
  const A = from.getBoundingClientRect();
  const B = to.getBoundingClientRect();
  const x0 = A.left + A.width / 2;
  const y0 = A.top + A.height / 2;
  const x1 = B.left + B.width / 2;
  const y1 = B.top + B.height / 2;
  let left = count;
  for (let i = 0; i < count; i += 1) {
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
 * the burst and the kaching; a failed one says so, with Try again and Get help, and only a failed
 * one shows the money going back to the balance (a reversed one doesn't: review I3). A native
 * modal dialog (review I8): focus stays inside, the page behind is inert, and on close focus goes
 * back through `returnFocus`.
 */
export function MoneyAct({
  beat,
  amountMinor,
  receiveMinor,
  beforeMinor,
  bank,
  lite,
  receiptEmailed = false,
  held = false,
  onClose,
  onRetry,
  returnFocus,
}: {
  beat: ActBeat;
  amountMinor: bigint;
  receiveMinor: bigint;
  beforeMinor: bigint;
  bank: string;
  lite: boolean;
  /** The receipt email goes to this account: the Landed line says it was sent. */
  receiptEmailed?: boolean;
  /**
   * The held act (reference holdAct, MOTION §4 "Held, then released"): it opens "On hold" with
   * nothing moving; when the real withdrawal is released, "Released", a short buzz, the balance
   * counts down and 10 coins move; then the normal landing on the real event.
   */
  held?: boolean;
  onClose: () => void;
  onRetry: () => void;
  /** Where focus goes when the act closes (the trigger, gone with the sheet). */
  returnFocus: () => void;
}) {
  const titleId = useId();
  // Hide balance: the balance before is the stand-in and never counted (G2 fix round 1). The
  // withdrawal's own amount is the one the person chose, so it stays, except in the held act, which
  // plays by itself for an earlier withdrawal: there every amount hides (G2 round 2).
  const hidden = useAmountsHidden();
  const hideAll = hidden && held;
  // Closed (gone from the page): H12 may follow (hints board).
  useEffect(() => hintMomentClosed, []);
  const words = actWords(beat, {
    amount: formatNaira(amountMinor),
    receive: formatNaira(receiveMinor),
    bank,
    receiptEmailed,
    held,
  });
  const box = useRef<HTMLDialogElement>(null);
  // The burst inside the dialog: the page's own canvas is under the top layer.
  const burstCanvas = useRef<HTMLCanvasElement>(null);
  const stops = useRef<(() => void)[]>([]);
  const inner = useRef<HTMLDivElement>(null);
  const src = useRef<HTMLDivElement>(null);
  const srcFigure = useRef<HTMLElement>(null);
  const mid = useRef<HTMLElement>(null);
  const dst = useRef<HTMLDivElement>(null);
  const dstFigure = useRef<HTMLElement>(null);
  const coins = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const back = useRef(returnFocus);
  useEffect(() => {
    back.current = returnFocus;
  });

  // On open: shown as a modal (the page behind inert), Done takes focus, and the balance starts
  // to leave. On close: focus goes back.
  useEffect(() => {
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
    done.current?.focus();
    // Held: nothing leaves until the check passes (the release effect below).
    const timer = window.setTimeout(() => {
      if (held) return;
      if (srcFigure.current)
        stops.current.push(
          countTo(
            srcFigure.current,
            beforeMinor,
            beforeMinor - amountMinor,
            COUNT_MS,
          ),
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
    const running = stops.current;
    return () => {
      window.clearTimeout(timer);
      for (const stop of running) stop();
      if (dialog?.open) dialog.close();
      back.current();
    };
    // Once per act: the figures are the request's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Held, then released: the balance leaves when the real withdrawal moves on, once.
  const released = useRef(false);
  useEffect(() => {
    if (!held || released.current) return;
    if (beat !== 'way' && beat !== 'landed') return;
    released.current = true;
    buzz([10, 30, 10]);
    if (srcFigure.current)
      stops.current.push(
        countTo(
          srcFigure.current,
          beforeMinor,
          beforeMinor - amountMinor,
          HELD_COUNT_MS,
        ),
      );
    if (
      !reducedMotion() &&
      !lite &&
      coins.current &&
      src.current &&
      mid.current
    )
      flyCoins(coins.current, src.current, mid.current, undefined, HELD_COINS);
  }, [held, beat, beforeMinor, amountMinor, lite]);

  // The endings, each once: what the real withdrawal says, never a timer.
  const ended = useRef<ActBeat | null>(null);
  useEffect(() => {
    if (ended.current) return;
    if (beat === 'landed' || beat === 'partial') {
      ended.current = beat;
      if (dstFigure.current)
        stops.current.push(
          countTo(
            dstFigure.current,
            BigInt(0),
            receiveMinor,
            held ? HELD_COUNT_MS : COUNT_MS,
          ),
        );
      // Partly sent: the part that went is shown arriving; no stamp, no burst, no kaching.
      if (beat === 'partial') {
        playSound('thud');
        return;
      }
      const land = () => {
        if (!reducedMotion() && !lite && burstCanvas.current)
          burst(burstCanvas.current);
        if (!reducedMotion() && inner.current) shake(inner.current);
        playSound('kaching');
        buzz([20, 50, 20, 50, 40]);
      };
      if (
        !reducedMotion() &&
        !lite &&
        coins.current &&
        mid.current &&
        dst.current
      )
        flyCoins(
          coins.current,
          mid.current,
          dst.current,
          land,
          held ? HELD_COINS : COINS,
        );
      else land();
    }
    if (beat === 'reversed') {
      ended.current = beat;
      playSound('thud');
    }
    // Only a failed withdrawal's money is released back to the balance (money-safety proofs).
    if (beat === 'failed') {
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
  }, [beat, receiveMinor, beforeMinor, lite, held]);

  const final = beat === 'failed' || beat === 'reversed' || beat === 'partial';
  const className = [
    'dpw-act',
    beat === 'landed' ? 'landed' : '',
    final ? 'dark' : '',
    beat === 'way' ? 'way' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <dialog
      ref={box}
      className={className}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape: closed through the page, so its state says so.
        event.preventDefault();
        onClose();
      }}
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
          {hideAll ? <AmountText text={words.title} /> : words.title}
        </h2>
        {hideAll ? (
          <div className="dpw-lbig dp-hidden">
            <span className="dp-sr sr-only">Amount hidden</span>
            <span className="dp-amt" aria-hidden="true">
              <span className="dpw-cur">₦</span>
              {HIDDEN_DIGITS}
            </span>
          </div>
        ) : (
          <div className="dpw-lbig">
            <span className="dpw-cur">₦</span>
            {formatNaira(amountMinor).replace(/^₦/, '')}
          </div>
        )}
        <div className="dpw-wire">
          <div className="dpw-node" ref={src}>
            <small>Your TipMe balance</small>
            {hidden ? (
              <b>
                <HiddenAmount />
              </b>
            ) : (
              <b ref={srcFigure}>{formatNaira(beforeMinor)}</b>
            )}
          </div>
          <i className="dpw-mid" ref={mid} aria-hidden="true" />
          <i className="dpw-runner" aria-hidden="true" />
          <div className="dpw-node dpw-slip dp-paper" ref={dst}>
            <small>{bank}</small>
            {hideAll ? (
              <b>
                <HiddenAmount />
              </b>
            ) : (
              <b ref={dstFigure}>{formatNaira(0)}</b>
            )}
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
          {hideAll ? (
            <AmountText text={words.say} />
          ) : (
            emphasise(words.say, [
              formatNaira(receiveMinor),
              bank,
              // The held act's "Released" line (reference: "It's <em>on its way</em>").
              ...(held ? ['on its way'] : []),
            ])
          )}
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
      <canvas ref={burstCanvas} className="dpw-burst" aria-hidden="true" />
    </dialog>
  );
}
