import {
  BUSINESS_NOTE_TAGS,
  amountChange,
  amountLabel,
  busiestWords,
  countChange,
  missingWords,
  reportBeforeName,
  reportCount,
  reportMonthName,
  reportNaira as naira,
  reportName,
  thanBefore,
  type BusinessReport,
  type ReportPlace,
  type ShownOrHidden,
} from '@tipme/contracts';
import type { ReportQuotes } from '@tipme/database';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import {
  countWords,
  lookAt,
  placeTitle,
  reportSpanName,
  reportTitle,
} from './words.js';

// A business's report as a PDF (Business Pro, board batch 49): the totals on the first page, then a page
// for each place. Headings are in Manrope, as on the website; anything Manrope has no letter for (₦,
// Ṣ, Ọ, Ɗ) and all running text are in Inter, which has them all. The same report gives the same bytes.

/** The board draws the page 794 wide, as CSS does; A4 is 595 points. */
const k = (px: number) => px * 0.75;
const SIDE = k(52);
const PURPLE = '#6A22E6';
const PALE = '#CDB8F7';
const TINT = '#EFE7FF';
const RULE = '#E3DCEE';
const INK = '#1D1B20';
const QUIET = '#5C5666';
const DEEP = '#3C0F8F';
const FOOT = k(64);

