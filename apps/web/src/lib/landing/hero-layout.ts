// Where the 3D hero's objects sit, and how far back the camera stands so that every one of them
// is always whole and on its own. Pure maths (no three.js), so the guarantees are unit-tested.
//
// Each object turns only about its own centre (bob, sway, taps and drags), so wherever it is in
// its motion it stays inside a sphere of radius r about its home, moved up and down by BOB. On
// the screen that is a "print": a vertical capsule (the projected sphere at the bottom and at the
// top of the bob, joined). The camera is fitted so every print stays inside the canvas's left and
// right edges; the spots are chosen so no two prints ever touch (no object hides another).

/** The camera's vertical field of view, in degrees (the prototype's). */
export const FOV_DEG = 32;
/** How far an object bobs up and down from its home, in world units. */
export const BOB = 0.22;
/** The prototype's vertical framing: half the frame's height at z = 0, in world units. */
export const FRAME_H = 4.5;
/** The prototype's narrowest horizontal framing: half the frame's width at z = 0. */
export const FRAME_W = 4.7;

export type HeroKind =
  | 'heart'
  | 'coin'
  | 'qr'
  | 'lock'
  | 'bell'
  | 'coinLight'
  | 'coinDark'
  | 'coinThird';

export interface HeroSpot {
  kind: HeroKind;
  x: number;
  y: number;
  z: number;
  /** Scale. */
  s: number;
  /** Resting tilt (Euler x, y, z). */
  tilt: [number, number, number];
  /** Bob and sway speed. */
  speed: number;
}

/**
 * The prototype's composition, with the small coins and the QR block moved just far enough that
 * nothing passes behind anything else (the prototype let the $ coin go behind the heart and the €
 * coin behind the QR block).
 */
export const SPOTS: readonly HeroSpot[] = [
  {
    kind: 'heart',
    x: -0.25,
    y: 1.25,
    z: 0,
    s: 0.82,
    tilt: [0.1, -0.35, 0.12],
    speed: 0.5,
  },
  {
    kind: 'coin',
    x: 2.95,
    y: 2.6,
    z: -1,
    s: 0.8,
    tilt: [0.2, 0.6, 0.1],
    speed: 0.8,
  },
  {
    kind: 'qr',
    x: 2.4,
    y: -1.55,
    z: 0.8,
    s: 0.85,
    tilt: [-0.15, -0.5, -0.12],
    speed: 0.4,
  },
  {
    kind: 'lock',
    x: -2.6,
    y: -1.45,
    z: 0,
    s: 0.8,
    tilt: [0.1, 0.45, -0.1],
    speed: 0.6,
  },
  {
    kind: 'bell',
    x: 0,
    y: -2.9,
    z: 1.2,
    s: 0.72,
    tilt: [0.25, 0, 0.08],
    speed: 0.7,
  },
  {
    kind: 'coinLight',
    x: -3.1,
    y: 2.9,
    z: -2,
    s: 0.5,
    tilt: [0.4, -0.7, 0.2],
    speed: 1.1,
  },
  {
    kind: 'coinDark',
    x: 4.35,
    y: 0.7,
    z: -3,
    s: 0.45,
    tilt: [-0.3, 0.9, 0],
    speed: 0.9,
  },
  {
    kind: 'coinThird',
    x: -3.85,
    y: 1.0,
    z: -2.5,
    s: 0.42,
    tilt: [0.2, 0.5, -0.2],
    speed: 1.0,
  },
];

/**
 * Each object's reach at scale 1: the farthest point of its geometry from its own centre (the
 * point it turns about), measured from the scene's builders. The scene measures again at run
 * time and uses the larger, so a change to a builder can only make the fit more careful.
 */
export const REACH: Record<HeroKind, number> = {
  heart: 2.29,
  coin: 1.26,
  qr: 1.47,
  lock: 1.55,
  bell: 1.53,
  coinLight: 1.26,
  coinDark: 1.26,
  coinThird: 1.26,
};

/** An object as the layout sees it: its home and the radius it never leaves (scale included). */
export interface Body {
  kind: HeroKind;
  x: number;
  y: number;
  z: number;
  r: number;
}

