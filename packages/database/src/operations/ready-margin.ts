/**
 * G1 fix round 1 (M1): released is not yet withdrawable. The sweep sends a released share within 2
 * minutes and the payment partner confirms it after, so the time said is the release plus 5
 * minutes, rounded up to the next whole minute.
 */
const READY_MARGIN_MS = 5 * 60_000;
export function readyWithMargin(released: Date): string {
  const at = released.getTime() + READY_MARGIN_MS;
  return new Date(Math.ceil(at / 60_000) * 60_000).toISOString();
}
