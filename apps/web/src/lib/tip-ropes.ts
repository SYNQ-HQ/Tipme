// The poster Tips' ropes, as pure functions (plan 2026-12-13-dashboard-tips-fidelity, Task 5). A port
// of the reference's drawRopes() and swing loop (every-screen.html 1380–1460), with the same
// constants. Relative imports only: node --test reads this file.

/** The reference's hash: a number from 0 up to 1 for card `i` and purpose `k`. */
export function rr(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Cards in a rope row: two on a phone, else three to five by width. */
export function ropeColumns(width: number): number {
  return width < 620 ? 2 : Math.max(3, Math.min(5, Math.floor(width / 270)));
}

/** How far below the rope a card's top hangs, and the pivot's height above it. */
export const GRIP = 28;
/** The rope runs this far outside the row at each end. */
const OFF = 60;

export interface RopeCard {
  /** The card's centre across the row, in px from the row's left edge. */
  x: number;
  w: number;
  h: number;
  /** The card's index in the whole list (its place in the hash). */
  i: number;
}

export interface RopeCardLayout {
  /** The card's margin-top: its clip's height on the rope plus GRIP. */
  top: number;
  /** The card's resting lean in degrees, from the rope's slope. */
  lean: number;
  /** The pendulum's length. */
  len: number;
  g: number;
  ph: number;
  /** The clip's height on the rope. */
  y: number;
  /** How far the weight drags the rope down at this card, before the anchors' tilt. */
  sag: number;
}

const strokes = (d: string) =>
  `<path d="${d}" fill="none" stroke="#5b4526" stroke-width="5.5" stroke-linecap="round"/>` +
  `<path d="${d}" fill="none" stroke="#c9a26b" stroke-width="3.6"/>` +
  `<path d="${d}" fill="none" stroke="#8a6a3e" stroke-width="3.6" stroke-dasharray="2 5"/>`;

const f1 = (n: number) => n.toFixed(1);

/**
 * One rope row. The rope is fixed at two anchors off screen and each card is a weight on it, so its
 * shape is the funicular curve for those weights: nearly straight between clips, bending at each
 * clip, lower under heavier cards. `path` is the rope behind the cards (SVG markup); `front` is the
 * short piece of rope and the wire handle in front of each clip, so the rope reads as threaded
 * through.
 */
export function layoutRow(
  cards: RopeCard[],
  rowWidth: number,
  rowIndex: number,
  phone: boolean,
): {
  path: string;
  front: string;
  cards: RopeCardLayout[];
  marginTop: number;
} {
  const L = rowWidth + OFF * 2;
  // Bigger cards are heavier.
  const P = cards.map((c) => ({
    x: c.x + OFF,
    w: (c.w * c.h) / 10000,
    i: c.i,
    y: 0,
    sag: 0,
  }));
  // Anchors at slightly different heights, and a tension that differs per rope.
  const yL = 10 + rr(rowIndex, 9) * (phone ? 18 : 34);
  const yR = 10 + rr(rowIndex, 10) * (phone ? 18 : 34);
  const RA = P.reduce((s, p) => s + (p.w * (L - p.x)) / L, 0);
  const M = (x: number) =>
    RA * x - P.reduce((s, p) => s + (p.x < x ? p.w * (x - p.x) : 0), 0);
  const maxM = Math.max(...P.map((p) => M(p.x)));
  const sagMax = (phone ? 22 : 40) * (0.75 + rr(rowIndex, 11) * 0.6);
  const H = maxM / sagMax;
  for (const p of P) {
    p.sag = M(p.x) / H;
    p.y = yL + ((yR - yL) * p.x) / L + p.sag;
  }
  // The rope: anchor, each clip, anchor, with a little sag of its own between clips.
  const pts: [number, number][] = [
    [0, yL],
    ...P.map((p): [number, number] => [p.x, p.y]),
    [L, yR],
  ];
  let d = `M0 ${f1(yL)}`;
  for (let k = 1; k < pts.length; k += 1) {
    const a = pts[k - 1] as [number, number];
    const b = pts[k] as [number, number];
    const own = (b[0] - a[0]) * 0.018;
    d += ` Q${f1((a[0] + b[0]) / 2)} ${f1((a[1] + b[1]) / 2 + own)} ${f1(b[0])} ${f1(b[1])}`;
  }
  let front = '';
  const out = P.map((p, k): RopeCardLayout => {
    const prev = pts[k] as [number, number];
    const next = pts[k + 2] as [number, number];
    const sl = (p.y - prev[1]) / (p.x - prev[0]);
    const sr = (next[1] - p.y) / (next[0] - p.x);
    front += strokes(
      `M${f1(p.x - 9)} ${f1(p.y - 9 * sl)} L${f1(p.x)} ${f1(p.y)} L${f1(p.x + 9)} ${f1(p.y + 9 * sr)}`,
    );
    const wire =
      `M${f1(p.x - 12)} ${f1(p.y + 15)} L${f1(p.x - 10)} ${f1(p.y - 3)} Q${f1(p.x - 10)} ${f1(p.y - 7)} ${f1(p.x - 6)} ${f1(p.y - 7)}` +
      ` L${f1(p.x + 6)} ${f1(p.y - 7)} Q${f1(p.x + 10)} ${f1(p.y - 7)} ${f1(p.x + 10)} ${f1(p.y - 3)} L${f1(p.x + 12)} ${f1(p.y + 15)}`;
    front +=
      `<path d="${wire}" fill="none" stroke="#3a3a3f" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="${wire}" fill="none" stroke="#e9e9ee" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    // The card hangs from the rope and leans a little with it.
    const lean =
      ((Math.atan((sl + sr) / 2) * 180) / Math.PI) * 0.5 +
      (rr(p.i, 3) - 0.5) * 1.6;
    const c = cards[k] as RopeCard;
    return {
      top: Number((p.y + GRIP).toFixed(1)),
      lean: Number(lean.toFixed(2)),
      len: 60 + c.h / 2,
      g: 0.8 + rr(p.i, 12) * 0.4,
      ph: rr(p.i, 13) * 6.28,
      y: p.y,
      sag: p.sag,
    };
  });
  return {
    path: strokes(d),
    front,
    cards: out,
    marginTop: rowIndex
      ? -Math.round((phone ? 14 : 30) + rr(rowIndex, 2) * (phone ? 26 : 46))
      : 0,
  };
}

/** One card as a damped pendulum (a longer card swings slower). */
export interface SwingState {
  /** Angle and angular speed, in degrees. */
  a: number;
  v: number;
  len: number;
  g: number;
  ph: number;
  held?: boolean;
}

/**
 * One frame of the swing: `dt` seconds (at most .034), `t` the frame's time in ms, `scrollV` the
 * smoothed scroll speed in px/s. A steady pull from the scroll and a breeze, two substeps, ±70°.
 */
export function stepSwing(
  s: SwingState[],
  dt: number,
  t: number,
  scrollV: number,
): void {
  const sub = dt / 2;
  for (const c of s) {
    const k = (9.8 * 180) / c.len;
    const damping = 2 * 0.55 * Math.sqrt(k);
    const breeze = k * 0.5 * Math.sin((t / 1000) * 0.55 + c.ph);
    const pull = scrollV * 0.05 * c.g;
    if (!c.held)
      for (let n = 0; n < 2; n += 1) {
        c.v += (-k * c.a - damping * 0.45 * c.v + pull + breeze) * sub;
        c.a += c.v * sub;
      }
    else c.v = 0;
    if (c.a > 70) {
      c.a = 70;
      c.v = Math.min(0, c.v);
    } else if (c.a < -70) {
      c.a = -70;
      c.v = Math.max(0, c.v);
    }
  }
}

/** The scroll speed, low-passed so a single wheel tick doesn't jump the cards. */
export function smoothScroll(prev: number, inst: number, dt: number): number {
  const next = prev + (inst - prev) * Math.min(1, dt * 7);
  return Math.abs(next) < 0.5 ? 0 : next;
}

/** A pointer moving across a card pushes it (the reference's pointermove, at most 20px). */
export function nudge(s: SwingState, movementX: number): void {
  s.v += Math.max(-20, Math.min(20, movementX)) * 0.25;
}

/** A card under a mouse or pen press (the reference's drag, guards-off.html 1893–1897). */
export interface SwingGrab {
  x0: number;
  lastX: number;
  base: number;
  moved: boolean;
  /** The pointer's last speed, in degrees per second: what the card keeps on release. */
  dv: number;
}

/** Pressed at `x`: the card's angle now is where the drag starts from. */
export function grabSwing(s: SwingState, x: number): SwingGrab {
  return { x0: x, lastX: x, base: s.a, moved: false, dv: 0 };
}

/** The pointer at `x`: past 6px the card follows it (dx × 0.3°, ±65°) and is held still. */
export function dragSwing(s: SwingState, grab: SwingGrab, x: number): void {
  const dx = x - grab.x0;
  if (Math.abs(dx) > 6) {
    grab.moved = true;
    s.held = true;
  }
  if (!s.held) return;
  s.a = Math.max(-65, Math.min(65, grab.base + dx * 0.3));
  grab.dv = (x - grab.lastX) * 22;
  grab.lastX = x;
}

/** Let go: a dragged card swings on at the pointer's last speed (true: suppress the click). */
export function releaseSwing(s: SwingState, grab: SwingGrab): boolean {
  if (!s.held) return false;
  s.held = false;
  s.v = grab.dv;
  return grab.moved;
}
