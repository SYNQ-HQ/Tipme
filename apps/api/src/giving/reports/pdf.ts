import { GIVING_COPY } from '@tipme/contracts/copy';
import type { GivingReport } from '@tipme/database';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import {
  givingReportTables,
  isMoney,
  nairaText,
  reportFacts,
  reportTitle,
  type ReportCell,
  type ReportTable,
} from './report-data.js';

// TipMe Giving, Task 15 (spec §6.5): a report as PDF, drawn with pdfkit from the same tables as the
// Excel file (report-data.ts). It takes a GivingReport only, a type with no email field, so the
// PDF can never print a giver's contact (ruling G-R18). Text is set in Inter, embedded and subset,
// because Nigerian names need letters a standard PDF font lacks (Ɗ Ƙ Ɓ, Ṣ Ọ, tone marks) and
// money needs ₦ (the 17 Nov typography decision). The two TTFs in `assets/fonts` are static 400
// and 700 instances of the site's own `Inter-400-700.woff2` (see the component register); pdfkit
// can't subset WOFF2. A fixed creation date (the report's own time) and fontkit's deterministic
// subsetting make the same report give the same bytes.

const F = GIVING_COPY.dashboard.reports.file;
const MARGIN = 48;
const PURPLE = '#7A32F9';
const INK = '#000000';
const QUIET = '#555555';
const RULE = '#D9D9D9';
const FOOTER_SPACE = 28;
const REGULAR = 'Inter';
const BOLD = 'Inter-Bold';

/** From `dist/giving/reports/` (or `src/…`) up to the package's `assets/fonts/`. */
const fontFile = (name: string) =>
  fileURLToPath(new URL(`../../../assets/fonts/${name}`, import.meta.url));

let fonts: { regular: Buffer; bold: Buffer } | null = null;
/** Read once, on the first report. */
function interFonts(): { regular: Buffer; bold: Buffer } {
  fonts ??= {
    regular: readFileSync(fontFile('Inter-400.ttf')),
    bold: readFileSync(fontFile('Inter-700.ttf')),
  };
  return fonts;
}

/** Text as written, composed (NFC), so names keep every letter and mark. */
const pdfText = (text: string) => text.normalize('NFC');

const cellText = (cell: ReportCell): string =>
  isMoney(cell) ? `₦${nairaText(cell.minor)}` : String(cell);

/**
 * Column widths across `width`: each column as wide as its widest text, the first (the name)
 * taking any room left; when they don't fit, the text columns shrink alike (amounts never do) and
 * long text ends in an ellipsis.
 */
function widths(
  doc: PDFKit.PDFDocument,
  table: ReportTable,
  width: number,
  size: number,
): number[] {
  const natural = table.columns.map((column, index) => {
    doc.font(BOLD).fontSize(size);
    let widest = doc.widthOfString(pdfText(headerText(column)));
    doc.font(REGULAR).fontSize(size);
    for (const row of table.rows)
      if (row.length === table.columns.length)
        widest = Math.max(
          widest,
          doc.widthOfString(pdfText(cellText(row[index] ?? ''))),
        );
    return widest + 8;
  });
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= width) {
    natural[0] = (natural[0] ?? 0) + width - total;
    return natural;
  }
  const money = natural.reduce(
    (sum, w, index) => sum + (table.columns[index]?.money ? w : 0),
    0,
  );
  const scale = Math.max(0, (width - money) / (total - money));
  return natural.map((w, index) =>
    table.columns[index]?.money ? w : w * scale,
  );
}

const headerText = (column: { label: string; money?: boolean }) =>
  column.money ? `${column.label} (₦)` : column.label;

/** The report as a PDF: a title, who and when, the totals, then each table, paged with a footer. */
export async function renderGivingReportPdf(
  report: GivingReport,
): Promise<Buffer> {
  return drawGivingReportPdf(report, { compress: true });
}

/**
 * The drawing itself. `compress: false` only for tests, so the text the PDF draws can be read back
 * (ruling G-R18): pdfkit compresses content streams otherwise.
 */
