// Pure geometry and physics for the final CTA's throwable coins (the prototype's orbs). A coin is
// positioned by its top-left corner (x, y) and is a circle of diameter 2r. Everything the browser
// does (pointer, rAF, DOM) lives in components/landing/final-fx.tsx, apart from keepCoinSpot.

export interface CoinBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  held: boolean;
}

export interface CoinBox {
  w: number;
  h: number;
  r: number;
}

const PHONE_MAX = 600;
const FRAME_MS = 1000 / 60;
const FRICTION = 0.965;
const BOUNCE = 0.75;
/** Phones: the prototype's vertical insets are percentages of the box; keep them corner-small. */
const PHONE_MAX_INSET_Y = 56;

/** The coin's diameter: 62px on phones, else clamp(70px, 10vw, 140px) (the prototype's `.orb`). */
export function coinSize(w: number): number {
  return w <= PHONE_MAX ? 62 : Math.min(140, Math.max(70, w * 0.1));
}

/**
 * Where the five coins rest before anyone grabs them, as top-left positions inside a w x h box.
 * Wide: the prototype's spots (left 7% top 16%; right 9% top 22%; right 16% bottom 12%; left 14%
 * bottom 10%), then the ₿ coin at right 4% bottom 4% (the open corner past the € coin, clear
 * of the caption at every width). Up to 600px wide: the four corners (the prototype's phone rules) and the ₿ coin at the
 * top centre, in the padding over the heading, so no coin sits on the heading or the button.
 */
export function coinHomes(w: number, h: number): { x: number; y: number }[] {
  const s = coinSize(w);
  if (w <= PHONE_MAX) {
    const inset = (pct: number) => Math.min(h * pct, PHONE_MAX_INSET_Y);
    return [
      { x: w * 0.06, y: inset(0.05) },
      { x: w - w * 0.08 - s, y: inset(0.07) },
      { x: w - w * 0.12 - s, y: h - inset(0.05) - s },
      { x: w * 0.1, y: h - inset(0.07) - s },
      { x: w / 2 - s / 2, y: inset(0.09) },
    ];
  }
  return [
    { x: w * 0.07, y: h * 0.16 },
    { x: w - w * 0.09 - s, y: h * 0.22 },
    { x: w - w * 0.16 - s, y: h - h * 0.12 - s },
    { x: w * 0.14, y: h - h * 0.1 - s },
    { x: w - w * 0.04 - s, y: h - h * 0.04 - s },
  ];
}

/**
 * One physics step of dt milliseconds (the prototype ran one step per 60 Hz frame): a free coin
 * drifts and slows (x0.965 per frame); a held coin stays where the pointer put it. Each wall
 * bounces the coin back at 75% speed and keeps it inside the box.
 */
export function stepCoin(o: CoinBody, box: CoinBox, dt: number): CoinBody {
  const f = Math.max(0, dt) / FRAME_MS;
  let { x, y, vx, vy } = o;
  if (!o.held) {
    x += vx * f;
    y += vy * f;
    const k = Math.pow(FRICTION, f);
    vx *= k;
    vy *= k;
  }
  const maxX = Math.max(0, box.w - 2 * box.r);
  const maxY = Math.max(0, box.h - 2 * box.r);
  if (x < 0) {
    x = 0;
    vx = Math.abs(vx) * BOUNCE;
  }
  if (x > maxX) {
    x = maxX;
    vx = -Math.abs(vx) * BOUNCE;
  }
  if (y < 0) {
    y = 0;
    vy = Math.abs(vy) * BOUNCE;
  }
  if (y > maxY) {
    y = maxY;
    vy = -Math.abs(vy) * BOUNCE;
  }
  return { x, y, vx, vy, held: o.held };
}

/**
 * Two coins of radius ra and rb that overlap are pushed apart (a held coin does not move) and
 * lose the speed they were closing at, like the prototype. Changes a and b in place.
 */
export function separateCoins(
  a: CoinBody,
  b: CoinBody,
  ra: number,
  rb: number,
): void {
  const dx = b.x + rb - (a.x + ra);
  const dy = b.y + rb - (a.y + ra);
  const d = Math.hypot(dx, dy) || 1;
  const min = ra + rb;
  if (d >= min) return;
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  if (!a.held) {
    a.x -= nx * push;
    a.y -= ny * push;
  }
  if (!b.held) {
    b.x += nx * push;
    b.y += ny * push;
  }
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    if (!a.held) {
      a.vx += rel * nx * 0.9;
      a.vy += rel * ny * 0.9;
    }
    if (!b.held) {
      b.vx -= rel * nx * 0.9;
      b.vy -= rel * ny * 0.9;
    }
  }
}

/** The parts of a coin's element that throwing changes (an HTMLElement fits). */
export interface CoinEl {
  style: Record<'left' | 'top' | 'right' | 'bottom' | 'translate', string>;
  classList: { remove(...c: string[]): void };
  getAttribute(n: string): string | null;
  setAttribute(n: string, v: string): void;
  removeAttribute(n: string): void;
}

/**
 * Notes where a coin rests now (its inline spot, its parallax strength) and returns what puts it
 * back: not free, held or popping, on that spot, with that parallax. The final CTA's cleanup runs
 * it, so a page Next shows again after a hide starts with the coins in their CSS spots.
 */
export function keepCoinSpot(el: CoinEl): () => void {
  const { left, top, right, bottom, translate } = el.style;
  const par = el.getAttribute('data-par');
  return () => {
    el.classList.remove('free', 'held', 'pop');
    Object.assign(el.style, { left, top, right, bottom, translate });
    if (par === null) el.removeAttribute('data-par');
    else el.setAttribute('data-par', par);
  };
}
