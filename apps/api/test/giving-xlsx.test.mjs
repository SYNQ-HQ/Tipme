import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { writeXlsx } from '../dist/giving/reports/xlsx.js';
import { givingReportSheets } from '../dist/giving/reports/report-data.js';

// TipMe Giving, Task 15: Excel reports without a dependency: a stored (uncompressed) ZIP of
// SpreadsheetML parts, each checked by its CRC-32.

/** The parts of a stored ZIP, read from its central directory, each CRC checked. */
function readStoredZip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'an end-of-central-directory record');
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const parts = new Map();
  for (let i = 0; i < count; i += 1) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50, 'a central entry');
    assert.equal(bytes.readUInt16LE(at + 10), 0, 'stored, not deflated');
    const crc = bytes.readUInt32LE(at + 16);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extra = bytes.readUInt16LE(at + 30);
    const comment = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    assert.equal(
      bytes.readUInt32LE(local),
      0x04034b50,
      `${name}: a local header`,
    );
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc, `${name}: CRC-32`);
    parts.set(name, data.toString('utf8'));
    at += 46 + nameLength + extra + comment;
  }
  return parts;
}

test('writeXlsx: a ZIP with the workbook parts, cells escaped', () => {
  const bytes = writeXlsx([
    {
      name: 'Summary',
      rows: [
        ['Category', 'Amount (₦)', 'Gifts'],
        ['Tithe & Offering', 5000, 2],
        ['<script>', 12.5, 1],
      ],
    },
    { name: 'Second', rows: [['only']] },
  ]);
  assert.ok(Buffer.isBuffer(bytes));
  assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const parts = readStoredZip(bytes);
  for (const name of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml',
  ])
    assert.ok(parts.has(name), name);
  const sheet = parts.get('xl/worksheets/sheet1.xml');
  assert.ok(sheet.includes('Tithe &amp; Offering'));
  assert.ok(sheet.includes('&lt;script&gt;'));
  assert.equal(sheet.includes('<script>'), false);
  assert.ok(sheet.includes('Amount (₦)'), 'UTF-8 text');
  // Numbers are numbers, so the spreadsheet can add them up.
  assert.match(sheet, /<c r="B2"><v>5000<\/v><\/c>/);
  assert.match(sheet, /<c r="B3"><v>12\.5<\/v><\/c>/);
  assert.match(
    sheet,
    /<c r="A2" t="inlineStr"><is><t[^>]*>Tithe &amp; Offering<\/t><\/is><\/c>/,
  );
  const workbook = parts.get('xl/workbook.xml');
  assert.match(workbook, /<sheet name="Summary" sheetId="1" r:id="rId1"\/>/);
  assert.match(workbook, /<sheet name="Second" sheetId="2" r:id="rId2"\/>/);
  // The same sheets give the same bytes (fixed ZIP times).
  assert.deepEqual(
    writeXlsx([{ name: 'A', rows: [['x', 1]] }]),
    writeXlsx([{ name: 'A', rows: [['x', 1]] }]),
  );
});

test('writeXlsx: sheet names Excel accepts; a formula-looking text stays text', () => {
  const parts = readStoredZip(
    writeXlsx([
      {
        name: 'Gifts: [Nov] / 2026 * this is far too long a name',
        rows: [['=1+1']],
      },
    ]),
  );
  const name = /<sheet name="([^"]*)"/.exec(parts.get('xl/workbook.xml'))[1];
  assert.ok(name.length <= 31, name);
  assert.doesNotMatch(name, /[[\]:*?/\\]/);
  // Inline strings are never evaluated, so "=1+1" is shown, not run.
  assert.match(
    parts.get('xl/worksheets/sheet1.xml'),
    /t="inlineStr"><is><t[^>]*>=1\+1</,
  );
  assert.throws(() => writeXlsx([]), /sheet/);
});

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
  gifts: [
    {
      giftId: 'a1',
      time: '2026-11-04 23:00',
      reference: 'TMG-AAAA-BBBB',
      category: 'Tithe & Offering',
      branch: 'Lekki',
      amountMinor: '1500000',
      method: 'card',
      source: 'qr',
      name: null,
    },
    {
      giftId: 'a2',
      time: '2026-11-03 11:00',
      reference: 'TMG-CCCC-DDDD',
      category: 'Welfare',
      branch: 'Lekki',
      amountMinor: '500000',
      method: 'card',
      source: 'link',
      name: 'Named Giver',
    },
  ],
  giftsLimited: false,
};

