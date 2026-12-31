import type { ProWorth } from '@tipme/contracts';

/**
 * Our server works out what Pro would have saved after the website's price. The phone's store has its own, so the
 * app takes one off and puts the other on. Null when nothing is left to say, or either price isn't known in naira.
 */
export function savedAtStore(
  savedMinor: string,
  priceMinor: string | null,
  storeMinor: string | null,
): string | null {
  if (priceMinor === null || storeMinor === null) return null;
  const saved = BigInt(savedMinor) + BigInt(priceMinor) - BigInt(storeMinor);
  return saved > 0n ? saved.toString() : null;
}

export function worthAtStore(
  worth: ProWorth,
  priceMinor: string | null,
  storeMinor: string | null,
): ProWorth {
  const saved =
    worth.lastMonth &&
    savedAtStore(worth.lastMonth.savedMinor, priceMinor, storeMinor);
  return {
    ...worth,
    lastMonth:
      worth.lastMonth && saved
        ? { ...worth.lastMonth, savedMinor: saved }
        : null,
  };
}
