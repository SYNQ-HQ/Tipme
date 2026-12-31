import type { QrFormatId } from '@/app/dashboard/qr/formats/formats';

/**
 * The sheet that is printed, as one page of HTML: the website's own (dashboard-redesign-print.css over
 * dashboard.css, and the words of formats.tsx), size for size. The preview on the screen is the same page,
 * smaller. test/qr-print.test.tsx reads those files and fails if the measures or words part ways.
 */
export type Shape = QrFormatId | 'a6';

export interface SheetInput {
  shape: Shape;
  /** The code: a free style's vector, or a Pro design's picture as an address holding its bytes. */
  code: { svg: string } | { picture: string };
  card: { card: string; text: string };
  handle: string;
  name: string;
  role: string | null;
  /** The link without `https://`, as printed. */
  label: string;
  lettered: boolean;
}

interface Measures {
  /** Width of the sheet on paper, in millimetres, and its shape (width over height). */
  mm: number;
  aspect: number;
  /** The paper it is printed on, in millimetres, and the edge kept clear. */
  page: readonly [width: number, height: number];
  margin: number;
  cut?: true;
}
const A6 = { page: [105, 148], margin: 6 } as const;
const PLAIN: Measures = { mm: 93, aspect: 105 / 148, ...A6 };
const MEASURES: Partial<Record<Shape, Measures>> = {
  tent: { mm: 80, aspect: 105 / 148, cut: true, ...A6 },
  receipt: { mm: 60, aspect: 68 / 140, cut: true, ...A6 },
  lock: { mm: 70, aspect: 60 / 115, ...A6 },
  sticker: { mm: 80, aspect: 1, page: [80, 80], margin: 0 },
  business: { mm: 90, aspect: 90 / 55, page: [90, 55], margin: 0 },
};
export const measuresOf = (shape: Shape): Measures => MEASURES[shape] ?? PLAIN;

const safe = (words: string) =>
  words.replace(
    /[&<>"']/g,
    (one) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        one
      ] ?? '',
  );

/** Only for a code drawn here or by our own server: never words a person typed. */
const codeOf = ({ code }: SheetInput) =>
  `<div class="code">${'svg' in code ? code.svg : `<img src="${code.picture}" alt="">`}</div>`;
const line = (kind: string, words: string) =>
  `<p class="${kind}">${safe(words)}</p>`;
const plate = (input: SheetInput) =>
  `<div class="plate">${codeOf(input)}</div>`;

/** The ring holds about 70 characters round, so a long name is cut with an ellipsis. */
const ring = (name: string) =>
  name.length > 12 ? `${name.slice(0, 11).trimEnd()}…` : name;

const FORMATS: Record<QrFormatId, (input: SheetInput) => string> = {
  counter: (i) =>
    line('ask', 'Enjoyed the service?') +
    line('title', `Scan to tip ${i.name}`) +
    plate(i) +
    line('', i.label),
  poster: (i) =>
    line('title', i.name) +
    line('', `${i.role ? `${i.role}. ` : ''}A thank you goes a long way.`) +
    `<div class="foot"><p>Scan to send a tip.<br>No account needed.</p>${codeOf(i)}</div>`,
  sticker: (i) => {
    const round = safe(`Scan to tip ${ring(i.name)} on TipMe.`);
    return `<svg class="ring" viewBox="0 0 390 390"><defs><path id="ring" d="M195 195m-168 0a168 168 0 1 1 336 0a168 168 0 1 1 -336 0"/></defs><text fill="#fff" font-size="20" font-weight="700" letter-spacing="3"><textPath href="#ring">${round} ${round}</textPath></text></svg>${plate(i)}`;
  },
  ticket: (i) =>
    line('title', 'A ticket to leave a tip') +
    `<div class="tear">${codeOf(i)}</div>` +
    line('link', i.label),
  receipt: (i) =>
    line('title', 'Thanks for visiting') +
    line('', `Service by ${i.name}`) +
    line('rule', 'Enjoyed it? Leave a tip.') +
    codeOf(i) +
    line('last', i.label),
  lock: (i) =>
    line('title', i.name) + line('', 'Show this to get tipped') + plate(i),
  business: (i) =>
    `<div class="text">${line('title', i.name)}${i.role ? line('', i.role) : ''}${line('', i.label)}</div>${plate(i)}`,
  tent: (i) =>
    line('', 'Scan to tip') +
    codeOf(i) +
    line('title', i.name) +
    line('', i.label),
  hang: (i) =>
    `<span class="hole"></span>${line('title', `Scan to tip ${i.name}`)}${plate(i)}`,
};

/** A free style: the square card, and the link under it. */
const free = (i: SheetInput) =>
  `<div class="card${i.lettered ? '' : ' bare'}">${
    i.lettered ? line('scan', 'Scan to tip') : ''
  }${codeOf(i)}${i.lettered ? line('name', `@${i.handle}`) : ''}</div>${
    i.lettered ? line('under', i.label) : ''
  }`;

