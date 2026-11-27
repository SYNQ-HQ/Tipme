import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderGivingReportPdf } from '../dist/giving/reports/pdf.js';

// TipMe Giving, Task 15: the PDF report. pdfkit compresses and hex-encodes text, so a search of its
// bytes for a string would always pass (ruling G-R18). What the PDF says is checked on its one
// source, givingReport() and givingReportTables(); here: a real PDF, the same bytes for the same
// report, and an input type that has no place for an email.

const REPORT = {
  kind: 'summary',
  organisationId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
  organisationName: 'Grace Assembly',
  branchName: null,
  from: '2026-11-01',
  to: '2026-11-30',
  generatedAt: '2026-11-30T09:00:00.000Z',
  totalMinor: '2000000',
  count: 2,
  averageMinor: '1000000',
  byCategory: [
    { name: 'Tithe & Offering', count: 1, totalMinor: '1500000' },
    { name: 'Welfare', count: 1, totalMinor: '500000' },
  ],
  byBranch: [{ name: 'Lekki', count: 2, totalMinor: '2000000' }],
  bySource: {
    qr: { count: 1, totalMinor: '1500000' },
    link: { count: 1, totalMinor: '500000' },
  },
  byMethod: {
    card: { count: 2, totalMinor: '2000000' },
    bank_transfer: { count: 0, totalMinor: '0' },
  },
  gifts: Array.from({ length: 120 }, (_, index) => ({
    giftId: `g${index}`,
    time: '2026-11-04 23:00',
    reference: `TMG-${String(index).padStart(4, '0')}-BBBB`,
    category: 'Tithe & Offering',
    branch: index % 2 ? 'Lekki' : null,
    amountMinor: '1500000',
    method: index % 3 ? 'card' : null,
    source: 'qr',
    name: index % 5 ? null : 'Named Giver',
  })),
  giftsLimited: false,
};

test('renderGivingReportPdf: a PDF, the same bytes for the same report, every kind', async () => {
  const pdf = await renderGivingReportPdf(REPORT);
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.subarray(-6).toString('latin1').includes('%%EOF'));
  // 120 gifts run onto more than one page.
  const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? [];
  assert.ok(pages.length > 1, `${pages.length} pages`);
  assert.deepEqual(await renderGivingReportPdf(REPORT), pdf, 'deterministic');
  for (const kind of ['category', 'branch']) {
    const other = await renderGivingReportPdf({ ...REPORT, kind, gifts: [] });
    assert.equal(other.subarray(0, 5).toString('latin1'), '%PDF-', kind);
  }
  const empty = await renderGivingReportPdf({
    ...REPORT,
    totalMinor: '0',
    count: 0,
    averageMinor: '0',
    byCategory: [],
    byBranch: null,
    gifts: [],
  });
  assert.equal(empty.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('the PDF takes only a GivingReport, a type with no email or contact field', () => {
  assert.equal(renderGivingReportPdf.length, 1);
  const pdfSource = readFileSync(
    new URL('../src/giving/reports/pdf.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    pdfSource,
    /export async function renderGivingReportPdf\(\s*report: GivingReport,?\s*\): Promise<Buffer>/,
  );
  // It reads the tables without contacts, so there is no contact column to fill.
  assert.match(pdfSource, /givingReportTables\(report\)/);
  assert.doesNotMatch(pdfSource, /contacts|sealing|openSecret/);
  const types = readFileSync(
    new URL(
      '../../../packages/database/src/operations/giving-reports.ts',
      import.meta.url,
    ),
    'utf8',
  );
  for (const name of ['GivingReportLine', 'GivingReportGift', 'GivingReport']) {
    const start = types.indexOf(`export interface ${name} {`);
    assert.ok(start >= 0, name);
    const body = types.slice(start, types.indexOf('\n}\n', start));
    assert.doesNotMatch(body, /email|contact|sealed/i, name);
  }
});
