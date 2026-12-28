import { qrMatrix } from '@/lib/qr-render';
import { fitSize, wrapWords, type SignInk } from '@/lib/redesign-sign';

// The printed sign and staff badge (lib/redesign-sign.ts on the website, which draws on a canvas): the
// same sizes and places, worked out once and drawn twice, on the screen (sign-picture.tsx) and on paper
// (`signSvg`). The code is always black on white with its quiet zone, so it scans in both colours.

/** How wide Manrope's letters are, " " to "~", in hundredths of the text's size: a phone has no ruler. */
const WIDTHS = {
  600: '20 34 44 93 62 90 66 24 44 44 46 57 29 42 29 42 64 42 59 57 60 58 62 52 60 62 33 33 63 75 63 54 91 66 63 73 69 58 52 72 71 26 49 63 53 85 71 74 63 74 65 64 60 71 63 96 64 59 65 42 42 42 68 66 52 57 61 57 61 60 37 61 62 26 28 52 26 88 62 61 61 61 39 54 42 62 54 79 55 55 53 44 28 44 70',
  700: '20 36 47 93 63 90 67 26 45 45 46 57 30 42 30 43 66 44 60 58 61 59 62 53 61 62 34 34 64 75 64 55 91 67 63 74 70 59 52 73 72 28 50 65 53 86 72 75 64 75 66 66 61 72 64 98 66 61 66 42 43 42 68 66 54 58 62 58 62 60 38 62 63 28 29 54 28 90 63 62 62 62 40 54 43 63 55 80 55 56 53 45 30 45 72',
  800: '20 38 49 94 64 90 67 28 46 46 47 57 32 42 32 45 67 45 60 59 62 59 62 54 62 62 36 36 65 75 65 56 92 68 64 75 71 59 53 74 73 30 51 67 54 86 73 76 65 76 67 67 61 73 65 99 67 63 68 43 45 43 68 66 56 58 62 58 63 61 39 62 64 30 30 55 30 92 64 63 62 63 41 55 44 64 57 81 56 57 54 46 32 46 73',
} as const;
type Weight = keyof typeof WIDTHS;
const widthsOf = (weight: Weight) => WIDTHS[weight].split(' ').map(Number);
const LETTERS: Record<Weight, number[]> = {
  600: widthsOf(600),
  700: widthsOf(700),
  800: widthsOf(800),
};

export function textWidth(text: string, size: number, weight: Weight): number {
  let hundredths = 0;
  // An accented letter is as wide as its plain one; anything else is taken as wide as it could be.
  for (const letter of text.normalize('NFD').replace(/\p{M}/gu, ''))
    hundredths +=
      letter === '…'
        ? 100
        : (LETTERS[weight][letter.charCodeAt(0) - 32] ?? 100);
  return (hundredths / 100) * size;
}

type Words = {
  text: string;
  x: number;
  /** The line's foot. */
  y: number;
  size: number;
  weight: Weight;
  anchor: 'start' | 'middle';
};
export type Sign = {
  width: number;
  height: number;
  ink: SignInk;
  words: Words[];
  logo: { x: number; y: number; side: number; radius: number } | null;
  /** The code's white square, and its dark modules as one path `cells` across. */
  code: { x: number; y: number; side: number; cells: number; d: string };
};

/** Everything below is in thousandths of the sign's width. */
const W = 1000;
const QUIET = 4;

function code(url: string, x: number, y: number, side: number): Sign['code'] {
  const matrix = qrMatrix(url);
  let d = '';
  for (let row = 0; row < matrix.size; row += 1)
    for (let col = 0; col < matrix.size; col += 1) {
      if (!matrix.isDark(row, col)) continue;
      const from = col;
      while (col + 1 < matrix.size && matrix.isDark(row, col + 1)) col += 1;
      d += `M${from + QUIET} ${row + QUIET}h${col - from + 1}v1h-${col - from + 1}z`;
    }
  return { x, y, side, cells: matrix.size + QUIET * 2, d };
}

/** Lays the lines out down from `y` (the first line's foot), or up from it (the last line's). */
function lay(
  into: Words[],
  text: string,
  at: {
    x: number;
    y: number;
    width: number;
    lines: number;
    size: number;
    /** Shrink this far before cutting it short. */
    least?: number;
    weight: Weight;
    anchor: Words['anchor'];
    up?: boolean;
  },
): number {
  const measure = (words: string, size: number) =>
    textWidth(words, size, at.weight);
  const size = at.least
    ? fitSize(
        text,
        at.width,
        at.lines,
        { size: at.size, least: at.least },
        measure,
      )
    : at.size;
  const lines = wrapWords(text, at.width, at.lines, (words) =>
    measure(words, size),
  );
  const step = size * 1.14;
  const first = at.up ? at.y - step * (lines.length - 1) : at.y;
  lines.forEach((line, i) =>
    into.push({
      text: line,
      x: at.x,
      y: first + step * i,
      size,
      weight: at.weight,
      anchor: at.anchor,
    }),
  );
  return at.up ? first : first + step * (lines.length - 1);
}

