import { qrMatrix, type QrStyle } from './qr-render.ts';

// "SVG for print" (reference qrsvg): the code as a vector in the style's colours and shape, on its
// light square with the quiet zone, so it prints sharp at any size. Relative imports only.

const QUIET = 4;
/** The size the file opens at in print tools that ignore the viewBox: 60 mm square. */
const PRINT_MM = 60;

const inFinder = (size: number, row: number, col: number) =>
  (row < 7 && col < 7) ||
  (row < 7 && col >= size - 7) ||
  (row >= size - 7 && col < 7);

export function qrSvg(text: string, style: QrStyle): string {
  const matrix = qrMatrix(text);
  const n = matrix.size;
  const total = n + QUIET * 2;
  let body = '';
  for (let row = 0; row < n; row += 1)
    for (let col = 0; col < n; col += 1) {
      if (!matrix.isDark(row, col) || inFinder(n, row, col)) continue;
      const x = col + QUIET;
      const y = row + QUIET;
      if (style.shape === 'dot')
        body += `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.46"/>`;
      else if (style.shape === 'rounded')
        body += `<rect x="${x}" y="${y}" width="1" height="1" rx="0.3"/>`;
      else body += `M${x} ${y}h1v1h-1z`;
    }
  const solid = style.shape === 'square' && body ? `<path d="${body}"/>` : '';
  const shapes = style.shape === 'square' ? '' : body;
  // Each corner: a 7 square ring (5 hole) and a 3 square core, in one even-odd path.
  let eyes = '';
  for (const [col, row] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ] as const) {
    const x = col + QUIET;
    const y = row + QUIET;
    eyes += `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${PRINT_MM}mm" height="${PRINT_MM}mm"${style.shape === 'square' ? ' shape-rendering="crispEdges"' : ''} role="img" aria-label="QR code">` +
    `<rect width="${total}" height="${total}" fill="${style.light}"/>` +
    `<g fill="${style.dark}">${solid}${shapes}</g>` +
    `<path fill="${style.eye ?? style.dark}" fill-rule="evenodd" d="${eyes}"/>` +
    `</svg>`
  );
}
