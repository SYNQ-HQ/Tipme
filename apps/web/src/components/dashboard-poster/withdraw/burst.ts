import { HEART_PATH } from '../lower/icons';

// The landing burst (MOTION §7; reference burst()): 70 pieces, a third of them hearts, thrown up
// from the middle of the screen and pulled down by gravity for 1.4 s. The caller skips it under
// reduced motion and in lite mode.

const COLOURS = ['#7A32F9', '#b58cff', '#0b0b0b', '#ffc46b', '#ffffff'];

export function burst(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = (canvas.width = innerWidth);
  const H = (canvas.height = innerHeight);
  const heart = new Path2D(HEART_PATH);
  const parts = Array.from({ length: 70 }, (_, i) => {
    const a = Math.random() * Math.PI * 2;
    const s = 4 + Math.random() * 9;
    return {
      x: W / 2,
      y: H * 0.45,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - 5,
      r: 4 + Math.random() * 7,
      c: COLOURS[i % 5] ?? '#fff',
      h: i % 3 === 0,
    };
  });
  const t0 = performance.now();
  const frame = (t: number) => {
    const k = (t - t0) / 1400;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.32;
      p.vx *= 0.99;
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.fillStyle = p.c;
      if (p.h) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(p.r / 16, p.r / 16);
        ctx.fill(heart);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r / 2, 0, 7);
        ctx.fill();
      }
    }
    if (k < 1) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, W, H);
  };
  requestAnimationFrame(frame);
}