/** The page is a pixel short, so that rounding never prints a second, empty one. `w(5)` is 5% of the sheet's width, `h(5)` of its height: the website's cqw and cqh. */
function style(input: SheetInput, px: number): string {
  const { shape, card, handle } = input;
  const m = measuresOf(shape);
  const mm = (n: number) => `${+(n * px).toFixed(2)}px`;
  const w = (n: number) => mm((m.mm * n) / 100);
  const h = (n: number) => mm((m.mm / m.aspect) * (n / 100));
  const pro = 'picture' in input.code;
  // The card of a free style fills the sheet inside its 5% edge; on a sticker, 80% of that.
  const side = shape === 'sticker' ? 72 : 90;
  const c = (n: number) => w((side * n) / 100);
  const name = Math.min(6, 92 / ((handle.length + 1) * 0.6));
  const base = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{overflow:hidden;background:transparent;-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{width:${mm(m.page[0])};height:${+(m.page[1] * px - 1).toFixed(2)}px;padding-top:${mm(m.margin + (m.cut ? 4 : 0))};color:#000;font-family:-apple-system,Roboto,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;width:${w(100)};height:${h(100)};margin:0 auto;overflow:hidden;background:#fff;text-align:center${m.cut ? `;outline:${mm(0.3)} dashed #000;outline-offset:${mm(3)}` : ''}}
.code{width:100%;line-height:0}
.code svg,.code img{display:block;width:100%;height:auto}`;
  if (!pro)
    return `${base}
.sheet{gap:${h(shape === 'sticker' ? 2 : 4)};padding:${w(5)}}
.card{display:flex;flex:none;flex-direction:column;align-items:center;justify-content:center;width:${c(100)};height:${c(100)};border-radius:${c(5)};box-shadow:inset 0 0 0 1px #0000001a;background:${card.card};color:${card.text}}
.card p{max-width:94%;font-weight:700;letter-spacing:-.03em;line-height:1.1;white-space:nowrap}
.card .code{flex:none;width:${c(66)};overflow:hidden;border-radius:${c(66 * 0.07)};background:#fff}
.bare .code{width:${c(84)};border-radius:${c(84 * 0.07)}}
.scan{margin-bottom:${c(4)};font-size:${c(7)}}
.name{margin-top:${c(4)};font-size:${c(name)}}
.under{max-width:100%;font-weight:600;font-size:${w(4.6)};line-height:1.25;overflow-wrap:anywhere}`;
  const pros = `
.sheet{padding:${w(5)};font-size:${w(4.8)}}
p{max-width:100%;margin:${h(1.2)} 0;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
.title{display:-webkit-box;overflow:hidden;font-weight:700;font-size:${w(9.5)};letter-spacing:-.045em;line-height:1.08;-webkit-box-orient:vertical;-webkit-line-clamp:3}
.plate{width:${w(70)};margin:${h(2)} 0;padding:${w(1.5)};border-radius:${w(4)};background:#fff}`;
  const own: Record<QrFormatId, string> = {
    counter: '.sheet{background:#7a32f9;color:#fff}',
    poster: `.sheet{align-items:flex-start;justify-content:flex-start;padding:${w(8)};text-align:left}
.title{font-size:${w(15)}}
.foot{display:flex;align-items:flex-end;justify-content:space-between;gap:${w(4)};width:100%;margin-top:auto}
.foot .code{flex:none;width:${w(42)}}`,
    sticker: `.sheet{padding:0;border-radius:50%;background:#000;color:#fff}
.ring{position:absolute;inset:0;width:100%;height:100%}
.plate{width:${w(54)};margin:0}`,
    ticket: `.sheet{justify-content:flex-start;padding:0;border-radius:${w(5)}}
.title{display:block;align-self:stretch;margin:0;padding:${h(4)} ${w(6)};background:#4d16a8;color:#fff;font-size:${w(8.6)};text-align:left}
.tear{align-self:stretch;padding:${w(5)} ${w(12)} ${w(1)};border-top:2px dashed #00000050}
.link{padding:0 ${w(5)}}`,
    receipt: `.sheet{font-family:'Courier New',monospace;font-size:${w(5.6)}}
.rule{align-self:stretch;padding-top:${h(2)};border-top:1px dashed #000}
.last{align-self:stretch;padding-top:${h(2)}}
.code{width:${w(80)}}`,
    lock: `.sheet{justify-content:flex-start;padding-top:${h(12)};border:${w(2.5)} solid #000;border-radius:${w(11)};background:#1f4d3a;color:#fff}
.plate{width:${w(74)};margin-top:auto;margin-bottom:${h(10)}}`,
    business: `.sheet{flex-direction:row;gap:${w(4)};border-radius:${w(3)};background:#000;color:#fff;font-size:${w(4)};text-align:left}
.text{flex:1;min-width:0}
.title{font-size:${w(8)}}
.plate{flex:none;width:${w(40)};margin:0;border-radius:${w(3)}}`,
    tent: `.code{width:${w(72)}}`,
    hang: `.sheet{padding-top:${h(10)};border-radius:${w(7)};background:#7a32f9;color:#fff}
.hole{position:absolute;top:${h(4)};width:${w(16)};height:${w(5)};border-radius:999px;background:#fff}`,
  };
  return `${base}${pros}
${own[shape as QrFormatId]}`;
}

/** `px`: how many of the page's own pixels a millimetre is. */
export function sheetHtml(input: SheetInput, px: number): string {
  const { page } = measuresOf(input.shape);
  const inside =
    'picture' in input.code
      ? FORMATS[input.shape as QrFormatId](input)
      : free(input);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><style>@page{size:${page[0]}mm ${page[1]}mm;margin:0}${style(input, px)}</style></head><body><div class="sheet">${inside}</div></body></html>`;
}
