import { businessColourHex, type PrintExtras } from '@tipme/contracts';
import type { SignLogo } from './business-sign';
import { qrMatrix } from './qr-render.ts';

/**
 * The redesign's printed sign and staff badge (approved on the review board, 24 Dec 2026): big words,
 * the code, and where it leads, on white or on TipMe's purple. One drawing for what is shown, saved
 * and printed. The code is always black on white with its quiet zone, so it scans in both colours.
 */
export const SIGN_INKS = [
  { id: 'black', name: 'Black', paper: '#ffffff', ink: '#0b0b0b' },
  { id: 'purple', name: 'Purple', paper: '#7a32f9', ink: '#ffffff' },
] as const;
export interface SignInk {
  id: string;
  name: string;
  paper: string;
  ink: string;
}

const SHAPES = [
  { id: 'sign', name: 'Wall sign', size: 'A5' },
  { id: 'tent', name: 'Table card', size: 'A6' },
  { id: 'badge', name: 'Staff badge', size: '85 × 55 mm' },
] as const;
/** Business Pro's (board batch 49, approved 1 Jan 2027). */
const PRO_SHAPES = [
  { id: 'fold', name: 'Folding table card', size: 'A4, folded in 3' },
  { id: 'stick', name: 'Stickers', size: '6 on an A4 sheet' },
] as const;
type Shape = (typeof SHAPES)[number] | (typeof PRO_SHAPES)[number];
export type PrintShape = Shape['id'];

/** What a business can print. Without the extras it is what it always was. */
export const printShapes = (extras?: PrintExtras): readonly Shape[] =>
  extras ? [...SHAPES, ...PRO_SHAPES] : SHAPES;

/** With none picked, Business Pro prints in what its customers see; Free gets an example. */
export const printInks = (extras?: PrintExtras): readonly SignInk[] =>
  extras
    ? [
        ...SIGN_INKS,
        {
          id: 'yours',
          name: 'Yours',
          paper: businessColourHex(
            extras.colour ?? (extras.pro ? 'purple' : 'leaf'),
          ),
          ink: '#ffffff',
        },
      ]
    : SIGN_INKS;

/** Shown as an example, never printed: it comes with Business Pro. */
export const proPrint = (
  extras: PrintExtras | undefined,
  shape: PrintShape,
  ink: string,
): boolean =>
  extras?.pro === false &&
  (ink === 'yours' || PRO_SHAPES.some(({ id }) => id === shape));

/** `text` on at most `lines` lines no wider than `width`; what doesn't fit ends in "…". */
export function wrapWords(
  text: string,
  width: number,
  lines: number,
  measure: (text: string) => number,
): string[] {
  const out: string[] = [];
  let line = '';
  const cut = (words: string) => {
    let kept = Array.from(words);
    while (kept.length > 1 && measure(`${kept.join('').trimEnd()}…`) > width)
      kept = kept.slice(0, -1);
    return `${kept.join('').trimEnd()}…`;
  };
  const words = text.trim().split(/\s+/);
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) {
      line = next;
      continue;
    }
    if (out.length === lines - 1)
      return [...out, cut([line, ...words.slice(i)].join(' ').trim())];
    if (line) out.push(line);
    // One word wider than the line on its own.
    line = measure(word) <= width ? word : cut(word);
  }
  return line ? [...out, line] : out;
}

/** The largest size from `size` down to `least` at which `text` fits whole; `least` when none does. */
export function fitSize(
  text: string,
  width: number,
  lines: number,
  { size, least }: { size: number; least: number },
  measure: (text: string, size: number) => number,
): number {
  const whole = text.trim().split(/\s+/).join(' ');
  for (let now = size; now > least; now *= 0.94)
    if (
      wrapWords(text, width, lines, (words) => measure(words, now)).join(
        ' ',
      ) === whole
    )
      return now;
  return least;
}

type Ctx = CanvasRenderingContext2D;

