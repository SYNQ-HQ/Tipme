import { fillGaps, formatWhole } from '~/native/gaps';

/** A formatter that knows only plain numbers, as the iPhone's does. */
const plain = (value: number) => {
  if (typeof value !== 'number')
    throw new TypeError('Cannot convert BigInt to number');
  return new Intl.NumberFormat('en').format(value);
};

test('money is written whole, however large, though the phone knows only plain numbers', () => {
  expect(formatWhole(plain, 0n)).toBe('0');
  expect(formatWhole(plain, 1234567n)).toBe('1,234,567');
  expect(formatWhole(plain, -1234567n)).toBe('-1,234,567');
  expect(formatWhole(plain, 9007199254740993n)).toBe('9,007,199,254,740,993');
  expect(formatWhole(plain, -90071992547409930001n)).toBe(
    '-90,071,992,547,409,930,001',
  );
});
test('what the phone already has is left alone; what it lacks is put there', () => {
  const own = { randomUUID: () => 'own' };
  const has = {
    crypto: own,
    navigator: { onLine: false },
    AbortSignal: { timeout: 'own' },
  };
  fillGaps(has as never, tools);
  expect(has.crypto.randomUUID()).toBe('own');
  expect(has.AbortSignal.timeout).toBe('own');
  const lacks = { AbortSignal: {} } as never as {
    crypto: Crypto;
    navigator: Navigator;
    matchMedia: typeof matchMedia;
    AbortSignal: typeof AbortSignal;
  };
  fillGaps(lacks as never, tools);
  expect(lacks.crypto.randomUUID()).toBe('safe');
  expect(lacks.navigator.onLine).toBe(true);
  expect(lacks.navigator.language).toBe('en-NG');
  expect(lacks.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(
    true,
  );
  expect(lacks.matchMedia('(min-width: 900px)').matches).toBe(false);
  expect(typeof lacks.AbortSignal.timeout).toBe('function');
});
const tools = {
  randomUUID: () => 'safe',
  getRandomValues: <T>(into: T) => into,
  digest: async () => new ArrayBuffer(0),
  online: () => true,
  language: 'en-NG',
  lessMotion: () => true,
};
