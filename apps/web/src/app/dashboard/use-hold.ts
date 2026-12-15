'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

/** How long the balance is held to go to Withdraw (plan 2026-12-12-dashboard-poster-home). */
export const HOLD_MS = 900;

/** How far a hold that started at `startedAt` has filled by `now`, from 0 to 1. */
export function holdProgress(
  startedAt: number,
  now: number,
  ms = HOLD_MS,
): number {
  if (now <= startedAt) return 0;
  return Math.min(1, (now - startedAt) / ms);
}

/** How far the pointer may move before a hold becomes a scroll or a drag and is dropped. */
export const HOLD_SLOP_PX = 10;

/** Whether a pointer that went down at `from` and is now at `to` has moved off the hold. */
export function movedOffHold(
  from: { x: number; y: number },
  to: { x: number; y: number },
  slop = HOLD_SLOP_PX,
): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > slop;
}

/**
 * What Enter or Space does: `instant` (Home) finishes at once; `hold` (Withdraw's hold bar) starts
 * the same fill as a pointer, and letting go of the key before it is full cancels it. A key repeat
 * does nothing in either.
 */
export function holdKeyAction(
  key: string,
  repeat: boolean,
  mode: 'instant' | 'hold',
): 'done' | 'start' | null {
  if (repeat || (key !== 'Enter' && key !== ' ')) return null;
  return mode === 'instant' ? 'done' : 'start';
}

/**
 * Press and hold an element for 0.9 s to call `onDone`. Letting go, or the pointer leaving, before
 * then cancels it, and so does moving it more than 10 px (the page scrolling fires pointercancel,
 * since the element lets the page pan up and down). Enter or Space calls `onDone` at once. The fill is written to the element's
 * `--h` (0 to 1) each frame, so the page doesn't re-render while it fills; `holding` is true while
 * a hold is under way. Nothing happens while `enabled` is false.
 */
export function useHold(
  onDone: () => void,
  enabled: boolean,
  options: { ms?: number; keys?: 'instant' | 'hold' } = {},
) {
  const ms = options.ms ?? HOLD_MS;
  const keys = options.keys ?? 'instant';
  const target = useRef<HTMLElement | null>(null);
  const frame = useRef(0);
  const done = useRef(onDone);
  const allowed = useRef(enabled);
  const downAt = useRef({ x: 0, y: 0 });
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    done.current = onDone;
    allowed.current = enabled;
  });

  const paint = (value: number) =>
    target.current?.style.setProperty('--h', String(value));

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    target.current?.style.setProperty('--h', '0');
    setHolding(false);
  }, []);

  // A hold under way stops when the page goes.
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // ...and when the window loses focus or is hidden mid-hold: the key or pointer let go elsewhere
  // never reaches the element, so the hold is dropped rather than left to finish (review M1).
  useEffect(() => {
    if (!holding) return;
    const drop = () => {
      if (frame.current) stop();
    };
    const hidden = () => {
      if (document.hidden) drop();
    };
    window.addEventListener('blur', drop);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', drop);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [holding, stop]);

  const attach = useCallback((node: HTMLElement | null) => {
    target.current = node;
  }, []);

  const begin = () => {
    setHolding(true);
    const startedAt = performance.now();
    const tick = (now: number) => {
      // Holding stopped being allowed mid-hold (the quote changed): the hold is dropped.
      if (!allowed.current) {
        stop();
        return;
      }
      const progress = holdProgress(startedAt, now, ms);
      paint(progress);
      if (progress >= 1) {
        stop();
        done.current();
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0 || frame.current) return;
    event.preventDefault();
    downAt.current = { x: event.clientX, y: event.clientY };
    begin();
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!frame.current) return;
    if (movedOffHold(downAt.current, { x: event.clientX, y: event.clientY }))
      stop();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!enabled) return;
    // Home (instant): a repeat is left alone, as before. A held key: its repeats are swallowed.
    if (keys === 'instant' && event.repeat) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    const action = holdKeyAction(event.key, event.repeat, keys);
    if (action === 'done') done.current();
    if (action === 'start' && !frame.current) begin();
  };

  // A held key let go before the hold is full cancels it (keys: 'hold' only).
  const onKeyUp = (event: KeyboardEvent<HTMLElement>) => {
    if (keys !== 'hold') return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (frame.current) stop();
  };

  return {
    attach,
    holding: enabled && holding,
    handlers: enabled
      ? {
          onPointerDown,
          onPointerMove,
          onPointerUp: stop,
          onPointerLeave: stop,
          onPointerCancel: stop,
          onKeyDown,
          ...(keys === 'hold' ? { onKeyUp, onBlur: stop } : {}),
          // A long press must not open the phone's menu over the number.
          onContextMenu: (event: { preventDefault: () => void }) =>
            event.preventDefault(),
        }
      : {},
  };
}
