/** How finely the hero's turn limits are searched, in radians. */
export const TURN_STEP = 0.01;

export interface TurnLimits {
  lo: number;
  hi: number;
}

/**
 * How far the hero's objects may turn each way from rest (radians): the widest range around 0
 * in which `fits` holds at every step. Room for a whole turn both ways means no limit; no room
 * at rest pins the scene at rest.
 */
export function turnLimits(
  fits: (turn: number) => boolean,
  step = TURN_STEP,
): TurnLimits {
  if (!fits(0)) return { lo: 0, hi: 0 };
  const reach = (dir: 1 | -1) => {
    for (let a = step; a <= Math.PI; a += step)
      if (!fits(dir * a)) return dir * (a - step);
    return null;
  };
  const hi = reach(1);
  const lo = reach(-1);
  if (hi === null && lo === null) return { lo: -Infinity, hi: Infinity };
  return { lo: lo ?? -Math.PI, hi: hi ?? Math.PI };
}

export function clampTurn(turn: number, { lo, hi }: TurnLimits) {
  return Math.min(hi, Math.max(lo, turn));
}
