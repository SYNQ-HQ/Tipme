import QRCode from 'qrcode';

// The poster Business's QR codes: the reference's qrSvg() in its "Rounded" style (every-screen.html
// QSTYLES[1], colours "k"): rounded modules in black, rounded purple finders, and the heart on a
// purple square in the middle. Error correction H, as the reference, so the heart can cover the
// centre and the code still scans. Relative imports only: node --test reads this file.

export type RoundedQr = {
  /** Modules per side. */
  n: number;
  /** The modules (finders and the heart's square left out), one path. */
  d: string;
  /** The finders' top-left corners. */
  eyes: [number, number][];
};

const inFinder = (n: number, x: number, y: number) =>
  (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);

export function roundedQr(text: string): RoundedQr {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = modules.size;
  const lo = Math.floor(n / 2) - 3;
  const hi = Math.floor(n / 2) + 3;
  let d = '';
  for (let y = 0; y < n; y += 1)
    for (let x = 0; x < n; x += 1) {
      if (!modules.get(y, x) || inFinder(n, x, y)) continue;
      if (x >= lo && x <= hi && y >= lo && y <= hi) continue;
      d += `M${x + 0.5} ${y}h0a.5 .5 0 0 1 .5 .5v0a.5 .5 0 0 1-.5 .5h0a.5 .5 0 0 1-.5-.5v0a.5 .5 0 0 1 .5-.5z`;
    }
  return {
    n,
    d,
    eyes: [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ],
  };
}
