/**
 * The coin pit's physics (MOTION §5, reference pitInit/pitStep): coins falling into a black pit with
 * gravity, walls, a floor and coins bumping each other. Pure, so it is tested without a canvas. Only
 * components/dashboard-poster/lower/coin-pit-run.ts imports it, and that file is loaded with
 * import(), so none of this is in Home's first load. Imported by `node --test`: no `@/` imports.
 */
import { PIT_MARGIN, SYMBOLS, radiusFor, type Coin } from './coin-pit.ts';

/** `n` coins above the pit, ready to fall in (reference pitInit). */
export function spawnCoins(n: number, w: number, rnd: () => number): Coin[] {
  const R = radiusFor(w);
  const coins: Coin[] = [];
  for (let i = 0; i < n; i += 1)
    coins.push({
      x: PIT_MARGIN + R + rnd() * Math.max(0, w - 2 * (PIT_MARGIN + R)),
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

/**
 * The coins after the pit's box changed size: where they lay, moved just inside the new walls and
 * above the new floor. Never spawned again, so a height-only resize (a phone's toolbar hiding on
 * scroll) leaves a landed pile where it is.
 */
export function refitCoins(coins: Coin[], w: number, h: number): Coin[] {
  for (const c of coins) contain(c, w, h);
  return coins;
}

/** Where a coin's centre may go: PIT_MARGIN inside the box's walls and above its floor. */
function walls(c: Coin, w: number, h: number) {
  return {
    left: PIT_MARGIN + c.r,
    right: w - PIT_MARGIN - c.r,
    floor: h - PIT_MARGIN - c.r,
  };
}

/** Keeps a coin inside the walls and above the floor. */
function contain(c: Coin, w: number, h: number) {
  const { left, right, floor } = walls(c, w, h);
  if (c.x < left) c.x = left;
  if (c.x > right) c.x = right;
  if (c.y > floor) c.y = floor;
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
      const { left, right, floor } = walls(c, w, h);
      if (c.x < left) {
        c.x = left;
        c.vx *= -0.45;
      }
      if (c.x > right) {
        c.x = right;
        c.vx *= -0.45;
      }
      if (c.y > floor) {
        if (c.vy > 5) hit = true;
        c.y = floor;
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
