// Measures every template word in the real Studio Inter and prints (or, with --check, verifies)
// the constants in packages/contracts/src/template-copy.ts and tip-pill.ts, plus the length caps of
// docs/superpowers/specs/2026-11-28-page-templates-design.md §7.3 (link label <= 152 px at 15 px
// 600, tip line <= 168 px at Creator's 17 px 650; 22 and 20 characters).
//
//   pnpm --filter @tipme/contracts build && node scripts/measure-template-copy.mjs [--check]
//
// Method (ruling P-9): the font file loaded by @font-face, a DOM span per string with the real
// element's tabular-nums and letter-spacing -0.01em, white-space: pre. Never canvas measureText
// on an unloaded font: that measures the fallback face.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
// The words and their widths, and the pill's glyph widths (tip-pill.js, ruling T4-c).
const copy = {
  ...(await import(
    new URL('../packages/contracts/dist/template-copy.js', import.meta.url)
  )),
  ...(await import(
    new URL('../packages/contracts/dist/tip-pill.js', import.meta.url)
  )),
};
const check = process.argv.includes('--check');
const TOLERANCE = 0.5;

const font = readFileSync(
  `${root}apps/web/public/fonts/studio/inter-400-800.woff2`,
).toString('base64');
// Unhinted advances, as tests/e2e/template-measure.spec.ts measures: on Linux, headless Chromium's
// default full hinting rounds every glyph to a whole pixel (2-6% wider). Ignored off Linux.
const browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
const page = await browser.newPage();
await page.setContent(
  `<style>@font-face{font-family:SI;src:url(data:font/woff2;base64,${font});font-weight:400 800}
span{font-family:SI;white-space:pre;position:absolute;font-variant-numeric:tabular-nums lining-nums;letter-spacing:-0.01em}</style>`,
);
const measure = (size, weight, strings) =>
  page.evaluate(
    async ([size, weight, strings]) => {
      await document.fonts.load(`${weight} ${size}px SI`);
      return strings.map((text) => {
        const s = document.createElement('span');
        s.style.fontSize = `${size}px`;
        s.style.fontWeight = String(weight);
        s.textContent = text;
        document.body.append(s);
        const w = s.getBoundingClientRect().width;
        s.remove();
        return w;
      });
    },
    [size, weight, strings],
  );
const r2 = (n) => Math.round(n * 100) / 100;

const tipIds = Object.keys(copy.TEMPLATE_COPY.tip);
const lines = tipIds.map((id) => copy.TEMPLATE_COPY.tip[id].line);
const pill = await measure(17, 600, lines);
const creatorLine = await measure(17, 650, lines);
const glyphs = await measure(17, 600, [
  '0'.repeat(20),
  '₦'.repeat(20),
  ','.repeat(20),
  ' · ',
  'Send a ',
  ' tip',
]);
const measured = {
  width: Object.fromEntries(tipIds.map((id, i) => [id, r2(pill[i])])),
  naira: r2(glyphs[1] / 20),
  digit: r2(glyphs[0] / 20),
  mark: r2(glyphs[2] / 20),
  separator: r2(glyphs[3]),
  sendFrame: r2(glyphs[4] + glyphs[5]),
};

const linkIds = Object.keys(copy.TEMPLATE_COPY.link);
const rows = await measure(
  15,
  600,
  linkIds.map((id) => copy.TEMPLATE_COPY.link[id]),
);

let failures = 0;
const note = (s) => console.log(s);
for (const [i, id] of linkIds.entries()) {
  const text = copy.TEMPLATE_COPY.link[id];
  if (rows[i] > 152 || text.length > 22) {
    failures += 1;
    note(
      `CAP link ${id} "${text}": ${r2(rows[i])} px (cap 152), ${text.length} chars (cap 22)`,
    );
  }
}
for (const [i, id] of tipIds.entries())
  if (creatorLine[i] > 168 || lines[i].length > 20) {
    failures += 1;
    note(
      `CAP tip ${id} "${lines[i]}": ${r2(creatorLine[i])} px at 650 (cap 168), ${lines[i].length} chars (cap 20)`,
    );
  }
note(
  `widest link: ${r2(Math.max(...rows))} px; widest tip line at 650: ${r2(Math.max(...creatorLine))} px`,
);

if (!check) {
  note(JSON.stringify(measured, null, 2));
} else {
  const off = (name, got, want) => {
    if (Math.abs(got - want) > TOLERANCE) {
      failures += 1;
      note(`DRIFT ${name}: measured ${got}, constant ${want}`);
    }
  };
  for (const id of tipIds)
    off(`TIP_LABEL_WIDTH.${id}`, measured.width[id], copy.TIP_LABEL_WIDTH[id]);
  off('AMOUNT_GLYPH.naira', measured.naira, copy.AMOUNT_GLYPH.naira);
  off('AMOUNT_GLYPH.digit', measured.digit, copy.AMOUNT_GLYPH.digit);
  off('AMOUNT_GLYPH.mark', measured.mark, copy.AMOUNT_GLYPH.mark);
  off('TIP_SEPARATOR_WIDTH', measured.separator, copy.TIP_SEPARATOR_WIDTH);
  off(
    'SEND_A_TIP_FRAME_WIDTH',
    measured.sendFrame,
    copy.SEND_A_TIP_FRAME_WIDTH,
  );
  note(
    failures
      ? `${failures} problem(s)`
      : 'all constants within 0.5 px, all caps held',
  );
}
await browser.close();
process.exitCode = failures ? 1 : 0;
