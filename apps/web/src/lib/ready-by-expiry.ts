/** setTimeout's longest delay (about 24.8 days); a later time is left to the next read. */
const LONGEST_DELAY_MS = 2_147_483_647;

/**
 * G1: "Ready to withdraw by {time}" is said only while the time is ahead (moneyBreakdown). A
 * screen left open with nothing re-rendering it would keep a passed time, so one timer calls
 * `onPass` when it passes (the caller re-renders and the row falls back to plain Arriving).
 * Returns the cleanup that clears it; no time, or one already passed, sets no timer.
 */
export function whenReadyByPasses(
  at: string | null | undefined,
  onPass: () => void,
): () => void {
  const left = at ? Date.parse(at) - Date.now() : Number.NaN;
  if (!(left > 0) || left > LONGEST_DELAY_MS) return () => {};
  const timer = setTimeout(onPass, left);
  return () => clearTimeout(timer);
}
