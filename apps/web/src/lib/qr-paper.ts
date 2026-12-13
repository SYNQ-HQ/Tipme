import QRCode from 'qrcode';
import {
  CARD_COLOURS,
  CODE_COLOURS,
  type CardColour,
  type CodeColour,
} from './qr-look.ts';

// The poster My QR's paper card (owner, 13 Dec 2026): the reference's .qrcardx and its qrSvg, ported.
// The card is a paper card (white, black or purple, white by default), never the style's frame; the
// code sits in the card's white box. A free style picks the code's shape where the reference has
// one: Purple is the reference's Rounded (dot modules, rounded corners, the heart mark), Night and
// Clean are its Classic (square, no mark). Relative imports only: node --test reads this file.

export interface PaperCode {
  module: 'square' | 'round';
  finder: 'square' | 'round';
  /** The purple centre square with the white heart (reference st.logo). */
  mark: boolean;
  body: string;
  eye: string;
}

/** The reference's heart, 32 units square (reference HEART). */
const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';
const PURPLE = '#7a32f9';
/** Reference R: the corner ring's and core's corner radius for each corner shape. */
const RADIUS = { square: [0, 0], round: [2, 1] } as const;
/**
 * The quiet zone, in modules, drawn white inside the code itself (on screen, in the share picture and
 * in print): the standard four, so a black or purple card is never closer than that to the code,
 * whatever the white box's padding. The code sits a little smaller in the box than the reference's.
 */
const QUIET = 4;
const PRINT_MM = 60;

/** The code's look for a free style and the saved colour; nothing saved is the reference's 'k'. */
export function paperCode(
  styleId: string,
  codeColour: CodeColour | null,
): PaperCode {
  const colour =
    CODE_COLOURS.find((c) => c.id === codeColour) ??
    (CODE_COLOURS[0] as (typeof CODE_COLOURS)[number]);
  const rounded = styleId === 'purple';
  return {
    module: rounded ? 'round' : 'square',
    finder: rounded ? 'round' : 'square',
    mark: rounded,
    body: colour.body,
    eye: colour.eye,
  };
}

/** The card's colour (reference .qrcardx, .dk, .pp); nothing saved is the reference's white card. */
export function paperCard(cardColour: CardColour | null) {
  const card =
    CARD_COLOURS.find((c) => c.id === cardColour) ??
    (CARD_COLOURS[0] as (typeof CARD_COLOURS)[number]);
  return {
    id: card.id,
    className: card.id === 'black' ? 'dk' : card.id === 'purple' ? 'pp' : '',
    card: card.card,
    text: card.text,
  };
}

const inFinder = (n: number, r: number, c: number) =>
  (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

/**
 * The modules the card draws (finders apart, the mark's square cleared) and where the mark sits, in
 * modules. High error correction where the heart mark covers the middle (as the reference); medium
 * without it, so a Classic code stays coarser and easier to read.
 */
export function paperGrid(text: string, code: PaperCode) {
  const ec = code.mark ? 'H' : 'M';
  const { modules } = QRCode.create(text, { errorCorrectionLevel: ec });
  const n = modules.size;
  const lo = Math.floor(n / 2) - 3;
  const hi = Math.floor(n / 2) + 3;
  const cleared = (r: number, c: number) =>
    code.mark && r >= lo && r <= hi && c >= lo && c <= hi;
  return {
    n,
    ec,
    /** A dark module drawn in the body colour (the three corners are drawn on their own). */
    drawn: (r: number, c: number) =>
      Boolean(modules.get(r, c)) && !inFinder(n, r, c) && !cleared(r, c),
    /**
     * A function module (timing, alignment, format, version): drawn whole, never as a dot, as the
     * API's designs do, since a reader finds and reads the code by them.
     */
    reserved: (r: number, c: number) => Boolean(modules.reservedBit[r * n + c]),
    /** The finder patterns, as the code has them (for readers of the grid). */
    finder: (r: number, c: number) =>
      Boolean(modules.get(r, c)) && inFinder(n, r, c),
    mark: code.mark ? { x: n / 2 - 3.2, y: n / 2 - 3.2, size: 6.4 } : null,
  };
}

const f = (v: number) => +v.toFixed(3);

/** The code as the reference draws it in the card's white box; `print` adds the size and quiet zone. */
export function paperCodeSvg(
  text: string,
  code: PaperCode,
  { print = false }: { print?: boolean } = {},
): string {
  const grid = paperGrid(text, code);
  const { n } = grid;
  let d = '';
  for (let y = 0; y < n; y += 1)
    for (let x = 0; x < n; x += 1) {
      if (!grid.drawn(y, x)) continue;
      d +=
        code.module === 'round' && !grid.reserved(y, x)
          ? `M${x} ${f(y + 0.5)}a.5 .5 0 1 0 1 0a.5 .5 0 1 0-1 0z`
          : `M${x} ${y}h1.02v1.02h-1.02z`;
    }
  const q = QUIET;
  const view = n + q * 2;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-q} ${-q} ${view} ${view}"${print ? ` width="${PRINT_MM}mm" height="${PRINT_MM}mm" role="img" aria-label="QR code"` : ' aria-hidden="true"'}><rect x="${-q}" y="${-q}" width="${view}" height="${view}" fill="#fff"/>`;
  const [ring, core] = RADIUS[code.finder];
  for (const [x, y] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ] as const) {
    s += `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="${ring}" fill="none" stroke="${code.eye}" stroke-width="1"/>`;
    s += `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${core}" fill="${code.eye}"/>`;
  }
  // Data modules are circles of radius .5 (reference 'round'), drawn as arcs in one path; function
  // modules are whole squares.
  s += `<path d="${d}" fill="${code.body}"/>`;
  if (grid.mark) {
    const c = n / 2;
    s += `<rect x="${f(c - 3.2)}" y="${f(c - 3.2)}" width="6.4" height="6.4" rx="1.8" fill="${PURPLE}"/><path transform="translate(${f(c - 2.1)} ${f(c - 2)}) scale(.135)" d="${HEART}" fill="#fff"/>`;
  }
  return `${s}</svg>`;
}
