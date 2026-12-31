import { printedLink } from '@/lib/business-sign';
import type { GivingCode } from '@/lib/giving/codes';
import { qrMatrix } from '@/lib/qr-render';
import { codesTitle } from '@/lib/redesign-giving-lists';
import { fitSize, wrapWords, type SignInk } from '@/lib/redesign-sign';
import { GIVING_COPY } from '@tipme/contracts/copy';

const { scanLine, orgLine } = GIVING_COPY.setup.codes;

/** A5's shape, in the drawing's own units. A6 is the same shape. */
export const SIGN = { width: 1240, height: Math.round((1240 * 210) / 148) };

const safe = (words: string) =>
  words.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);

/** How wide words come out. There is no canvas to measure them on, so each is taken at its widest. */
function widthOf(words: string, size: number): number {
  let ems = 0;
  for (const one of words)
    ems += /[mwMW@%]/.test(one)
      ? 0.95
      : /[iljtfrI.,:;'’!()| -]/.test(one)
        ? 0.4
        : /[a-z0-9]/.test(one)
          ? 0.62
          : 0.76;
  return ems * size;
}

const { width, height } = SIGN;
const middle = width / 2;
const room = width * 0.86;

/** The website's `write` (lib/redesign-sign.ts), as SVG: the words, and the last line's foot. */
function write(
  words: string,
  at: {
    y: number;
    lines: number;
    size: number;
    least?: number;
    weight: 600 | 700 | 800;
    up?: boolean;
    ink: string;
    font: (weight: 600 | 700 | 800) => string;
  },
): { svg: string; y: number } {
  const size = at.least
    ? fitSize(
        words,
        room,
        at.lines,
        { size: at.size, least: at.least },
        widthOf,
      )
    : at.size;
  const lines = wrapWords(words, room, at.lines, (line) => widthOf(line, size));
  const step = size * 1.14;
  const first = at.up ? at.y - step * (lines.length - 1) : at.y;
  return {
    y: at.up ? first : first + step * (lines.length - 1),
    svg: lines
      .map(
        (line, i) =>
          `<text x="${middle}" y="${first + step * i}" text-anchor="middle" font-family="${at.font(at.weight)}" font-weight="${at.weight}" font-size="${size}" fill="${at.ink}">${safe(line)}</text>`,
      )
      .join(''),
  };
}

/** The code with its own white and quiet zone, black on white in both colours so it always scans. */
function codeAt(url: string, x: number, y: number, side: number): string {
  const matrix = qrMatrix(url);
  const one = Math.floor(side / (matrix.size + 8));
  const size = one * (matrix.size + 8);
  const left = Math.round(x + (side - size) / 2);
  const top = Math.round(y + (side - size) / 2);
  let d = '';
  for (let row = 0; row < matrix.size; row += 1)
    for (let col = 0; col < matrix.size; col += 1)
      if (matrix.isDark(row, col))
        d += `M${left + (col + 4) * one} ${top + (row + 4) * one}h${one}v${one}h-${one}z`;
  return `<rect x="${left}" y="${top}" width="${size}" height="${size}" rx="${size * 0.06}" fill="#ffffff"/><path d="${d}" fill="#0b0b0b"/>`;
}

/**
 * One code's sign or table card, measure for measure the website's (`drawGivingSign`): one drawing for what
 * is shown, shared and printed. `font` names a weight's typeface: the app's own on the screen, the phone's
 * on a printed page.
 */
export function signSvg({
  code,
  organisation,
  logo,
  ink: { paper, ink },
  font,
}: {
  code: GivingCode;
  organisation: string;
  /** The logo as an address holding its bytes. */
  logo: string | null;
  ink: SignInk;
  font: (weight: 600 | 700 | 800) => string;
}): string {
  const look = { ink, font };
  const side = width * 0.14;
  const from = height * 0.075;
  const at = { x: middle - side / 2, y: from };
  const picture = logo
    ? `<defs><clipPath id="logo"><rect x="${at.x}" y="${at.y}" width="${side}" height="${side}" rx="${side * 0.27}"/></clipPath></defs><image x="${at.x}" y="${at.y}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid slice" clip-path="url(#logo)" href="${logo}" xlink:href="${logo}"/>`
    : '';
  const under = logo ? from + side + height * 0.015 : from;
  const name = write(organisation, {
    ...look,
    y: under + width * 0.075,
    lines: 2,
    size: width * 0.09,
    least: width * 0.05,
    weight: 800,
  });
  const foot = height * 0.94;
  const scan = write(scanLine, {
    ...look,
    y: foot,
    lines: 1,
    size: width * 0.05,
    weight: 600,
  });
  const purpose = write(
    code.branch || code.purpose ? codesTitle(code) : orgLine,
    {
      ...look,
      y: foot - width * 0.085,
      // A long branch and a long purpose, both in full.
      lines: 3,
      size: width * 0.07,
      least: width * 0.05,
      weight: 700,
      up: true,
    },
  );
  const top = name.y + height * 0.025;
  const space = purpose.y - width * 0.07 - height * 0.02 - top;
  const box = Math.min(width * 0.74, space);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${paper}"/>${picture}${name.svg}${codeAt(code.url, middle - box / 2, top + (space - box) / 2, box)}${purpose.svg}${scan.svg}</svg>`;
}

/** What a sign is, in words. */
export const signLabel = (code: GivingCode) =>
  `Sign for ${codesTitle(code)}: QR code for ${printedLink(code.url)}`;

/** A5 and A6, in millimetres. */
const PAPER = { sign: [148, 210], tent: [105, 148] } as const;
export type Shape = keyof typeof PAPER;
/** A page's size as printing asks for it, 72 dots to an inch. */
export const paperOf = (shape: Shape) => {
  const [wide, high] = PAPER[shape];
  return {
    width: Math.round((wide / 25.4) * 72),
    height: Math.round((high / 25.4) * 72),
  };
};
/** One page for each sign. */
export function signsHtml(signs: readonly string[], shape: Shape): string {
  const [wide, high] = PAPER[shape];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>@page{size:${wide}mm ${high}mm;margin:0}*{margin:0;padding:0}html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.page{width:100vw;height:100vh;overflow:hidden;break-after:page;page-break-after:always}.page:last-child{break-after:auto;page-break-after:auto}svg{display:block;width:100%;height:100%}</style></head><body>${signs.map((svg) => `<div class="page">${svg}</div>`).join('')}</body></html>`;
}
