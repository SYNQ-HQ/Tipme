/** Counts up to `end`, easing out, one frame at a time. Returns its stop. */
export function countUp(
  from: bigint,
  end: bigint,
  ms: number,
  show: (minor: bigint) => void,
): () => void {
  const start = performance.now();
  let frame = requestAnimationFrame(function step() {
    const part = Math.min(1, Math.max(0, (performance.now() - start) / ms));
    const eased = 1 - (1 - part) ** 3;
    // Whole naira on the way; the last frame is the exact figure.
    const on =
      from +
      ((end - from) * BigInt(Math.round(eased * 10_000))) / BigInt(10_000);
    show(part < 1 ? on - (on % BigInt(100)) : end);
    if (part < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
