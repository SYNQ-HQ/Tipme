import type { Coin } from '@/lib/coin-pit';
import { refitCoins, spawnCoins, stepCoins } from '@/lib/coin-pit-physics';
import { drawCoins, fitCanvas } from './coin-pit-draw';

declare global {
  interface Window {
    /**
     * Test hook (e2e "pit: lite and reduced motion draw a still pile"): true while the pit's
     * animation loop runs, false when it is paused or stopped. Nothing else reads it.
     */
    __dpPitRunning?: boolean;
  }
}

/** The running pit: stop it, or flick the coin nearest the middle (H3's nudge). */
export type RunningPit = (() => void) & { hop: () => void };

/**
 * The live coin pit (MOTION §5), loaded only when the device is not lite and motion is not reduced,
 * once the pit scrolls into view. Coins fall in, can be grabbed and thrown, jump when the page
 * scrolls, and call `onHit` when they land or meet hard (the coin sound). The loop pauses while the
 * pit is off screen or the tab is hidden, and keeps its coins on a resize. Returns a stop function.
 */
export function startPit(
  canvas: HTMLCanvasElement,
  count: number,
  {
    onHit,
    onGrab,
  }: {
    onHit?: () => void;
    /** A coin was grabbed (H3's move). */
    onGrab?: () => void;
  } = {},
): RunningPit {
  let fit = fitCanvas(canvas);
  const coins: Coin[] = fit ? spawnCoins(count, fit.w, Math.random) : [];
  let drag: Coin | null = null;
  let mx = 0;
  let my = 0;
  let frame = 0;
  let onScreen = true;
  let lastScroll = window.scrollY;

  const running = () => frame !== 0;
  const tick = () => {
    frame = 0;
    if (!fit) return;
    const { hit } = stepCoins(coins, fit.w, fit.h, drag);
    if (hit) onHit?.();
    drawCoins(fit.ctx, coins, fit.w, fit.h);
    schedule();
  };
  const schedule = () => {
    if (!running() && onScreen && document.visibilityState === 'visible') {
      frame = requestAnimationFrame(tick);
      window.__dpPitRunning = true;
    } else if (!onScreen || document.visibilityState !== 'visible')
      window.__dpPitRunning = false;
  };
  const pause = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    window.__dpPitRunning = false;
  };

  const at = (event: PointerEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const down = (event: PointerEvent) => {
    const [x, y] = at(event);
    for (let i = coins.length - 1; i >= 0; i -= 1) {
      const c = coins[i] as Coin;
      if (Math.hypot(c.x - x, c.y - y) < c.r + 6) {
        drag = c;
        mx = x;
        my = y;
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Capture is a nicety: the drag still follows while the pointer stays on the canvas.
        }
        onHit?.();
        onGrab?.();
        event.preventDefault();
        break;
      }
    }
  };
  const move = (event: PointerEvent) => {
    if (!drag) return;
    const [x, y] = at(event);
    drag.vx = (x - mx) * 0.9;
    drag.vy = (y - my) * 0.9;
    mx = x;
    my = y;
    drag.x = x;
    drag.y = y;
  };
  const up = () => {
    drag = null;
  };
  // Scrolling makes the coins near the floor jump, more for a faster scroll.
  const scroll = () => {
    const dy = window.scrollY - lastScroll;
    lastScroll = window.scrollY;
    if (!fit || Math.abs(dy) < 2) return;
    const k = Math.min(9, Math.abs(dy) * 0.12);
    for (const c of coins)
      if (c.y > fit.h - c.r * 6) {
        c.vy -= k * Math.random();
        c.vx += (Math.random() - 0.5) * k;
      }
  };
  // Refit the canvas and keep the coins where they lay (a resize used to drop them in again).
  const resize = () => {
    fit = fitCanvas(canvas);
    if (fit) {
      refitCoins(coins, fit.w, fit.h);
      drawCoins(fit.ctx, coins, fit.w, fit.h);
    }
  };
  const visibility = () => {
    if (document.visibilityState === 'visible') schedule();
    else pause();
  };
  const observer = new IntersectionObserver((entries) => {
    onScreen = entries.some((entry) => entry.isIntersecting);
    if (onScreen) schedule();
    else pause();
  });

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  window.addEventListener('scroll', scroll, { passive: true });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', visibility);
  observer.observe(canvas);
  schedule();

  const stop = () => {
    pause();
    observer.disconnect();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    window.removeEventListener('scroll', scroll);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibility);
  };
  // H3's nudge (hints board): the coin nearest the middle hops up and lands, as if flicked.
  const hop = () => {
    if (!fit || !coins.length) return;
    const mid = fit.w / 2;
    const coin = coins.reduce((a, b) =>
      Math.abs(b.x - mid) < Math.abs(a.x - mid) ? b : a,
    );
    coin.vy = -11;
    coin.vx = (Math.random() - 0.5) * 2;
    schedule();
  };
  return Object.assign(stop, { hop });
}