/** The code in a square of `side`, its own white and quiet zone included. */
function drawCode(ctx: Ctx, url: string, x: number, y: number, side: number) {
  const matrix = qrMatrix(url);
  const scale = Math.floor(side / (matrix.size + 8));
  const size = scale * (matrix.size + 8);
  const left = Math.round(x + (side - size) / 2);
  const top = Math.round(y + (side - size) / 2);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(left, top, size, size, size * 0.06);
  ctx.fill();
  ctx.fillStyle = '#0b0b0b';
  for (let row = 0; row < matrix.size; row += 1)
    for (let col = 0; col < matrix.size; col += 1)
      if (matrix.isDark(row, col))
        ctx.fillRect(
          left + (col + 4) * scale,
          top + (row + 4) * scale,
          scale,
          scale,
        );
}

function begin(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  { paper, ink }: SignInk,
): Ctx | null {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  return ctx;
}

/** Writes the lines down from `y` (the first line's foot); answers the last line's foot. */
function write(
  ctx: Ctx,
  text: string,
  at: {
    x: number;
    y: number;
    width: number;
    lines: number;
    font: string;
    size: number;
    /** Shrink this far before cutting it short. */
    least?: number;
    weight: number;
    /** Grow up from `y` instead: `y` is the last line's foot. */
    up?: boolean;
  },
): number {
  const measure = (words: string, size: number) => {
    ctx.font = `${at.weight} ${size}px ${at.font}`;
    return ctx.measureText(words).width;
  };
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
  lines.forEach((line, i) => ctx.fillText(line, at.x, first + step * i));
  return at.up ? first : first + step * (lines.length - 1);
}

/** The logo at the top, in the middle; answers where the words under it start. */
function drawLogo(
  ctx: Ctx,
  logo: SignLogo | null,
  middle: number,
  width: number,
  height: number,
): number {
  const y = height * 0.075;
  if (!logo) return y;
  const side = width * 0.14;
  const scale = Math.max(side / logo.width, side / logo.height);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(middle - side / 2, y, side, side, side * 0.27);
  ctx.clip();
  ctx.drawImage(
    logo,
    middle - (logo.width * scale) / 2,
    y + (side - logo.height * scale) / 2,
    logo.width * scale,
    logo.height * scale,
  );
  ctx.restore();
  return y + side + height * 0.015;
}

/** A place's sign or table card, in A5's shape. */
export function drawPlaceSign(
  canvas: HTMLCanvasElement,
  input: {
    url: string;
    business: string;
    place: string;
    /** Printed under the code, for someone who can't scan it. */
    link: string;
    logo: SignLogo | null;
    ink: SignInk;
    font: string;
    width: number;
  },
): void {
  const { width, font, logo } = input;
  const height = Math.round((width * 210) / 148);
  const ctx = begin(canvas, width, height, input.ink);
  if (!ctx) return;
  const middle = width / 2;
  const room = width * 0.86;
  const y = drawLogo(ctx, logo, middle, width, height);
  ctx.textAlign = 'center';
  const top = write(ctx, 'Tip your server', {
    x: middle,
    y: y + width * 0.095,
    width: room,
    lines: 1,
    font,
    size: width * 0.115,
    weight: 800,
  });
  const foot = height * 0.945;
  write(ctx, input.link, {
    x: middle,
    y: foot,
    width: room,
    lines: 2,
    font,
    size: width * 0.036,
    weight: 600,
    up: true,
  });
  write(ctx, input.business, {
    x: middle,
    y: foot - width * 0.085,
    width: room,
    lines: 1,
    font,
    size: width * 0.045,
    least: width * 0.032,
    weight: 600,
  });
  // The place tells one sign from another: its own lines, whatever the business is called.
  const names = write(ctx, input.place, {
    x: middle,
    y: foot - width * 0.145,
    width: room,
    lines: 2,
    font,
    size: width * 0.064,
    least: width * 0.045,
    weight: 700,
    up: true,
  });
  const from = top + height * 0.025;
  const space = names - width * 0.064 - height * 0.02 - from;
  const side = Math.min(width * 0.74, space);
  drawCode(ctx, input.url, middle - side / 2, from + (space - side) / 2, side);
}

