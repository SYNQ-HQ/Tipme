/** How the phone is held, in radians: how far its right side is down, and how far it is laid back. */
export interface Lean {
  side: number;
  back: number;
}
/** From the way down, as the phone feels it: x to the right of the screen, y up it, z out of it. */
export function leanOf({ x, y, z }: { x: number; y: number; z: number }): Lean {
  'worklet';
  return { side: Math.atan2(x, Math.hypot(y, z)), back: Math.atan2(-z, -y) };
}

/** Leaning this far looks as far as the eyes go: 22 degrees. */
const FULL = (22 * Math.PI) / 180;

/** Where the heart looks, from -1 to 1 each way, `middle` being how the phone was held when it looked ahead. */
export function gaze(lean: Lean, middle: Lean): { x: number; y: number } {
  'worklet';
  // The short way round, for a phone held over a face.
  const turn = (by: number) => Math.atan2(Math.sin(by), Math.cos(by));
  const x = turn(lean.side - middle.side) / FULL;
  const y = turn(middle.back - lean.back) / FULL;
  const far = Math.max(1, Math.hypot(x, y));
  // `+ 0`: never minus nothing.
  return { x: x / far + 0, y: y / far + 0 };
}
