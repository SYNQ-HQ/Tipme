// Scroll maths for the statement words and the pinned "who" carousel. Pure.

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** 0..1: how far the statement block has risen through the window (reference formula). */
export function statementProgress(
  top: number,
  height: number,
  vh: number,
): number {
  return clamp01((vh * 0.85 - top) / (height * 0.9));
}

/** How many of `count` words are lit: word i is on when `progress * (count + 1) > i + 0.5`. */
export function wordsOn(progress: number, count: number): number {
  const x = progress * (count + 1) - 0.5;
  return Math.min(count, Math.max(0, Math.ceil(x)));
}

/**
 * How far the pinned carousel travels sideways: the overflow of its last slide, or 0 (not pinned)
 * when motion is reduced or the window is under 860 wide or 620 tall.
 */
export function pinTravel(i: {
  reduced: boolean;
  width: number;
  height: number;
  overflow: number;
}): number {
  if (i.reduced || i.width < 860 || i.height < 620) return 0;
  return Math.max(0, i.overflow);
}
