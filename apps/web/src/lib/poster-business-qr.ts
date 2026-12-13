import QRCode from 'qrcode';

// The poster Business's QR codes: the reference's qrSvg() in its "Rounded" style (every-screen.html
// QSTYLES[1], colours "k"): rounded modules in black, rounded purple finders, and the heart on a
// purple square in the middle. Error correction H, as the reference, so the heart can cover the
// centre and the code still scans (poster-business.test.mjs decodes them). Relative imports only:
// node --test reads this file.

export type RoundedQr = {
  /** Modules per side. */
  n: number;
  /** The modules drawn (finders and the heart's square left out), one path. */
  d: string;
  /** The same modules as [x, y]. */
  cells: [number, number][];
  /** The finders' top-left corners. */
  eyes: [number, number][];
  /** The heart's square: its side in modules, and the module rows/columns it covers. */
  logo: number;
  lo: number;
  hi: number;
};

/** The heart's purple square, in modules (the reference's 6.4). */
const LOGO = 6.4;

const inFinder = (n: number, x: number, y: number) =>
  (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);

const dot = (x: number, y: number) =>
  `M${x + 0.5} ${y}h0a.5 .5 0 0 1 .5 .5v0a.5 .5 0 0 1-.5 .5h0a.5 .5 0 0 1-.5-.5v0a.5 .5 0 0 1 .5-.5z`;

function drawn(n: number, dark: (x: number, y: number) => boolean): RoundedQr {
  const lo = Math.floor(n / 2) - 3;
  const hi = Math.floor(n / 2) + 3;
  const cells: [number, number][] = [];
  for (let y = 0; y < n; y += 1)
    for (let x = 0; x < n; x += 1) {
      if (!dark(x, y) || inFinder(n, x, y)) continue;
      if (x >= lo && x <= hi && y >= lo && y <= hi) continue;
      cells.push([x, y]);
    }
  return {
    n,
    d: cells.map(([x, y]) => dot(x, y)).join(''),
    cells,
    eyes: [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ],
    logo: LOGO,
    lo,
    hi,
  };
}

/** A real code for `text`, drawn in the reference's Rounded style. */
export function roundedQr(text: string): RoundedQr {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'H' });
  return drawn(modules.size, (x, y) => Boolean(modules.get(y, x)));
}

/**
 * The Create card's sample (owner, 13 Dec 2026: live-looking but never scannable). A fixed
 * 25-module field of pseudo-random modules inside the three finders: no timing, format or data a
 * reader can use, so it decodes to nothing, and it never carries what was typed. The card lays a
 * "Sample" band across it.
 */
export function sampleQr(): RoundedQr {
  let seed = 0x7a32f9;
  const field: boolean[] = [];
  for (let i = 0; i < 25 * 25; i += 1) {
    // A fixed linear congruential sequence: the same drawing every time.
    seed = (seed * 1103515245 + 12345) >>> 0;
    field.push(((seed >>> 16) & 1) === 1);
  }
  return drawn(25, (x, y) => field[y * 25 + x] ?? false);
}
