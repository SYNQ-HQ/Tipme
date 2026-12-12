/**
 * The coin pit's numbers and physics (MOTION §5, reference pitInit/pitStep): one coin per ₦5,000 of
 * the balance, at most 72, falling into a black pit with gravity, walls, a floor and coins bumping
 * each other. Pure, so it is tested without a canvas; the drawing and the loop are in
 * components/dashboard-poster/lower/coin-pit-run.ts. Imported by `node --test`: no `@/` imports.
 */

/** ₦5,000 in kobo: what one coin stands for. */
export const COIN_MINOR = 500000;
export const MAX_COINS = 72;

/** How many coins a balance makes: rounded to the nearest coin, 0 to 72. */
export function coinCount(shownMinor: string): number {
  if (!/^-?\d+$/.test(shownMinor)) return 0;
  const minor = Number(shownMinor);
  if (minor <= 0) return 0;
  return Math.min(MAX_COINS, Math.round(minor / COIN_MINOR));
}

export type Coin = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** The symbol on its face. */
  s: string;
  /** Its turn, in radians. */
  a: number;
  /** A white coin (every fifth from the fourth) rather than a purple one. */
  k: boolean;
};

const SYMBOLS = ['₦', '₦', '₦', '$', '€', '£'] as const;

/** The coin size for a pit this wide: 17px on a phone-width pit, else 25px (MOTION §5). */
const radiusFor = (w: number) => (w < 600 ? 17 : 25);

/** `n` coins above the pit, ready to fall in (reference pitInit). */
export function spawnCoins(n: number, w: number, rnd: () => number): Coin[] {
  const R = radiusFor(w);
  const coins: Coin[] = [];
  for (let i = 0; i < n; i += 1)
    coins.push({
      x: R + rnd() * Math.max(0, w - 2 * R),
      y: -40 - rnd() * 700,
      vx: (rnd() - 0.5) * 3,
      vy: 0,
      r: R * (0.82 + rnd() * 0.36),
      s: SYMBOLS[i % 6] ?? '₦',
      a: rnd() * 6.28,
      k: i % 5 === 3,
    });
  return coins;
}

/** Keeps a coin inside the walls and above the floor. */
function contain(c: Coin, w: number, h: number) {
  if (c.x < c.r) c.x = c.r;
  if (c.x > w - c.r) c.x = w - c.r;
  if (c.y > h - c.r) c.y = h - c.r;
}

/**
 * One frame of the reference's pitStep, without drawing: two half steps of gravity (.32), walls
 * that bounce at −.45, a floor at −.3 with friction .96, and every pair of touching coins pushed
 * apart and given a .6 impulse. A held coin (`drag`) moves only with the pointer. `hit` says a coin
 * landed hard (floor speed over 5) or two met hard (closing speed over 7): the coin sound.
 */
export function stepCoins(
  coins: Coin[],
  w: number,
  h: number,
  drag: Coin | null,
): { hit: boolean } {
  let hit = false;
  for (let sub = 0; sub < 2; sub += 1) {
    for (const c of coins) {
      if (c === drag) continue;
      c.vy += 0.32;
      c.x += c.vx * 0.5;
      c.y += c.vy * 0.5;
      c.a += (c.vx * 0.5) / c.r;
      if (c.x < c.r) {
        c.x = c.r;
        c.vx *= -0.45;
      }
      if (c.x > w - c.r) {
        c.x = w - c.r;
        c.vx *= -0.45;
      }
      if (c.y > h - c.r) {
        if (c.vy > 5) hit = true;
        c.y = h - c.r;
        c.vy *= -0.3;
        c.vx *= 0.96;
      }
    }
    for (let i = 0; i < coins.length; i += 1)
      for (let j = i + 1; j < coins.length; j += 1) {
        const a = coins[i] as Coin;
        const b = coins[j] as Coin;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const m = a.r + b.r;
        if (d2 >= m * m || d2 <= 0.01) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const o = (m - d) / 2;
        if (a !== drag) {
          a.x -= nx * o;
          a.y -= ny * o;
        }
        if (b !== drag) {
          b.x += nx * o;
          b.y += ny * o;
        }
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const imp = -rv * 0.6;
          if (rv < -7) hit = true;
          if (a !== drag) {
            a.vx -= nx * imp;
            a.vy -= ny * imp;
          }
          if (b !== drag) {
            b.vx += nx * imp;
            b.vy += ny * imp;
          }
        }
      }
    // A push apart can nudge a coin past a wall; the pit keeps it (the reference lets it in a frame
    // later, which shows as a coin poking through the edge).
    for (const c of coins) if (c !== drag) contain(c, w, h);
  }
  return { hit };
}

/**
 * The pile at rest, drawn once when there is no motion (lite or reduced motion): rows from the floor
 * up, each row shifted half a coin, the bottom row on the floor.
 */
export function stillPile(
  n: number,
  w: number,
  h: number,
  rnd: () => number,
): Coin[] {
  const R = radiusFor(w);
  const perRow = Math.max(1, Math.floor(w / (2 * R)));
  const coins: Coin[] = [];
  for (let i = 0; i < n; i += 1) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const r = R * (0.82 + rnd() * 0.36);
    const x = R + col * 2 * R + (row % 2 ? R : 0) + (rnd() - 0.5) * 4;
    const y = row === 0 ? h - r : h - R - row * R * 1.7;
    coins.push({
      x: Math.min(Math.max(x, r), w - r),
      y,
      vx: 0,
      vy: 0,
      r,
      s: SYMBOLS[i % 6] ?? '₦',
      a: rnd() * 6.28,
      k: i % 5 === 3,
    });
  }
  return coins;
}