/** An organisation's giving sign or table card, in A5's shape: whose it is, the code, what it is for. */
export function drawGivingSign(
  canvas: HTMLCanvasElement,
  input: {
    url: string;
    organisation: string;
    /** "Yaba, Books", or an invitation to choose. */
    purpose: string;
    /** Under it: what to do with the code. */
    scan: string;
    logo: SignLogo | null;
    ink: SignInk;
    font: string;
    width: number;
  },
): void {
  const { width, font } = input;
  const height = Math.round((width * 210) / 148);
  const ctx = begin(canvas, width, height, input.ink);
  if (!ctx) return;
  const middle = width / 2;
  const room = width * 0.86;
  const y = drawLogo(ctx, input.logo, middle, width, height);
  ctx.textAlign = 'center';
  const top = write(ctx, input.organisation, {
    x: middle,
    y: y + width * 0.075,
    width: room,
    lines: 2,
    font,
    size: width * 0.09,
    least: width * 0.05,
    weight: 800,
  });
  const foot = height * 0.94;
  write(ctx, input.scan, {
    x: middle,
    y: foot,
    width: room,
    lines: 1,
    font,
    size: width * 0.05,
    weight: 600,
  });
  const names = write(ctx, input.purpose, {
    x: middle,
    y: foot - width * 0.085,
    width: room,
    // A long branch and a long purpose, both in full.
    lines: 3,
    font,
    size: width * 0.07,
    least: width * 0.05,
    weight: 700,
    up: true,
  });
  const from = top + height * 0.025;
  const space = names - width * 0.07 - height * 0.02 - from;
  const side = Math.min(width * 0.74, space);
  drawCode(ctx, input.url, middle - side / 2, from + (space - side) / 2, side);
}

/** A person's badge, 85 × 55 mm. */
export function drawBadge(
  canvas: HTMLCanvasElement,
  input: {
    url: string;
    /** The name customers see. */
    name: string;
    business: string;
    host: string;
    ink: SignInk;
    font: string;
    width: number;
  },
): void {
  const { width, font } = input;
  const height = Math.round((width * 55) / 85);
  const ctx = begin(canvas, width, height, input.ink);
  if (!ctx) return;
  const edge = width * 0.05;
  const side = height - edge * 2;
  drawCode(ctx, input.url, width - edge - side, edge, side);
  const room = width - side - edge * 3;
  ctx.fillStyle = input.ink.ink;
  ctx.textAlign = 'left';
  write(ctx, `Tip ${input.name}`, {
    x: edge,
    y: edge + width * 0.07,
    width: room,
    lines: 3,
    font,
    size: width * 0.08,
    least: width * 0.03,
    weight: 800,
  });
  const foot = height - edge;
  write(ctx, input.host, {
    x: edge,
    y: foot,
    width: room,
    lines: 1,
    font,
    size: width * 0.036,
    weight: 600,
  });
  write(ctx, input.business, {
    x: edge,
    y: foot - width * 0.055,
    width: room,
    lines: 3,
    font,
    size: width * 0.046,
    least: width * 0.032,
    weight: 700,
    up: true,
  });
}

const MM = 1 / 210;
/** A4 across, in the width given; `mm` turns the paper's own sizes into it. */
const a4 = (width: number) => ({
  height: Math.round(width * 297 * MM),
  mm: (n: number) => n * width * MM,
});

/** Each side of a folding card is this tall; what is left of the paper folds under. */
const FACE = 125;

