/**
 * What the shared logic takes for granted in a browser and a phone's JavaScript lacks. Each is put there
 * only when missing, so a newer phone keeps its own.
 */
export interface PhoneTools {
  randomUUID: () => string;
  getRandomValues: <T>(into: T) => T;
  digest: (algorithm: string, data: BufferSource) => Promise<ArrayBuffer>;
  online: () => boolean;
  language: string;
  lessMotion: () => boolean;
}
type Loose = Record<string, unknown>;

/** A whole number of any size, grouped as the phone groups plain ones. Money is never rounded to fit. */
export function formatWhole(
  plain: (value: number) => string,
  value: bigint,
): string {
  const size = value < 0n ? -value : value;
  if (size <= BigInt(Number.MAX_SAFE_INTEGER)) return plain(Number(value));
  const grouped = String(size).replace(/\B(?=(\d{3})+$)/g, ',');
  return value < 0n ? `-${grouped}` : grouped;
}

/** The iPhone's engine throws on a BigInt here, and every naira amount is one (lib/demo-amount.ts). */
function takeWholeNumbers(): void {
  try {
    new Intl.NumberFormat('en').format(1n);
    return;
  } catch {
    // Wrapped below.
  }
  const proto = Intl.NumberFormat.prototype;
  const own = Object.getOwnPropertyDescriptor(proto, 'format');
  Object.defineProperty(proto, 'format', {
    configurable: true,
    get(this: Intl.NumberFormat) {
      const plain: (value: number) => string = own?.get
        ? own.get.call(this)
        : (value) => own?.value.call(this, value);
      return (value: number | bigint) =>
        typeof value === 'bigint' ? formatWhole(plain, value) : plain(value);
    },
  });
}

/** "a, b and c", the only list the app writes. */
class ListFormat {
  format(list: Iterable<string>): string {
    const all = [...list];
    const last = all.pop() ?? '';
    return all.length ? `${all.join(', ')} and ${last}` : last;
  }
}

export function fillGaps(target: Loose, tools: PhoneTools): void {
  takeWholeNumbers();
  (Intl as unknown as Loose).ListFormat ??= ListFormat;

  // Secure ones: a withdrawal's key is made with it, so pressing twice can't pay twice.
  const crypto = (target.crypto ??= {}) as Loose;
  crypto.randomUUID ??= tools.randomUUID;
  crypto.getRandomValues ??= tools.getRandomValues;
  crypto.subtle ??= { digest: tools.digest };

  const navigator = (target.navigator ??= {}) as Loose;
  if (typeof navigator.onLine !== 'boolean')
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: tools.online,
    });
  navigator.language ??= tools.language;

  target.matchMedia ??= (query: string) => ({
    media: query,
    matches: query.includes('prefers-reduced-motion') && tools.lessMotion(),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });

  const signal = target.AbortSignal as Loose | undefined;
  if (signal)
    signal.timeout ??= (ms: number) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    };
}