test('the summary workbook: overview, categories, branches and transactions with shared contacts only', () => {
  const sheets = givingReportSheets(
    REPORT,
    new Map([['a1', 'open.giver@example.com']]),
  );
  assert.deepEqual(
    sheets.map((sheet) => sheet.name),
    ['Summary', 'By category', 'By branch', 'How people gave', 'Transactions'],
  );
  const transactions = sheets[4].rows;
  assert.deepEqual(transactions[0], [
    'Time (Lagos)',
    'Reference',
    'Category',
    'Branch',
    'Amount (₦)',
    'How they gave',
    'Name',
    'Contact',
  ]);
  assert.deepEqual(transactions[1], [
    '2026-11-04 23:00',
    'TMG-AAAA-BBBB',
    'Tithe & Offering',
    'Lekki',
    15000,
    'Card, QR code',
    '',
    'open.giver@example.com',
  ]);
  assert.equal(transactions[2][6], 'Named Giver');
  assert.equal(transactions[2][7], '', 'not shared: no contact');
  const parts = readStoredZip(writeXlsx(sheets));
  assert.ok(
    parts.get('xl/worksheets/sheet5.xml').includes('open.giver@example.com'),
  );
  assert.ok(
    parts.get('xl/worksheets/sheet2.xml').includes('Tithe &amp; Offering'),
  );
  const all = [...parts.values()].join('\n');
  assert.doesNotMatch(all, /bachs/i);
  assert.equal(all.includes('Paid via TipMe for Grace Assembly'), false);
  // Without contacts (the PDF's call) there is no contact column at all.
  const plain = givingReportSheets(REPORT);
  assert.equal(plain[4].rows[0].includes('Contact'), false);
});

test('category and branch workbooks carry their own breakdown, not the transactions', () => {
  const category = givingReportSheets({
    ...REPORT,
    kind: 'category',
    gifts: [],
  });
  assert.deepEqual(
    category.map((sheet) => sheet.name),
    ['Summary', 'By category'],
  );
  assert.deepEqual(category[1].rows[1], ['Tithe & Offering', 1, 15000, '75%']);
  const branch = givingReportSheets({ ...REPORT, kind: 'branch', gifts: [] });
  assert.deepEqual(
    branch.map((sheet) => sheet.name),
    ['Summary', 'By branch'],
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

test('the settlement workbook: opening and closing Pending, the withdrawals, and the one-cell notes', () => {
  const sheets = givingReportSheets(SETTLEMENT);
  assert.deepEqual(
    sheets.map((sheet) => sheet.name),
    ['Summary', 'Pending', 'Withdrawals'],
  );
  assert.deepEqual(sheets[1].rows[0], [
    'What',
    'Start of the period (₦)',
    'End of the period (₦)',
  ]);
  assert.deepEqual(sheets[1].rows[2], [
    'In your organisation’s account',
    37000,
    7550000,
  ]);
  const summary = sheets[0].rows.flat();
  assert.ok(
    summary.some((cell) =>
      String(cell).startsWith('Given is confirmed gifts, with their fee.'),
    ),
  );
  assert.equal(
    summary.some((cell) => /Given gifts are/.test(String(cell))),
    false,
  );
  const withdrawals = sheets[2].rows;
  assert.equal(withdrawals[1][0], 'TMW-3F2A-91BC');
  // The "only the first N" note is one cell under the table; it is in the file.
  const last = withdrawals[withdrawals.length - 1];
  assert.equal(last.length, 1);
  assert.match(last[0], /Only the first 1 withdrawals are listed/);
  const parts = readStoredZip(writeXlsx(sheets));
  assert.ok(
    parts
      .get('xl/worksheets/sheet3.xml')
      .includes('Only the first 1 withdrawals'),
  );
});
