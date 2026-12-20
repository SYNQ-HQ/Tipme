'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import { tipActWords } from '@/lib/money-moments';
import { buzz, reducedMotion, shake } from '../effects';
import { NavIcon } from '../nav-icons';
import { playSound } from '../sound-toggle';
import { burst } from './burst';
import { countTo, flyCoins } from './money-act';
import { hintMomentClosed } from '../hints';
import { AmountText, HiddenAmount, HIDDEN_DIGITS } from '../hidden-amount';

/** The reference's beat: coins leave 600ms after the act opens, and the balance counts 1.5s. */
const TIP_FLIGHT_AT_MS = 600;
const TIP_COUNT_MS = 1500;

/** The tip the act shows: from the tip's own read (its note only when it may be shown). */
export interface LandedTip {
  tipId: string;
  grossMinor: bigint;
  supporter: string | null;
  note: string | null;
  hideDetails: boolean;
  /** Home's balance before the tip, as it was on screen. */
  fromMinor: bigint;
}

/**
 * A tip arriving (MOTION §4 "Tip arriving"; reference tipAct 1174–1179): the money act's overlay,
 * purple, "A tip is landing", coins from the supporter's node into "Your TipMe balance", which
 * counts up to the balance Home has now read; then black, "You got tipped.", the note with the
 * name, the burst, the TIPPED stamp, the kaching and the shake. Opened only by a tip the API says
 * is paid (poster-home.tsx). Reduced motion shows the end at once; lite has no coins or burst.
 * With Hide balance on (`hidden`), the tip and the balance are the hidden stand-in: nothing counts
 * and no real figure is written (G2 fix round 1).
 */
export function TipAct({
  tip,
  toMinor,
  hidden = false,
  lite,
  onClose,
}: {
  tip: LandedTip;
  /** The balance Home reads now (it may arrive a moment after the act opens). */
  toMinor: bigint;
  hidden?: boolean;
  lite: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  // Closed (gone from the page): H12 may follow (hints board).
  useEffect(() => hintMomentClosed, []);
  const [landed, setLanded] = useState(() => reducedMotion());
  const words = tipActWords(landed, {
    supporter: tip.supporter,
    note: tip.note,
    hideDetails: tip.hideDetails,
  });
  const box = useRef<HTMLDialogElement>(null);
  const burstCanvas = useRef<HTMLCanvasElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const src = useRef<HTMLDivElement>(null);
  const dst = useRef<HTMLDivElement>(null);
  const dstFigure = useRef<HTMLElement>(null);
  const coins = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const to = useRef(toMinor);
  useEffect(() => {
    to.current = toMinor;
  });

  // Where focus was when the act opened: it goes back there on close.
  useEffect(() => {
    const before =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
    done.current?.focus();
    const stops: (() => void)[] = [];
    let open = true;
    const land = () => {
      if (!open) return;
      setLanded(true);
      if (!reducedMotion() && !lite && burstCanvas.current)
        burst(burstCanvas.current);
      if (!reducedMotion() && inner.current) shake(inner.current);
      playSound('kaching');
      buzz([20, 50, 20, 50, 40]);
    };
    const timer = window.setTimeout(
      () => {
        if (dstFigure.current)
          stops.push(
            countTo(dstFigure.current, tip.fromMinor, to.current, TIP_COUNT_MS),
          );
        if (
          !reducedMotion() &&
          !lite &&
          coins.current &&
          src.current &&
          dst.current
        )
          flyCoins(coins.current, src.current, dst.current, land);
        else land();
      },
      reducedMotion() ? 0 : TIP_FLIGHT_AT_MS,
    );
    return () => {
      open = false;
      window.clearTimeout(timer);
      for (const stop of stops) stop();
      if (dialog?.open) dialog.close();
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
    // Once per act: the figures are the tip's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A balance read that lands after the count: the slip shows it.
  useEffect(() => {
    if (landed && dstFigure.current)
      dstFigure.current.textContent = formatNaira(toMinor);
  }, [landed, toMinor]);

  const at = words.say.indexOf(words.em);
  return (
    // The money act's rules sit under .dpw (the Withdraw sheet the layout links): a wrapper with no
    // box of its own lends it here.
    <div className="dpw" style={{ display: 'contents' }}>
      <dialog
        ref={box}
        className={`dpw-act${landed ? ' landed' : ''}`}
        aria-labelledby={titleId}
        onCancel={(event) => {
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
            {words.title}
          </h2>
          {hidden ? (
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
              {formatNaira(tip.grossMinor).replace(/^₦/, '')}
            </div>
          )}
          <div className="dpw-wire">
            <div className="dpw-node" ref={src}>
              <small>{words.from}</small>
              <b>{hidden ? <HiddenAmount /> : formatNaira(tip.grossMinor)}</b>
            </div>
            <i className="dpw-mid" aria-hidden="true" />
            <div className="dpw-node dpw-slip dp-paper" ref={dst}>
              <small>Your TipMe balance</small>
              {/* Hidden, the figure has no ref: the count and the late read never write it. */}
              {hidden ? (
                <b>
                  <HiddenAmount />
                </b>
              ) : (
                <b ref={dstFigure}>{formatNaira(tip.fromMinor)}</b>
              )}
            </div>
          </div>
          {landed && (
            <div className="dpw-stampx" aria-hidden="true">
              {words.stamp}
            </div>
          )}
          <p className="dpw-lsay" aria-live="polite">
            {at === -1 ? (
              <AmountText text={words.say} />
            ) : (
              <>
                <AmountText text={words.say.slice(0, at)} />
                <em>
                  <AmountText text={words.em} />
                </em>
                <AmountText text={words.say.slice(at + words.em.length)} />
              </>
            )}
          </p>
          <div className="dpw-acts">
            <button
              ref={done}
              type="button"
              className="dp-pill dp-pill-white"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        </div>
        <div ref={coins} aria-hidden="true" />
        <canvas ref={burstCanvas} className="dpw-burst" aria-hidden="true" />
      </dialog>
    </div>
  );
}
