// The money journey's one loop, in seconds: five coins arrive, then one payment leaves. Every
// animation in the picture shares it, so the mascot's face always matches what the coins do.
export const LOOP = 6.4;
/** When each coin sets off, in the sources' order (Onchain, London, New York, Berlin, Lagos). */
export const COIN_STARTS = [1, 0.5, 2, 1.5, 0] as const;
export const COIN_TRIP = 1.9;
/** When a coin lands: the same five moments, in order of time. */
export const LANDINGS = [...COIN_STARTS]
  .sort((a, b) => a - b)
  .map((start) => start + COIN_TRIP);
/** The happy squeeze, and the payment leaving in the middle of it and reaching the bank. */
export const SQUEEZE = { shut: 4.3, open: 4.85 } as const;
export const LEAVES = 4.55;
export const BANKED = 5.5;
/** Shown still under reduced motion: coins on their way, and the mascot smiling. */
export const JOURNEY_STILL = 3.2;

/** An animation's shared attributes, from its times in seconds. */
export const timed = (...seconds: number[]) => ({
  dur: `${LOOP}s`,
  begin: '0s',
  repeatCount: 'indefinite',
  keyTimes: seconds.map((s) => Number((s / LOOP).toFixed(4))).join(';'),
});

/** The same, with each time's value beside it. */
export const keyed = (
  frames: readonly (readonly [number, string | number])[],
) => ({
  ...timed(...frames.map(([at]) => at)),
  values: frames.map(([, value]) => value).join(';'),
});
