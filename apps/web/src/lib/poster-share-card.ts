import type { MonthlyRecapData, WeeklyReportData } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { monthNameOf } from './month-share.ts';

/**
 * The poster Reports' share card (reference every-screen.html shareCardHtml and .sharecard
 * 741–748; SCREENS.md "Share card"; owner, 13 Dec): a 4:5 poster, purple for the week and black for
 * the month, with the tipme wordmark, "My week on TipMe", the amount extruded (or left out), the
 * tip and note counts, the page link and a heart sticker. Only the poster screens draw it; today's
 * pages keep their square card (week-card.ts, month-card.ts).
 *
 * The card is built field by field from the person's own numbers, so a supporter's name, a note or
 * the private "Most frequent supporter" line can never reach the image.
 */
export interface PosterCard {
  kind: 'week' | 'month';
  title: string;
  /** formatNaira split at the ₦ sign; null when "Show my total on the card" is off. */
  amount: { minus: string; digits: string } | null;
  counts: string;
  handle: string;
}

/** The size of the shared image: 4:5. */
export const POSTER_CARD_SIZE = { width: 1080, height: 1350 } as const;

const plural = (count: number, word: string) =>
  `${count} ${count === 1 ? word : `${word}s`}`;

function amountOf(minor: string): PosterCard['amount'] {
  const text = formatNaira(minor);
  const at = text.indexOf('₦');
  return { minus: text.slice(0, at), digits: text.slice(at + 1) };
}

export function weekPosterCard(
  report: WeeklyReportData,
  owner: { handle: string },
  options: { showTotal: boolean },
): PosterCard {
  return {
    kind: 'week',
    title: 'My week on TipMe',
    amount: options.showTotal ? amountOf(report.totalNetMinor) : null,
    counts: `${plural(report.tipCount, 'tip')} · ${plural(report.notesCount, 'note')}`,
    handle: owner.handle,
  };
}

export function monthPosterCard(
  recap: MonthlyRecapData,
  owner: { handle: string },
  options: { showTotal: boolean },
): PosterCard {
  // "November 2026" → "November", as the reference's long month name.
  const name = monthNameOf(recap.month).split(' ')[0];
  return {
    kind: 'month',
    title: `My ${name} on TipMe`,
    amount: options.showTotal ? amountOf(recap.totalNetMinor) : null,
    counts: `${plural(recap.tipCount, 'tip')} · ${plural(recap.notes, 'note')}`,
    handle: owner.handle,
  };
}

/** The preview's accessible name: what is on the card, in reading order. */
export const posterCardLabel = (card: PosterCard) =>
  `Card: ${card.title}${card.amount ? `, ${card.amount.minus}₦${card.amount.digits}` : ''}, ${card.counts}, @${card.handle}`;

/**
 * Whether the recap card shows the total, from this browser's stored choice ('1', '0' or none).
 * The poster month shows it unless switched off (owner, 13 Dec); today's recap keeps the 5 Nov rule,
 * off unless switched on.
 */
export function recapTotalShown(
  stored: string | null,
  { poster }: { poster: boolean },
): boolean {
  if (stored === '1') return true;
  if (stored === '0') return false;
  return poster;
}

// The landing heart (components/landing/sticker.tsx), in its 64 × 60 box.
const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';

// Manrope's ascent and descent (2132 and 600 of 2000 units), to place a baseline in a CSS line box.
const ASCENT = 1.066;
const DESCENT = 0.3;
/** The baseline's distance from the top of a line box `lineHeight` (px) tall, at font size `size`. */
const baseline = (lineHeight: number, size: number) =>
  (lineHeight - size * (ASCENT + DESCENT)) / 2 + size * ASCENT;

const COLOURS = {
  week: { paper: '#7a32f9', ex: '#0b0b0b', me: '#0b0b0b' },
  month: { paper: '#0b0b0b', ex: '#7a32f9', me: '#b58cff' },
} as const;

/** Greedy word wrap, as the browser wraps the reference's title. */
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws `card` on `canvas` at `width` × 5/4 (1080 × 1350 unless told otherwise), laid out as the
 * reference's 300px-wide card scaled up. `font` is the interface font stack (Manrope, then the
 * glyph fallback that draws ₦); the caller loads it first. `handleSuffix` is ' · test mode' on a
 * test copy, empty otherwise.
 */
