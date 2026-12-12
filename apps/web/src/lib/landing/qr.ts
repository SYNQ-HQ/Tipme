// The placeholder QR codes: a seeded pseudo-random 21x21 grid drawn in one of the prototype's
// styles. Deterministic (same seed, same drawing), never a scannable code. Port of the reference's
// rnd()/fin()/styled().

export type QrStyle =
  'plain' | 'round-heart' | 'diamond' | 'square-t' | 'dot-t' | 'purple-heart';

export type QrPath = {
  d: string;
  /** 'eye' (finder pattern), 'eye-dot', 'm' (modules) */
  cls?: string;
  fill?: string;
  stroke?: string;
  evenodd?: boolean;
};

export type QrDrawing = {
  viewBox: string;
  paths: QrPath[];
  /** A logo knocked into the middle (heart or the letter t), drawn by the component. */
  logo?: 'h' | 't';
};

const INK = '#0b0b0b';
const BRAND = '#7A32F9';
const N = 21;
const EYES: [number, number][] = [
  [0, 0],
  [14, 0],
  [0, 14],
];

type Spec = {
  m: 'round' | 'diamond' | 'sq' | 'dot';
  f: 'round' | 'circle' | 'sq';
  c: string;
  e: string;
  logo?: 'h' | 't';
};

const SPECS: Record<Exclude<QrStyle, 'plain'>, Spec> = {
  'round-heart': { m: 'round', f: 'round', c: INK, e: BRAND, logo: 'h' },
  diamond: { m: 'diamond', f: 'circle', c: BRAND, e: INK },
  'square-t': { m: 'sq', f: 'sq', c: INK, e: INK, logo: 't' },
  'dot-t': { m: 'dot', f: 'circle', c: INK, e: BRAND, logo: 't' },
  'purple-heart': { m: 'round', f: 'round', c: BRAND, e: BRAND, logo: 'h' },
};

const num = (n: number) => String(Number(n.toFixed(2)));

function bitsFor(seed: number): boolean[] {
  let s = seed;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const bits: boolean[] = [];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = rnd();
      if ((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) continue;
      bits[y * N + x] = r > 0.5;
    }
  return bits;
}

function dot(x: number, y: number): string {
  return `M${num(x + 0.08)} ${num(y + 0.5)}a.42 .42 0 1 0 .84 0a.42 .42 0 1 0 -.84 0z`;
}

function fin(x: number, y: number): string {
  return `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
}

function roundRect(x: number, y: number, w: number, h: number, r: number) {
  if (r <= 0) return `M${num(x)} ${num(y)}h${w}v${h}h${-w}z`;
  const a = `A${r} ${r} 0 0 1`;
  return (
    `M${num(x + r)} ${num(y)}H${num(x + w - r)}${a} ${num(x + w)} ${num(y + r)}` +
    `V${num(y + h - r)}${a} ${num(x + w - r)} ${num(y + h)}` +
    `H${num(x + r)}${a} ${num(x)} ${num(y + h - r)}` +
    `V${num(y + r)}${a} ${num(x + r)} ${num(y)}z`
  );
}

export function styledQr(style: QrStyle, seed: number): QrDrawing {
  const bits = bitsFor(seed);
  const viewBox = `0 0 ${N} ${N}`;

  if (style === 'plain') {
    let m = '';
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) if (bits[y * N + x]) m += dot(x, y);
    return {
      viewBox,
      paths: [
        ...EYES.map(([x, y]) => ({
          d: fin(x, y),
          cls: 'eye',
          fill: INK,
          evenodd: true,
        })),
        { d: m, cls: 'm', fill: INK },
      ],
    };
  }

  const o = SPECS[style];
  const R: [number, number] = {
    sq: [0, 0],
    round: [1.8, 0.8],
    circle: [3, 1.5],
  }[o.f] as [number, number];
  const paths: QrPath[] = [];
  for (const [x, y] of EYES) {
    paths.push({
      d: roundRect(x + 0.5, y + 0.5, 6, 6, R[0]),
      cls: 'eye',
      fill: 'none',
      stroke: o.e,
    });
    paths.push({
      d: roundRect(x + 2, y + 2, 3, 3, R[1]),
      cls: 'eye-dot',
      fill: o.e,
    });
  }
  let m = '';
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (!bits[y * N + x]) continue;
      if (o.logo && x > 7 && x < 13 && y > 7 && y < 13) continue;
      if (o.m === 'dot') m += dot(x, y);
      else if (o.m === 'sq') m += `M${x} ${y}h1.02v1.02h-1.02z`;
      else if (o.m === 'diamond')
        m += `M${num(x + 0.5)} ${num(y + 0.02)}l.48 .48-.48 .48-.48-.48z`;
      else
        m += `M${num(x + 0.38)} ${num(y + 0.08)}h.24a.3 .3 0 0 1 .3 .3v.24a.3 .3 0 0 1-.3 .3h-.24a.3 .3 0 0 1-.3-.3v-.24a.3 .3 0 0 1 .3-.3z`;
    }
  paths.push({ d: m, cls: 'm', fill: o.c });
  return { viewBox, paths, logo: o.logo };
}