export async function drawGivingReportPdf(
  report: GivingReport,
  options: { compress: boolean },
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    compress: options.compress,
    // Inter from the start, so no standard font is ever set up.
    font: fontFile('Inter-400.ttf'),
    margin: MARGIN,
    bufferPages: true,
    info: {
      Title: pdfText(`${reportTitle(report)} - ${report.organisationName}`),
      Author: 'TipMe Giving',
      Creator: 'TipMe Giving',
      Producer: 'TipMe Giving',
      CreationDate: new Date(report.generatedAt),
    },
  });
  const { regular, bold } = interFonts();
  doc.registerFont(REGULAR, regular);
  doc.registerFont(BOLD, bold);
  doc.font(REGULAR);
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = MARGIN;
  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - FOOTER_SPACE;
  const room = (height: number) => {
    if (doc.y + height > bottom()) doc.addPage();
  };

  // Title, organisation, period.
  doc
    .font(BOLD)
    .fontSize(20)
    .fillColor(PURPLE)
    .text(pdfText(reportTitle(report)), left, MARGIN, { width });
  doc.moveDown(0.4);
  doc.font(REGULAR).fontSize(10).fillColor(INK);
  for (const [label, value] of reportFacts(report))
    doc
      .font(BOLD)
      .text(`${pdfText(label)}: `, { continued: true, width })
      .font(REGULAR)
      .text(pdfText(value));
  doc.moveDown(0.8);

  // Totals, side by side.
  const stats: [string, string][] = [
    [F.total, `₦${nairaText(report.totalMinor)}`],
    [F.count, String(report.count)],
    [F.average, `₦${nairaText(report.averageMinor)}`],
  ];
  const statWidth = width / stats.length;
  const statTop = doc.y;
  stats.forEach(([label, value], index) => {
    const x = left + index * statWidth;
    doc
      .font(REGULAR)
      .fontSize(9)
      .fillColor(QUIET)
      .text(pdfText(label), x, statTop, { width: statWidth - 8 });
    doc
      .font(BOLD)
      .fontSize(14)
      .fillColor(INK)
      .text(pdfText(value), x, statTop + 13, { width: statWidth - 8 });
  });
  doc.x = left;
  doc.y = statTop + 36;
  doc
    .font(REGULAR)
    .fontSize(9)
    .fillColor(QUIET)
    .text(pdfText(F.confirmedOnly), left, doc.y, { width });
  doc.moveDown(1);

  // The breakdowns and transactions: every table after the summary one.
  for (const table of givingReportTables(report).slice(1)) {
    const small = table.columns.length > 5;
    const size = small ? 7.5 : 9;
    const rowHeight = size + 6;
    const cols = widths(doc, table, width, size);
    const header = () => {
      let x = left;
      const y = doc.y;
      doc.font(BOLD).fontSize(size).fillColor(QUIET);
      table.columns.forEach((column, index) => {
        const w = cols[index] ?? 0;
        doc.text(pdfText(headerText(column)), x + 2, y, {
          width: w - 4,
          height: rowHeight,
          align: column.money ? 'right' : 'left',
          lineBreak: false,
          ellipsis: true,
        });
        x += w;
      });
      doc
        .moveTo(left, y + rowHeight - 2)
        .lineTo(left + width, y + rowHeight - 2)
        .strokeColor(RULE)
        .lineWidth(0.5)
        .stroke();
      doc.x = left;
      doc.y = y + rowHeight;
    };
    room(30 + rowHeight * 2);
    doc
      .font(BOLD)
      .fontSize(12)
      .fillColor(INK)
      .text(pdfText(table.name), left, doc.y, { width });
    doc.moveDown(0.3);
    header();
    if (table.rows.length === 0)
      doc
        .font(REGULAR)
        .fontSize(size)
        .fillColor(QUIET)
        .text(pdfText(F.none), left + 2, doc.y, { width });
    for (const row of table.rows) {
      if (doc.y + rowHeight > bottom()) {
        doc.addPage();
        doc.y = MARGIN;
        header();
      }
      let x = left;
      const y = doc.y;
      doc.font(REGULAR).fontSize(size).fillColor(INK);
      // A row shorter than the columns (the "only the newest" note) runs across the table.
      const span = row.length === 1 && table.columns.length > 1;
      row.forEach((cell, index) => {
        const column = table.columns[index];
        const w = span ? width : (cols[index] ?? 0);
        doc.text(pdfText(cellText(cell)), x + 2, y, {
          width: w - 4,
          height: rowHeight,
          align: column?.money && !span ? 'right' : 'left',
          lineBreak: false,
          ellipsis: true,
        });
        x += w;
      });
      doc.x = left;
      doc.y = y + rowHeight;
    }
    doc.moveDown(1);
  }

  // The footer on every page, now that the page count is known.
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    // In the bottom margin: without this, pdfkit would start a new page for it.
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN - 10;
    doc
      .font(REGULAR)
      .fontSize(8)
      .fillColor(QUIET)
      .text(pdfText(F.footer), left, y, { width, lineBreak: false })
      .text(pdfText(F.page(index + 1, range.count)), left, y, {
        width,
        align: 'right',
        lineBreak: false,
      });
  }
  doc.end();
  return done;
}