export function drawPosterCard(
  canvas: HTMLCanvasElement,
  card: PosterCard,
  {
    font,
    host,
    handleSuffix,
    width = POSTER_CARD_SIZE.width,
  }: { font: string; host: string; handleSuffix: string; width?: number },
): void {
  const height = Math.round((width * 5) / 4);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  // One reference pixel (the reference card is 300px wide).
  const s = width / 300;
  const colours = COLOURS[card.kind];
  const left = 22 * s;
  const room = 256 * s;
  const spacing = (em: number, size: number) => {
    ctx.letterSpacing = `${em * size}px`;
  };

  ctx.fillStyle = colours.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // The wordmark: "tip" white, "me" black on purple and lilac on black (800, 22px, −.03em).
  const wm = 22 * s;
  ctx.font = `800 ${wm}px ${font}`;
  spacing(-0.03, wm);
  const wmY = 24 * s + baseline(1.45 * wm, wm);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('tip', left, wmY);
  const tipWidth = ctx.measureText('tip').width;
  ctx.fillStyle = colours.me;
  ctx.fillText('me', left + tipWidth, wmY);

  // From the bottom up: the link, the counts, the amount, then the title (margin-top: auto).
  const small = 13 * s;
  const smallLine = 1.45 * small;
  const gap = 6 * s;
  const linkTop = height - 24 * s - smallLine;
  const countsTop = linkTop - gap - smallLine;
  ctx.font = `700 ${small}px ${font}`;
  spacing(0, small);
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.9;
  ctx.fillText(card.counts, left, countsTop + baseline(smallLine, small));
  ctx.fillText(
    `${host}/@${card.handle}${handleSuffix}`,
    left,
    linkTop + baseline(smallLine, small),
  );
  ctx.globalAlpha = 1;

  let titleBottom = countsTop - gap;
  if (card.amount) {
    // The amount (.lbig at 56px, line-height .8, margin 6px 0 2px): digits 800 at −.075em, extruded
    // by 14 copies each .0042em further down and right in --ex; the ₦ at .46em, 600, raised .7em,
    // not extruded. A long amount shrinks to fit, as the poster's giant number does.
    const { minus, digits } = card.amount;
    const sign = `${minus}₦`;
    const measure = (size: number) => {
      ctx.font = `600 ${size * 0.46}px ${font}`;
      spacing(0, size);
      const cur = ctx.measureText(sign).width + 0.08 * size * 0.46;
      ctx.font = `800 ${size}px ${font}`;
      spacing(-0.075, size);
      return cur + ctx.measureText(digits).width;
    };
    let size = 56 * s;
    const fits = room + 0.03 * size;
    const natural = measure(size);
    if (natural > fits) size = (size * fits) / natural;
    const boxBottom = countsTop - gap - 2 * s;
    const boxTop = boxBottom - 0.8 * size;
    const y = boxTop + baseline(0.8 * size, size);
    let x = left - 0.03 * size;

    ctx.font = `600 ${size * 0.46}px ${font}`;
    spacing(0, size);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(sign, x, y - 0.7 * size * 0.46);
    x += ctx.measureText(sign).width + 0.08 * size * 0.46;

    ctx.font = `800 ${size}px ${font}`;
    spacing(-0.075, size);
    ctx.fillStyle = colours.ex;
    for (let k = 14; k >= 1; k -= 1) {
      const d = k * 0.0042 * size;
      ctx.fillText(digits, x + d, y + d);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(digits, x, y);
    titleBottom = boxTop - 6 * s - gap;
  }

  // The title (26px, line-height 1.05, Manrope 500 at −.03em: the reference's landing type).
  const title = 26 * s;
  const titleLine = 1.05 * title;
  ctx.font = `500 ${title}px ${font}`;
  spacing(-0.03, title);
  ctx.fillStyle = '#ffffff';
  const lines = wrap(ctx, card.title, room);
  lines.forEach((line, index) => {
    const top = titleBottom - (lines.length - index) * titleLine;
    ctx.fillText(line, left, top + baseline(titleLine, title));
  });
  spacing(0, title);

  // The heart sticker (.sharecard .stk: 74px wide, top 44px, turned 12deg, with its drop shadow).
  // The reference hangs it 18px off the right edge; an image has no outside, so it sits whole
  // inside the corner instead.
  const box = 74 * s;
  const scale = box / 64;
  ctx.save();
  ctx.translate(width - 14 * s - box / 2, 44 * s + (60 * scale) / 2);
  ctx.rotate((12 * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.translate(-32, -30);
  ctx.save();
  ctx.translate(2, 2);
  ctx.scale(1.875, 1.875);
  const heart = new Path2D(HEART);
  const fill = ctx.createLinearGradient(1, 1, 19, 29);
  fill.addColorStop(0, '#c9a9ff');
  fill.addColorStop(0.45, '#7a32f9');
  fill.addColorStop(1, '#4a16b5');
  ctx.shadowColor = 'rgba(0,0,0,.28)';
  ctx.shadowOffsetY = (14 * s) / (scale * 1.875);
  ctx.shadowBlur = 18 * s;
  ctx.fillStyle = fill;
  ctx.fill(heart);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.stroke(heart);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(19, 17, 7, 4.5, (-28 * Math.PI) / 180, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.ellipse(43, 15, 3, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * The interface font stack for the card (Manrope, then the glyph fallback that draws ₦), loaded
 * before drawing: a canvas draws in a fallback face while a web font is still loading.
 */
export async function posterCardFont(): Promise<string> {
  const stack =
    getComputedStyle(document.documentElement)
      .getPropertyValue('--font-manrope')
      .trim() || 'Manrope, sans-serif';
  try {
    await Promise.all(
      ['500', '600', '700', '800'].map((weight) =>
        document.fonts.load(`${weight} 56px ${stack}`, 'tipme₦0123456789'),
      ),
    );
  } catch {
    // Drawn in whatever face is ready; the card still says the same.
  }
  return stack;
}
