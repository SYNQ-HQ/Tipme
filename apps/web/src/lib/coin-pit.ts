/**
 * The coin pit's numbers (MOTION §5): one coin per ₦5,000 of the balance, at most 72, and the still
 * pile. The physics (reference pitInit/pitStep) is in coin-pit-physics.ts, which only the lazily
 * loaded components/dashboard-poster/lower/coin-pit-run.ts imports, so it stays out of Home's first
 * load. Imported by `node --test`: no `@/` imports.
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

/** The coins the pit draws: none while the eye hides the balance, so the pit cannot count it. */
export function pitCoins(shownMinor: string, hidden: boolean): number {
  return hidden ? 0 : coinCount(shownMinor);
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

export const SYMBOLS = ['₦', '₦', '₦', '$', '€', '£'] as const;

/** The coin size for a pit this wide: 17px on a phone-width pit, else 25px (MOTION §5). */
export const radiusFor = (w: number) => (w < 600 ? 17 : 25);

/** The pit's corner radius (.dp-pit canvas border-radius on a desktop). */
const PIT_CORNER = 40;

/**
 * How far inside the pit's box the coins stay: off its walls and above its floor, so a coin never
 * sits on the box's edge, in its round corners or over what lies under the pit (PR #486 review).
 */
export const PIT_MARGIN = 24;

/**
 * The pile at rest, drawn once when there is no motion (lite or reduced motion): rows from the floor
 * up, each row shifted half a coin, the bottom row on the floor (PIT_MARGIN above the box's edge).
 */
export function stillPile(
  n: number,
  w: number,
  h: number,
  rnd: () => number,
): Coin[] {
  const R = radiusFor(w);
  // Clear of the pit's 40px round corners (or as much as a narrow pit allows), and centred.
  const inset = Math.min(
    Math.max(PIT_CORNER, PIT_MARGIN),
    Math.max(0, (w - 2 * R) / 2),
  );
  const floor = h - PIT_MARGIN;
  const room = w - 2 * inset;
  const perRow = Math.max(1, Math.floor(room / (2 * R)));
  const used = Math.min(n, perRow) * 2 * R;
  const left = inset + Math.max(0, (room - used) / 2);
  const coins: Coin[] = [];
  for (let i = 0; i < n; i += 1) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const r = R * (0.82 + rnd() * 0.36);
    const x = left + R + col * 2 * R + (row % 2 ? R : 0) + (rnd() - 0.5) * 4;
    const y = row === 0 ? floor - r : floor - R - row * R * 1.7;
    coins.push({
      x: Math.min(Math.max(x, inset + r), w - inset - r),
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