/** A circle on the image plane (focal length 1: x and y are tangents of the view angle). */
export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** A body's print: the capsule from circle a (bob low) to circle b (bob high). */
export interface Print {
  kind: HeroKind;
  a: Circle;
  b: Circle;
}

/** Half the vertical field of view's tangent: the frame's half-height on the image plane. */
export const TAN = Math.tan(((FOV_DEG / 2) * Math.PI) / 180);

/**
 * The exact circle that holds a sphere's image (it is an ellipse, stretched away from the centre
 * of view; this circle has the ellipse's long axis as its diameter). Camera at (0, 0, camZ),
 * looking down -z.
 */
export function sphereImage(
  x: number,
  y: number,
  z: number,
  r: number,
  camZ: number,
): Circle {
  const d = camZ - z;
  const off = Math.hypot(x, y);
  const dist = Math.hypot(off, d);
  const a = Math.asin(Math.min(r / dist, 0.999));
  const t = Math.atan2(off, d);
  const far = Math.tan(Math.min(t + a, Math.PI / 2 - 1e-6));
  const near = Math.tan(t - a);
  const mid = (far + near) / 2;
  return {
    x: off ? (x / off) * mid : 0,
    y: off ? (y / off) * mid : 0,
    r: (far - near) / 2,
  };
}

export function printOf(b: Body, camZ: number): Print {
  return {
    kind: b.kind,
    a: sphereImage(b.x, b.y - BOB, b.z, b.r, camZ),
    b: sphereImage(b.x, b.y + BOB, b.z, b.r, camZ),
  };
}

/** How far a print reaches left or right of the centre of view, on the image plane. */
export function printReachX(p: Print): number {
  return Math.max(Math.abs(p.a.x) + p.a.r, Math.abs(p.b.x) + p.b.r);
}

/**
 * The camera distance for a canvas of this aspect (width / height): the prototype's framing
 * (FRAME_H high, at least FRAME_W wide), moved back only if a print would otherwise come within
 * `marginX` (a fraction of the half-width) of the left or right edge.
 */
export function fitCamera(
  bodies: readonly Body[],
  aspect: number,
  marginX = 0.04,
): number {
  const half = TAN * aspect * (1 - marginX);
  const fits = (z: number) =>
    bodies.every((b) => printReachX(printOf(b, z)) <= half);
  let lo = Math.max(FRAME_H / TAN, FRAME_W / (TAN * aspect));
  if (fits(lo)) return lo;
  let hi = lo * 2;
  while (!fits(hi) && hi < 1e4) hi *= 2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function segPointDist(px: number, py: number, a: Circle, b: Circle): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len
    ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len))
    : 0;
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function segsCross(p: Print, q: Print): boolean {
  const o = (a: Circle, b: Circle, c: Circle) =>
    Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return (
    o(p.a, p.b, q.a) * o(p.a, p.b, q.b) < 0 &&
    o(q.a, q.b, p.a) * o(q.a, q.b, p.b) < 0
  );
}

/** The clear space between two prints on the image plane (negative: they overlap). */
export function printGap(p: Print, q: Print): number {
  const r = Math.max(p.a.r, p.b.r) + Math.max(q.a.r, q.b.r);
  if (segsCross(p, q)) return -r;
  const d = Math.min(
    segPointDist(p.a.x, p.a.y, q.a, q.b),
    segPointDist(p.b.x, p.b.y, q.a, q.b),
    segPointDist(q.a.x, q.a.y, p.a, p.b),
    segPointDist(q.b.x, q.b.y, p.a, p.b),
  );
  return d - r;
}

/** The layout's bodies: each spot with its reach (the larger of `measured` and REACH) times its scale. */
export function bodiesFor(
  measured: Partial<Record<HeroKind, number>> = {},
): Body[] {
  return SPOTS.map((s) => ({
    kind: s.kind,
    x: s.x,
    y: s.y,
    z: s.z,
    r: Math.max(REACH[s.kind], measured[s.kind] ?? 0) * s.s,
  }));
}
