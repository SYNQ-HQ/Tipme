import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  drawGivingReportPdf,
  renderGivingReportPdf,
} from '../dist/giving/reports/pdf.js';

// TipMe Giving, Task 15: the PDF report. pdfkit compresses and hex-encodes text, so a search of its
// bytes for a string would always pass (ruling G-R18). What the PDF says is checked on its one
// source, givingReport() and givingReportTables(); here: a real PDF, the same bytes for the same
// report, and an input type that has no place for an email.

const REPORT = {
  kind: 'summary',
  organisationId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
  organisationName: 'Grace Assembly',
  branchId: null,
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
  // Text goes to the embedded Inter as written (NFC), never stripped of its marks.
  assert.doesNotMatch(pdfSource, /normalize\('NFD'\)|Helvetica/);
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

/**
 * The text an uncompressed PDF draws, page by page: each font's ToUnicode map read from its own
 * object, then every hex string in a TJ/Tj decoded with the font set by the last Tf.
 */
function pdfTextOf(bytes) {
  const raw = bytes.toString('latin1');
  const objects = new Map();
  for (const match of raw.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g))
    objects.set(match[1], match[2]);
  const cmapOf = (ref) => {
    const body = objects.get(ref) ?? '';
    const map = new Map();
    const units = (hex) =>
      String.fromCharCode(...hex.match(/.{4}/g).map((u) => parseInt(u, 16)));
    for (const block of body.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
      for (const range of block[1].matchAll(
        /<([0-9a-f]+)> <([0-9a-f]+)> \[([^\]]*)\]/gi,
      )) {
        const start = parseInt(range[1], 16);
        [...range[3].matchAll(/<([0-9a-f]+)>/gi)].forEach((hex, index) =>
          map.set(start + index, units(hex[1])),
        );
      }
    for (const block of body.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for (const one of block[1].matchAll(/<([0-9a-f]+)> <([0-9a-f]+)>/gi))
        map.set(parseInt(one[1], 16), units(one[2]));
    return map;
  };
  // /F2 12 0 R in a resource dictionary → the font object → its /ToUnicode object.
  const fonts = new Map();
  for (const match of raw.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const font = objects.get(match[2]) ?? '';
    const unicode = /\/ToUnicode (\d+) 0 R/.exec(font);
    if (unicode) fonts.set(match[1], cmapOf(unicode[1]));
  }
  let current = new Map();
  let text = '';
  for (const op of raw.matchAll(
    /\/(F\d+) [\d.]+ Tf|\[([^\]]*)\] TJ|<([0-9a-f]+)> Tj|\bET\b/gi,
  )) {
    if (op[1]) current = fonts.get(op[1]) ?? new Map();
    else if (op[0] === 'ET') text += '\n';
    else {
      const hexes =
        op[2] !== undefined
          ? [...op[2].matchAll(/<([0-9a-f]+)>/gi)].map((m) => m[1])
          : [op[3]];
      for (const hex of hexes)
        for (const glyph of hex.match(/.{4}/g) ?? [])
          text += current.get(parseInt(glyph, 16)) ?? '\uFFFD';
    }
  }
  return text;
}

test('Nigerian names and the naira sign survive into the PDF text (G-R18, compress off)', async () => {
  const named = {
    ...REPORT,
    organisationName: 'Ṣọla Adéwálé Assembly',
    byCategory: [{ name: 'Ọrẹ Ìdúpẹ́', count: 1, totalMinor: '1500000' }],
    byBranch: [
      { name: 'Ɗanjuma Ƙofar Ɓauchi', count: 2, totalMinor: '2000000' },
    ],
    gifts: REPORT.gifts.slice(0, 3).map((gift) => ({
      ...gift,
      name: 'Ɗanjuma Ƙofar Ɓauchi',
    })),
  };
  const text = pdfTextOf(await drawGivingReportPdf(named, { compress: false }));
  assert.ok(text.includes('Ɗanjuma Ƙofar Ɓauchi'), 'Hausa hooked letters');
  assert.ok(text.includes('Ṣọla Adéwálé'), 'Yoruba under-dots and tones');
  assert.ok(text.includes('Ọrẹ Ìdúpẹ́'), 'stacked marks');
  assert.ok(text.includes('₦20,000.00'), 'the naira sign');
  assert.ok(text.includes('Amount (₦)'));
  assert.equal(text.includes('NGN'), false, 'never NGN');
  assert.equal(text.includes('?anjuma'), false);
  assert.equal(text.includes('\uFFFD'), false, 'every glyph maps back to text');
  // The compressed file is the same document.
  assert.equal(drawGivingReportPdf.length, 2);
});

test('the embedded Inter files are the ones the component register records', async () => {
  const { createHash } = await import('node:crypto');
  const sha = (name) =>
    createHash('sha256')
      .update(readFileSync(new URL(`../assets/fonts/${name}`, import.meta.url)))
      .digest('hex');
  assert.equal(
    sha('Inter-400.ttf'),
    '6138f66e0d81bb6d981a827359c1eb18ae55939b9f1a06f6d5b19020492d8321',
  );
  assert.equal(
    sha('Inter-700.ttf'),
    '61ae364bebb800dae6d8eb1d662f43e006d01594f310ad6a4e065a766ec0174a',
  );
  const register = readFileSync(
    new URL('../../../docs/third-party-component-register.md', import.meta.url),
    'utf8',
  );
  assert.ok(register.includes(sha('Inter-400.ttf')));
  assert.ok(register.includes(sha('Inter-700.ttf')));
  assert.equal(
    sha('OFL-Inter.txt'),
    createHash('sha256')
      .update(
        readFileSync(
          new URL('../../web/src/fonts/OFL-Inter.txt', import.meta.url),
        ),
      )
      .digest('hex'),
  );
});

const SETTLEMENT = {
  kind: 'settlement',
  organisationId: '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
  organisationName: 'Grace Assembly',
  branchId: null,
  branchName: null,
  from: '2026-12-01',
  to: '2026-12-12',
  generatedAt: '2026-12-12T09:00:00.000Z',
  totalMinor: '0',
  count: 0,
  averageMinor: '0',
  byCategory: [],
  byBranch: null,
  bySource: {},
  byMethod: {},
  gifts: [],
  giftsLimited: false,
  settlement: {
    givenMinor: '1700000000',
    giftFeesMinor: '51000000',
    withdrawalFeesMinor: '10000',
    paidOutMinor: '599500000',
    openingPending: {
      heldMinor: '0',
      inAccountMinor: '3700000',
      inWithdrawalMinor: '5995000',
    },
    pending: {
      heldMinor: '194000000',
      inAccountMinor: '755000000',
      inWithdrawalMinor: '99500000',
    },
    withdrawals: [
      {
        reference: 'TMW-3F2A-91BC',
        asked: '2026-12-03 10:15',
        paid: '2026-12-03 10:21',
        amountMinor: '599500000',
        feeMinor: '5000',
        status: 'paid',
      },
    ],
    withdrawalsLimited: true,
  },
};

test('the settlement PDF draws its notes, both Pending columns and the one-cell limit row', async () => {
  const text = pdfTextOf(
    await drawGivingReportPdf(SETTLEMENT, { compress: false }),
  );
  assert.ok(text.includes('Given is confirmed gifts, with their fee.'));
  assert.ok(text.includes('Start of the period'));
  assert.ok(text.includes('End of the period'));
  assert.ok(text.includes('TMW-3F2A-91BC'));
  assert.ok(text.includes('Only the first 1 withdrawals are listed'));
  assert.equal(text.includes('\uFFFD'), false);
  const pdf = await renderGivingReportPdf(SETTLEMENT);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
});