/** A place's sign or table card, in A5's shape. */
export function placeSign(input: {
  url: string;
  business: string;
  place: string;
  /** Printed under the code, for someone who can't scan it. */
  link: string;
  logo: boolean;
  ink: SignInk;
}): Sign {
  const height = (W * 210) / 148;
  const words: Words[] = [];
  const at = { x: W / 2, width: W * 0.86, anchor: 'middle' } as const;
  const side = W * 0.14;
  const logo = input.logo
    ? { x: (W - side) / 2, y: height * 0.075, side, radius: side * 0.27 }
    : null;
  const y = height * 0.075 + (logo ? side + height * 0.015 : 0);
  const top = lay(words, 'Tip your server', {
    ...at,
    y: y + W * 0.095,
    lines: 1,
    size: W * 0.115,
    weight: 800,
  });
  const foot = height * 0.945;
  lay(words, input.link, {
    ...at,
    y: foot,
    lines: 2,
    size: W * 0.036,
    weight: 600,
    up: true,
  });
  lay(words, input.business, {
    ...at,
    y: foot - W * 0.085,
    lines: 1,
    size: W * 0.045,
    least: W * 0.032,
    weight: 600,
  });
  // The place tells one sign from another: its own lines, whatever the business is called.
  const names = lay(words, input.place, {
    ...at,
    y: foot - W * 0.145,
    lines: 2,
    size: W * 0.064,
    least: W * 0.045,
    weight: 700,
    up: true,
  });
  const from = top + height * 0.025;
  const space = names - W * 0.064 - height * 0.02 - from;
  const square = Math.min(W * 0.74, space);
  return {
    width: W,
    height,
    ink: input.ink,
    words,
    logo,
    code: code(
      input.url,
      (W - square) / 2,
      from + (space - square) / 2,
      square,
    ),
  };
}

/** A person's badge, 85 × 55 mm. */
export function staffBadge(input: {
  url: string;
  /** The name customers see. */
  name: string;
  business: string;
  host: string;
  ink: SignInk;
}): Sign {
  const height = (W * 55) / 85;
  const edge = W * 0.05;
  const side = height - edge * 2;
  const words: Words[] = [];
  const at = { x: edge, width: W - side - edge * 3, anchor: 'start' } as const;
  lay(words, `Tip ${input.name}`, {
    ...at,
    y: edge + W * 0.07,
    lines: 3,
    size: W * 0.08,
    least: W * 0.03,
    weight: 800,
  });
  const foot = height - edge;
  lay(words, input.host, {
    ...at,
    y: foot,
    lines: 1,
    size: W * 0.036,
    weight: 600,
  });
  lay(words, input.business, {
    ...at,
    y: foot - W * 0.055,
    lines: 3,
    size: W * 0.046,
    least: W * 0.032,
    weight: 700,
    up: true,
  });
  return {
    width: W,
    height,
    ink: input.ink,
    words,
    logo: null,
    code: code(input.url, W - edge - side, edge, side),
  };
}

const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
const n = (value: number) => Number(value.toFixed(2));

/** The sign as a picture for a printed page. `logo` is a data address. */
export function signSvg(sign: Sign, logo: string | null): string {
  const { ink, code: qr } = sign;
  const size = `width="${n(sign.width)}" height="${n(sign.height)}"`;
  const words = sign.words
    .map(
      (line) =>
        // A printed page can't use the app's typeface: whichever one it has keeps to the same width.
        `<text x="${n(line.x)}" y="${n(line.y)}" font-size="${n(line.size)}" font-weight="${line.weight}" text-anchor="${line.anchor}" textLength="${n(textWidth(line.text, line.size, line.weight))}" lengthAdjust="spacingAndGlyphs">${escaped(line.text)}</text>`,
    )
    .join('');
  const mark = sign.logo;
  const picture =
    mark && logo
      ? `<clipPath id="logo"><rect x="${n(mark.x)}" y="${n(mark.y)}" width="${n(mark.side)}" height="${n(mark.side)}" rx="${n(mark.radius)}"/></clipPath><image href="${escaped(logo)}" x="${n(mark.x)}" y="${n(mark.y)}" width="${n(mark.side)}" height="${n(mark.side)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#logo)"/>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(sign.width)} ${n(sign.height)}" font-family="Manrope, -apple-system, Roboto, sans-serif"><rect ${size} fill="${ink.paper}"/>${picture}<g fill="${ink.ink}">${words}</g><rect x="${n(qr.x)}" y="${n(qr.y)}" width="${n(qr.side)}" height="${n(qr.side)}" rx="${n(qr.side * 0.06)}" fill="#ffffff"/><path transform="translate(${n(qr.x)} ${n(qr.y)}) scale(${qr.side / qr.cells})" d="${qr.d}" fill="#0b0b0b" shape-rendering="crispEdges"/></svg>`;
}

/** One page for each, at the size it is cut to. */
export function signPages(
  pictures: readonly string[],
  mm: { width: number; height: number },
): string {
  const box = `${mm.width}mm ${mm.height}mm`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${box};margin:0}*{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}section{width:${mm.width}mm;height:${mm.height}mm;overflow:hidden;break-after:page}section:last-child{break-after:auto}svg{display:block;width:100%;height:100%}</style></head><body>${pictures.map((svg) => `<section>${svg}</section>`).join('')}</body></html>`;
}