const asset = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../assets/${name}`, import.meta.url)),
  );
let files: Record<
  'inter' | 'interBold' | 'semi' | 'bold' | 'logo',
  Buffer
> | null = null;
/** Read once, on the first report. */
const assets = () =>
  (files ??= {
    inter: asset('fonts/Inter-400.ttf'),
    interBold: asset('fonts/Inter-700.ttf'),
    semi: asset('fonts/Manrope-SemiBold.ttf'),
    bold: asset('fonts/Manrope-Bold.ttf'),
    logo: asset('brand/tipme-wordmark-white.png'),
  });

/** Letters every Manrope file here has (test/business-report-file.test.mjs checks each one). */
export const IN_MANROPE =
  /^[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]*$/;

const TAG = new Map<string, string>(
  BUSINESS_NOTE_TAGS.map(({ id, label }) => [id, label]),
);
/** "14 November", never split over two lines. */
const dayName = (date: string) =>
  `${Number(date.slice(8, 10))}\u00a0${reportMonthName(date.slice(0, 7))}`;
const numberOf = (shown: ShownOrHidden) => ('n' in shown ? shown.n : null);

export interface ReportExtras {
  businessName: string;
  quotes: ReportQuotes;
}

export const renderBusinessReportPdf = (
  report: BusinessReport,
  extras: ReportExtras,
  now: Date,
): Promise<Buffer> =>
  drawBusinessReportPdf(report, extras, now, { compress: true });

/** `compress: false` is for tests, so the words the PDF draws can be read back. */
export async function drawBusinessReportPdf(
  report: BusinessReport,
  extras: ReportExtras,
  now: Date,
  options: { compress: boolean },
): Promise<Buffer> {
  const { inter, interBold, semi, bold, logo } = assets();
  const doc = new PDFDocument({
    size: 'A4',
    compress: options.compress,
    font: fileURLToPath(
      new URL('../../../assets/fonts/Inter-400.ttf', import.meta.url),
    ),
    margin: 0,
    bufferPages: true,
    lang: 'en-NG',
    info: {
      Title: `${reportName(report)} - ${extras.businessName}`.normalize('NFC'),
      Author: 'TipMe',
      Creator: 'TipMe',
      Producer: 'TipMe',
      CreationDate: now,
    },
  });
  doc.registerFont('text', inter);
  doc.registerFont('textBold', interBold);
  doc.registerFont('semi', semi);
  doc.registerFont('bold', bold);
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const width = doc.page.width - SIDE * 2;
  const bottom = doc.page.height - FOOT;
  let y = 0;

  type Face = 'text' | 'strong' | 'semi' | 'bold';
  interface Put {
    size: number;
    face?: Face;
    color?: string;
    w?: number;
    align?: 'left' | 'right' | 'center';
    /** Cut with an ellipsis after this many lines. */
    lines?: number;
    gap?: number;
  }
  const set = (text: string, { size, face = 'text', color = INK }: Put) => {
    const words = text.normalize('NFC');
    doc
      .font(
        face === 'text'
          ? 'text'
          : face !== 'strong' && IN_MANROPE.test(words)
            ? face
            : 'textBold',
      )
      .fontSize(k(size))
      .fillColor(color);
    return words;
  };
  const boxOf = (p: Put) => ({
    width: p.w ?? width,
    align: p.align ?? ('left' as const),
    lineGap: p.gap ?? k(3),
  });
  /** The height text takes, in the lines it may have. */
  const heightOf = (text: string, p: Put) => {
    const words = set(text, p);
    const full = doc.heightOfString(words, boxOf(p));
    return p.lines
      ? Math.min(full, p.lines * doc.heightOfString('X', boxOf(p)))
      : full;
  };
  /** Writes text at a place and says how tall it was. */
  const put = (text: string, x: number, at: number, p: Put) => {
    const height = heightOf(text, p);
    doc.text(set(text, p), x, at, {
      ...boxOf(p),
      ...(p.lines ? { height: height + 0.1, ellipsis: true } : {}),
    });
    return height;
  };
  const bar = (x: number, at: number, w: number, h: number, color: string) => {
    if (w > 0)
      doc.roundedRect(x, at, w, h, Math.min(k(4), w / 2, h / 2)).fill(color);
  };
  const rule = (at: number, x = SIDE, w = width) =>
    doc
      .moveTo(x, at)
      .lineTo(x + w, at)
      .lineWidth(0.75)
      .strokeColor(RULE)
      .stroke();

  const head = (title: string, sub: string) => {
    const t: Put = {
      size: 40,
      face: 'semi',
      color: '#FFFFFF',
      gap: 0,
      lines: 3,
    };
    const s: Put = { size: 17, color: '#FFFFFF', lines: 2 };
    const height =
      k(32 + 40 + 28 + 8 + 34) + heightOf(title, t) + heightOf(sub, s);
    doc.rect(0, 0, doc.page.width, height).fill(PURPLE);
    doc.image(logo, SIDE, k(32), { height: k(40) });
    put(extras.businessName, SIDE + width * 0.4, k(43), {
      size: 14,
      face: 'bold',
      color: '#FFFFFF',
      w: width * 0.6,
      align: 'right',
      lines: 1,
    });
    const at = k(32 + 40 + 28);
    put(sub, SIDE, at + put(title, SIDE, at, t) + k(8), s);
    y = height + k(34);
  };
  const room = (height: number) => {
    if (y + height <= bottom) return;
    doc.addPage();
    y = k(44);
  };
  /** A section's heading. `sectionRoom` first keeps it with what follows. */
  const section = (title: string, x = SIDE, w = width) => {
    y += put(title, x, y, { size: 18, face: 'bold', w, lines: 2 }) + k(12);
  };
  const sectionRoom = (next: number) => room(k(38) + next);
  const say = (text: string, x = SIDE, w = width) => {
    y += k(8) + put(text, x, y + k(8), { size: 14.5, color: QUIET, w });
  };
  /** A word and its number on a line between rules. */
  const row = (
    label: string,
    value: string,
    x: number,
    w: number,
    at: number,
    beside?: string,
  ) => {
    rule(at, x, w);
    const right = beside === undefined ? w * 0.42 : w * 0.3;
    const labelWidth = w - right - (beside === undefined ? 0 : w * 0.16);
    const height = put(label, x, at + k(8), {
      size: 14.5,
      w: labelWidth - k(10),
      lines: 2,
    });
    put(value, x + labelWidth, at + k(8), {
      size: 14.5,
      face: 'strong',
      w: right,
      align: 'right',
      lines: 2,
    });
    if (beside !== undefined)
      put(beside, x + labelWidth + right, at + k(8), {
        size: 13.5,
        color: QUIET,
        w: w * 0.16,
        align: 'right',
        lines: 2,
      });
    return height + k(16);
  };

  const before = report.before ? reportBeforeName(report.before) : null;
  const now_ = report.from === report.to ? reportMonthName(report.to) : 'Now';
  const several = report.places.length > 1;

  const tiles = () => {
    const shows = 'totalMinor' in report.amount;
    const w = shows ? (width - k(16)) / 2 : width;
    const tile = (
      x: number,
      label: string,
      value: string,
      small: string | null,
    ) => {
      doc.roundedRect(x, y, w, k(132), k(18)).fill(TINT);
      put(label, x + k(24), y + k(20), { size: 14.5, w: w - k(48), lines: 1 });
      put(value, x + k(24), y + k(44), {
        size: value.length > 13 ? 28 : 38,
        face: 'strong',
        w: w - k(48),
        lines: 1,
        gap: 0,
      });
      if (small)
        put(small, x + k(24), y + k(99), {
          size: 14.5,
          w: w - k(40),
          lines: 1,
        });
    };
    tile(
      SIDE,
      'Tips from customers',
      countWords(report.tips),
      thanBefore(countChange(report.tips, report.tipsBefore), report),
    );
    if ('totalMinor' in report.amount)
      tile(
        SIDE + w + k(16),
        amountLabel(report),
        naira(report.amount.totalMinor),
        thanBefore(amountChange(report.amount, report.amountBefore), report),
      );
    y += k(132);
    const missing = missingWords(report.amount);
    if (missing) say(missing);
    y += k(36);
  };

  const placesPart = () => {
    const most = Math.max(
      1,
      ...report.places.flatMap((place) => [
        numberOf(place.tips) ?? 0,
        (place.before && numberOf(place.before)) ?? 0,
      ]),
    );
    sectionRoom(k(80));
    section('Tips at each place');
    const name = k(200);
    const right = k(140);
    const bars = width - name - right - k(40);
    const counted = k(74);
    for (const place of report.places) {
      const label: Put = { size: 16, face: 'bold', w: name, lines: 3 };
      const height = Math.max(k(66), heightOf(place.name, label) + k(28));
      room(height);
      rule(y);
      put(place.name, SIDE, y + k(14), label);
      const x = SIDE + name + k(20);
      const line = (
        shown: ShownOrHidden,
        at: number,
        color: string,
        strong: boolean,
      ) => {
        bar(
          x,
          at,
          ((bars - counted) * (numberOf(shown) ?? 0)) / most,
          k(14),
          color,
        );
        put(countWords(shown), x + bars - counted + k(8), at - k(3), {
          size: numberOf(shown) === null ? 11.5 : 13.5,
          ...(strong ? { face: 'strong' as const } : {}),
          w: counted,
          lines: 1,
        });
      };
      line(place.tips, y + k(16), PURPLE, true);
      if (place.before) line(place.before, y + k(36), PALE, false);
      if ('totalMinor' in place.amount) {
        put(naira(place.amount.totalMinor), SIDE + width - right, y + k(14), {
          size: 16,
          face: 'strong',
          w: right,
          align: 'right',
          lines: 1,
        });
        put(
          place.amount.missing
            ? 'from most tips'
            : report.shared
              ? 'after TipMe’s fee'
              : 'kept by staff',
          SIDE + width - right,
          y + k(36),
          { size: 13.5, color: QUIET, w: right, align: 'right', lines: 1 },
        );
      }
      y += height;
    }
    rule(y);
    if (before) {
      y += k(10);
      const key = (x: number, color: string, text: string) => {
        doc.roundedRect(x, y + k(3), k(11), k(11), k(3)).fill(color);
        put(text, x + k(18), y, { size: 13.5, w: k(260), lines: 1 });
        doc.font('text').fontSize(k(13.5));
        return x + k(18) + doc.widthOfString(text) + k(18);
      };
      key(
        key(SIDE, PURPLE, now_ === 'Now' ? reportSpanName(report) : now_),
        PALE,
        before,
      );
      y += k(18);
    }
    y += k(36);
  };

  const busiestPart = () => {
    const places = report.places.filter((place) => place.busiest);
    if (places.length === 0) return;
    sectionRoom(k(40));
    section('When it was busiest');
    for (const place of places) {
      room(k(54));
      y += row(place.name, busiestWords(place.busiest!), SIDE, width, y);
    }
    y += k(36);
  };

  /** Up to three, side by side. */
  const columns = (
    items: {
      height: (w: number) => number;
      draw: (x: number, w: number, h: number) => void;
    }[],
  ) => {
    const w = (width - k(32)) / 3;
    const height = Math.max(...items.map((item) => item.height(w)));
    items.forEach((item, index) =>
      item.draw(SIDE + index * (w + k(16)), w, height),
    );
    y += height + k(36);
  };
  const lookPart = () => {
    const found = lookAt(report);
    if (found.length === 0) return;
    sectionRoom(k(110));
    section('What to look at');
    const t: Put = { size: 16, face: 'bold', lines: 3 };
    const b: Put = { size: 14.5 };
    columns(
      found.map(({ title, text }) => ({
        height: (w) =>
          k(14) +
          heightOf(title, { ...t, w }) +
          k(2) +
          heightOf(text, { ...b, w }),
        draw: (x, w) => {
          doc.rect(x, y, w, k(3)).fill(PURPLE);
          const at = y + k(14);
          put(text, x, at + put(title, x, at, { ...t, w }) + k(2), { ...b, w });
        },
      })),
    );
  };

  const daysAndPraise = (place: ReportPlace) => {
    const w = (width - k(40)) / 2;
    const praised = place.praised.slice(0, 5);
    const counts = place.byDay.map(numberOf);
    const most = Math.max(1, ...counts.map((n) => n ?? 0));
    const top = [...counts].map((n) => n ?? 0).sort((a, b) => b - a)[1] ?? 0;
    sectionRoom(k(200));
    const start = y;
    section('Tips by day', SIDE, w);
    const each = (w - k(48)) / 7;
    const base = y + k(128);
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((day, index) => {
      const x = SIDE + index * (each + k(8));
      const n = counts[index] ?? null;
      const h = (k(104) * (n ?? 0)) / most;
      bar(
        x,
        base - h,
        each,
        h,
        n !== null && n >= top && n > 0 ? PURPLE : PALE,
      );
      put(n === null ? 'Under 3' : reportCount(n), x - k(6), base - h - k(20), {
        size: n === null ? 10 : 13.5,
        ...(n === null ? {} : { face: 'strong' as const }),
        w: each + k(12),
        align: 'center',
        lines: 1,
      });
      put(day, x - k(6), base + k(6), {
        size: 13.5,
        w: each + k(12),
        align: 'center',
        lines: 1,
      });
    });
    const left = base + k(30);
    y = start;
    const x = SIDE + w + k(40);
    section('What customers praised', x, w);
    for (const { tag, n } of praised)
      y += row(TAG.get(tag) ?? tag, reportCount(n), x, w, y);
    say(
      praised.length > 0
        ? 'Customers can pick a word when they tip.'
        : 'A word shows here once 3 customers have picked it.',
      x,
      w,
    );
    y = Math.max(y, left) + k(36);
  };

  const quotesPart = (place: ReportPlace) => {
    const quotes = extras.quotes.get(place.locationId) ?? [];
    if (quotes.length === 0) return;
    const q: Put = { size: 15.5, face: 'bold', color: DEEP };
    const by: Put = { size: 13.5, color: INK, lines: 2 };
    const about = (one: (typeof quotes)[number]) =>
      `About ${one.shownName}, ${dayName(one.date)}`;
    sectionRoom(k(170));
    section('In their own words');
    columns(
      quotes.map((one) => ({
        height: (w) =>
          k(42) +
          heightOf(one.body, { ...q, w: w - k(36) }) +
          heightOf(about(one), { ...by, w: w - k(36) }),
        draw: (x, w, h) => {
          doc.roundedRect(x, y, w, h, k(16)).fill(TINT);
          put(one.body, x + k(18), y + k(16), { ...q, w: w - k(36) });
          const small = { ...by, w: w - k(36) };
          put(
            about(one),
            x + k(18),
            y + h - k(16) - heightOf(about(one), small),
            small,
          );
        },
      })),
    );
  };

  const peoplePart = (place: ReportPlace) => {
    sectionRoom(k(90));
    section('Tips for each person');
    if (place.people.length === 0) {
      y -= k(8);
      say(
        place.peopleHidden
          ? 'Each person’s count can’t be shown here without giving someone’s away.'
          : 'Nobody who works here now was tipped.',
      );
      return;
    }
    for (const person of place.people) {
      room(k(54));
      y += row(
        person.shownName,
        countWords(person.tips),
        SIDE,
        width,
        y,
        person.before ? countWords(person.before) : undefined,
      );
    }
    room(k(50));
    say(
      `${before ? `${now_ === 'Now' ? 'These months' : now_} in bold, ${before} beside it. ` : ''}This is how many tips each person got, not how much.`,
    );
  };

  const placeLine = (place: ReportPlace) => {
    const than = thanBefore(countChange(place.tips, place.before), report);
    const tips = `${countWords(place.tips)} tips${than ? `, ${than[0]!.toLowerCase()}${than.slice(1)}` : ''}.`;
    return 'totalMinor' in place.amount
      ? `${tips} ${report.shared ? `${naira(place.amount.totalMinor)} after TipMe’s fee` : `Staff kept ${naira(place.amount.totalMinor)}`}${place.amount.missing ? ', from most of them' : ''}.`
      : tips;
  };

  const which = several
    ? report.places.length === 2
      ? 'Both places'
      : `All ${report.places.length} places`
    : (report.places[0]?.name ?? extras.businessName);
  head(
    reportTitle(report),
    before ? `${which}, compared with ${before}` : which,
  );
  tiles();
  if (several) {
    placesPart();
    busiestPart();
    lookPart();
  }
  for (const place of report.places) {
    if (several) {
      doc.addPage();
      head(placeTitle(place, report), placeLine(place));
    } else if (place.busiest) {
      busiestPart();
    }
    daysAndPraise(place);
    quotesPart(place);
    peoplePart(place);
  }

  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const at = doc.page.height - k(44);
    const foot: Put = { size: 12.5, color: QUIET, lines: 1 };
    put(
      'Counts come from tips that were paid. Amounts are after TipMe’s fee.',
      SIDE,
      at,
      { ...foot, w: width - k(80) },
    );
    put(`${index + 1} of ${range.count}`, SIDE + width - k(80), at, {
      ...foot,
      w: k(80),
      align: 'right',
    });
  }
  doc.end();
  return done;
}
