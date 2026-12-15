import type { Coin } from '@/lib/coin-pit';

/**
 * Sizes a canvas to its box at the screen's density (at most 2×) and gives its context, drawing in
 * CSS pixels. Null when the canvas has no 2D context.
 */
export function fitCanvas(
  canvas: HTMLCanvasElement,
): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/** Draws every coin in view as the reference does: a lilac-to-violet disc, or a white one. */
export function drawCoins(
  ctx: CanvasRenderingContext2D,
  coins: readonly Coin[],
  w: number,
  h: number,
) {
  ctx.clearRect(0, 0, w, h);
  for (const q of coins) {
    if (q.y < -q.r * 2 || q.y > h + q.r * 2) continue;
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate(q.a);
    const g = ctx.createRadialGradient(
      -q.r * 0.3,
      -q.r * 0.35,
      q.r * 0.1,
      0,
      0,
      q.r,
    );
    if (q.k) {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#e8e5df');
      g.addColorStop(1, '#a8a5a0');
    } else {
      g.addColorStop(0, '#d6c2ff');
      g.addColorStop(0.5, '#7A32F9');
      g.addColorStop(1, '#3d1296');
    }
    ctx.beginPath();
    ctx.arc(0, 0, q.r, 0, 6.2832);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, q.r * 0.72, 0, 6.2832);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = q.k ? 'rgba(11,11,11,.3)' : 'rgba(255,255,255,.45)';
    ctx.stroke();
    ctx.fillStyle = q.k ? '#0b0b0b' : '#fff';
    ctx.font = `800 ${Math.round(q.r * 0.95)}px Manrope, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(q.s, 0, q.r * 0.06);
    ctx.restore();
  }
}
