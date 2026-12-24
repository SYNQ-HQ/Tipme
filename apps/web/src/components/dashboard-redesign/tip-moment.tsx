'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { reducedMotion } from '@/components/dashboard-poster/effects';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { formatNaira } from '@/lib/demo-amount';
import { PILL_MS, type ArrivalWords } from '@/lib/tip-arrival';
import { Money } from './parts';

const IDLE = '/illustrations/tip-heart-idle.webp';
const SQUEEZE = '/illustrations/tip-heart-squeeze.webp';

// The board's beats: the heart lands and the amount counts, then who, then the note, then done.
const LANDS_MS = 790;
const COUNT_MS = 650;
const FROM_MS = 1350;
const NOTE_MS = 1750;
const END_MS = 2500;
/** The heart isn't waited for longer than this on a slow connection. */
const PICTURES_MS = 1500;

/** Both hearts ready to draw, so the drop never plays over an empty space. */
const pictures = () =>
  Promise.race([
    Promise.allSettled(
      [IDLE, SQUEEZE].map((src) => {
        const image = new Image();
        image.src = src;
        return image.decode();
      }),
    ),
    new Promise((resolve) => window.setTimeout(resolve, PICTURES_MS)),
  ]);

/** Counts up to `end`, easing out, one frame at a time. Returns its stop. */
export function countUp(
  from: bigint,
  end: bigint,
  ms: number,
  show: (minor: bigint) => void,
): () => void {
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const part = Math.min(1, Math.max(0, (now - start) / ms));
    const eased = 1 - (1 - part) ** 3;
    // Whole naira on the way; the last frame is the exact figure.
    const on =
      from +
      ((end - from) * BigInt(Math.round(eased * 10_000))) / BigInt(10_000);
    show(part < 1 ? on - (on % BigInt(100)) : end);
    if (part < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/** The figure, or the words when it isn't shown. */
function Sum({ minor }: { minor: bigint | null }) {
  if (minor === null) return 'You got tipped.';
  return <span className="money">{formatNaira(minor)}</span>;
}

/**
 * A tip arriving (approved on the review board, 24 Dec 2026): the one big moment. Lilac floods up,
 * the heart lands, the amount, then the name and the note. A tap anywhere finishes it early; it
 * never closes by itself. Reduced motion shows the end at once.
 */
export function TipMoment({
  words,
  addBank,
  onDone,
}: {
  words: ArrivalWords;
  /** The first tip, with nowhere to send it yet: the next step is the bank. */
  addBank: (() => void) | null;
  onDone: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const fromId = useId();
  // 0: falling, 1: landed, 2: who, 3: the note, 4: everything.
  const [beat, setBeat] = useState(() => (reducedMotion() ? 4 : 0));
  const [shown, setShown] = useState(BigInt(0));
  const stop = useRef<() => void>(() => undefined);
  const { minor } = words;

  useEffect(() => {
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
    if (reducedMotion()) {
      main.current?.focus({ preventScroll: true });
      return () => dialog?.close();
    }
    dialog?.focus({ preventScroll: true });
    let gone = false;
    const timers: number[] = [];
    let stopCount = () => undefined as void;
    stop.current = () => {
      gone = true;
      timers.forEach((timer) => window.clearTimeout(timer));
      stopCount();
    };
    void pictures().then(() => {
      if (gone) return;
      dialog?.setAttribute('data-falls', '');
      const at = (ms: number, run: () => void) =>
        timers.push(window.setTimeout(run, ms));
      at(LANDS_MS, () => {
        setBeat(1);
        if (minor !== null)
          stopCount = countUp(BigInt(0), minor, COUNT_MS, setShown);
      });
      at(FROM_MS, () => setBeat(2));
      at(NOTE_MS, () => setBeat(3));
      at(END_MS, () => setBeat(4));
    });
    return () => {
      stop.current();
      if (dialog?.open) dialog.close();
    };
    // Once per moment: its words don't change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => {
    stop.current();
    setBeat(4);
  };
  useEffect(() => {
    if (beat === 4) main.current?.focus({ preventScroll: true });
  }, [beat]);

  const long = minor !== null && formatNaira(minor).length > 8;
  const up = (from: number) => `dr-up${beat >= from ? ' dr-up--in' : ''}`;
  return (
    <dialog
      ref={box}
      tabIndex={-1}
      className="dr-moment"
      data-testid="tip-moment"
      data-ended={beat === 4 || undefined}
      aria-label={
        minor === null ? 'You got tipped.' : `You got ${formatNaira(minor)}`
      }
      aria-describedby={words.from ? fromId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onDone();
      }}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest('button')) finish();
      }}
    >
      <div
        className="dr-moment__heart"
        data-face={beat === 0 ? 'idle' : 'squeeze'}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={IDLE} alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={SQUEEZE} alt="" />
      </div>
      <p
        className={`dr-moment__sum ${minor === null ? 'dr-moment__sum--words' : ''} ${long ? 'dr-moment__sum--long' : ''} ${up(1)}`}
      >
        <Sum minor={minor === null || beat === 4 ? minor : shown} />
      </p>
      {words.from && (
        <p id={fromId} className={`dr-moment__from ${up(2)}`}>
          {words.from}
        </p>
      )}
      {words.note && (
        <p className={`dr-moment__note ${up(3)}`}>
          {words.note}
          {words.noteFrom && <small>{words.noteFrom}</small>}
        </p>
      )}
      <div className={`dr-moment__acts ${up(4)}`} inert={beat < 4}>
        <button
          ref={main}
          type="button"
          className="dr-btn dr-btn--black"
          onClick={addBank ?? onDone}
        >
          {addBank ? 'Add my bank' : 'Done'}
        </button>
        {addBank && (
          <button
            type="button"
            className="dr-btn dr-btn--white"
            onClick={onDone}
          >
            Later
          </button>
        )}
      </div>
    </dialog>
  );
}

/**
 * A tip while the person is busy: one line at the top (the bottom corner on a computer) that leaves
 * by itself, unless a pointer or the focus is on it. It never takes focus.
 */
export function TipLine({
  words,
  onSee,
  onGone,
}: {
  words: { who: string | null; rest: string; minor: bigint | null };
  /** Plays the full moment; null over an open sheet. */
  onSee: (() => void) | null;
  /** True when the person closed it; false when its time was up. */
  onGone: (closed: boolean) => void;
}) {
  const [held, setHeld] = useState(false);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => gone.current(false), PILL_MS);
    return () => window.clearTimeout(timer);
  }, [held, words]);
  return (
    <div
      className="dr-line"
      data-testid="tip-line"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={SQUEEZE} alt="" width={38} height={38} />
      <span>
        {words.who && (
          <b className={words.who.length > 16 ? 'dr-line__long' : undefined}>
            {words.who}{' '}
          </b>
        )}
        {words.rest}
        {words.minor !== null && (
          <>
            {' '}
            <Money minor={words.minor} />
          </>
        )}
      </span>
      {onSee && (
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={onSee}
        >
          See it
        </button>
      )}
      <button
        type="button"
        className="dr-line__close"
        aria-label="Close"
        onClick={() => onGone(true)}
      >
        <NavIcon name="x" />
      </button>
    </div>
  );
}
