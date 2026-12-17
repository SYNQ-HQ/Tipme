'use client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

export type FillHoldState = 'idle' | 'filling' | 'full';

/**
 * The hold circle's press (reference wireCircle): a press shorter than `delayMs` is a tap; past it,
 * the fill runs for `ms`, writing `--h` (0 to 1) each frame and calling `onProgress`. Letting go
 * while it fills calls `onRelease` with how far it got; a tap calls `onTap`. Space or Enter held
 * does the same as a pointer (key repeats ignored). Nothing happens while `enabled` is false.
 */
export function useFillHold(o: {
  enabled: boolean;
  ms: number;
  delayMs: number;
  onProgress(p: number): void;
  onRelease(p: number): void;
  onTap(): void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const latest = useRef(o);
  useEffect(() => {
    latest.current = o;
  });
  const down = useRef(false);
  const timer = useRef(0);
  const frame = useRef(0);
  const progress = useRef(0);
  const phase = useRef<FillHoldState>('idle');
  const [state, setState] = useState<FillHoldState>('idle');
  const go = (next: FillHoldState) => {
    phase.current = next;
    setState(next);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const start = useCallback(() => {
    if (!latest.current.enabled || down.current) return;
    down.current = true;
    timer.current = window.setTimeout(() => {
      go('filling');
      progress.current = 0;
      const t0 = performance.now();
      const step = (now: number) => {
        if (phase.current !== 'filling') return;
        const p = Math.min(1, (now - t0) / latest.current.ms);
        progress.current = p;
        ref.current?.style.setProperty('--h', p.toFixed(3));
        latest.current.onProgress(p);
        if (p >= 1) {
          go('full');
          return;
        }
        frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    }, latest.current.delayMs);
  }, []);

  const end = useCallback(() => {
    if (!down.current) return;
    down.current = false;
    window.clearTimeout(timer.current);
    cancelAnimationFrame(frame.current);
    const was = phase.current;
    if (was === 'filling' || was === 'full') {
      go('idle');
      latest.current.onRelease(progress.current);
      return;
    }
    latest.current.onTap();
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    start();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) start();
  };
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    end();
  };

  return {
    ref,
    state,
    handlers: {
      onPointerDown,
      onPointerUp: end,
      onPointerLeave: end,
      onPointerCancel: end,
      onKeyDown,
      onKeyUp,
      // A long press must not open the phone's menu, and the press itself is the action.
      onContextMenu: (event: { preventDefault: () => void }) =>
        event.preventDefault(),
      onClick: (event: { preventDefault: () => void }) =>
        event.preventDefault(),
    },
  };
}