/** A4 for a table: a side for each way it faces, the back one upside down, and a flap to stand on. */
export function drawFoldingCard(
  canvas: HTMLCanvasElement,
  input: {
    url: string;
    place: string;
    link: string;
    ink: SignInk;
    font: string;
    width: number;
  },
): void {
  const { width, font } = input;
  const { height, mm } = a4(width);
  const ctx = begin(canvas, width, height, input.ink);
  if (!ctx) return;
  // Whole dots: a code drawn across part of one gets hairlines and won't scan.
  const face = Math.round(mm(FACE));
  const middle = width / 2;
  const line = { x: middle, width: mm(180), lines: 1, font };
  ctx.textAlign = 'center';
  const side = () => {
    write(ctx, 'Tip your server', {
      ...line,
      y: mm(23),
      size: mm(14),
      weight: 800,
    });
    drawCode(ctx, input.url, middle - mm(35), mm(29), mm(70));
    ctx.fillStyle = input.ink.ink;
    write(ctx, input.place, {
      ...line,
      y: mm(109),
      size: mm(8),
      least: mm(5),
      weight: 700,
    });
    write(ctx, input.link, {
      ...line,
      y: mm(117),
      size: mm(5),
      least: mm(3.4),
      weight: 600,
    });
  };
  ctx.save();
  ctx.translate(width, face);
  ctx.rotate(Math.PI);
  side();
  ctx.restore();
  ctx.save();
  ctx.translate(0, face);
  side();
  ctx.restore();
  write(ctx, 'Fold under', {
    ...line,
    y: mm(FACE * 2 + 25),
    size: mm(6),
    weight: 600,
  });
  ctx.strokeStyle = input.ink.ink;
  ctx.lineWidth = mm(0.4);
  ctx.setLineDash([mm(3), mm(2)]);
  for (const fold of [FACE, FACE * 2]) {
    ctx.beginPath();
    ctx.moveTo(0, mm(fold));
    ctx.lineTo(width, mm(fold));
    ctx.stroke();
  }
}

/** Six of a place's code on A4, for the till, the bag and the door, to cut out. */
export function drawStickers(
  canvas: HTMLCanvasElement,
  input: { url: string; ink: SignInk; font: string; width: number },
): void {
  const { width, font, ink } = input;
  const { height, mm } = a4(width);
  const ctx = begin(canvas, width, height, { ...ink, paper: '#ffffff' });
  if (!ctx) return;
  // On white a thin line shows where to cut; on a colour the colour does.
  const plain = ink.paper === '#ffffff';
  const [edge, gap] = [mm(10), mm(6)];
  const wide = (width - edge * 2 - gap) / 2;
  const tall = (height - edge * 2 - gap * 2) / 3;
  ctx.textAlign = 'center';
  for (let i = 0; i < 6; i += 1) {
    const x = edge + (i % 2) * (wide + gap);
    const y = edge + Math.floor(i / 2) * (tall + gap);
    ctx.beginPath();
    ctx.roundRect(x, y, wide, tall, mm(8));
    ctx.fillStyle = ink.paper;
    ctx.fill();
    ctx.lineWidth = mm(0.4);
    ctx.strokeStyle = ink.ink;
    if (plain) ctx.stroke();
    drawCode(ctx, input.url, x + wide / 2 - mm(31), y + mm(6), mm(62));
    ctx.fillStyle = ink.ink;
    write(ctx, 'Tip your server', {
      x: x + wide / 2,
      y: y + tall - mm(8),
      width: wide - mm(10),
      lines: 1,
      font,
      size: mm(9),
      weight: 800,
    });
  }
}

/** Across a drawing that isn't theirs to print yet. */
export function stampExample(canvas: HTMLCanvasElement, font: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width * 0.085;
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-0.24);
  ctx.font = `800 ${size}px ${font}`;
  const wide = ctx.measureText('Example').width + size * 1.6;
  ctx.beginPath();
  ctx.roundRect(-wide / 2, -size * 0.9, wide, size * 1.8, size * 0.9);
  ctx.fillStyle = '#0b0b0b';
  ctx.fill();
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Example', 0, size * 0.04);
  ctx.restore();
}
