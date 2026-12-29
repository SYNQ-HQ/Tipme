import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkPickedDocument,
  documentsToShow,
  framedPdfSrc,
  framesPdf,
  nextToLoad,
  previewBlob,
  previewShape,
  revealDetails,
} from '../src/lib/giving/document-preview.ts';

// TipMe Giving, document previews (spec 2026-12-10): the preview rules and the reveal order.
const PDF = 'application/pdf';

test('previewShape: photos always show; a PDF frames only when the flag is exactly true', () => {
  for (const flag of [true, false, undefined]) {
    assert.equal(previewShape('image/png', flag), 'image');
    assert.equal(previewShape('image/jpeg', flag), 'image');
  }
  assert.equal(previewShape(PDF, true), 'pdf-frame');
  assert.equal(previewShape(PDF, false), 'pdf-card');
  assert.equal(previewShape(PDF, undefined), 'pdf-card');
});

test('framesPdf: Safari says it has a viewer but refuses this page’s frame, so it gets the card', () => {
  const chrome = { pdfViewerEnabled: true, vendor: 'Google Inc.' };
  const firefox = { pdfViewerEnabled: true, vendor: '' };
  const safari = { pdfViewerEnabled: true, vendor: 'Apple Computer, Inc.' };
  assert.equal(framesPdf(chrome), true);
  assert.equal(framesPdf(firefox), true);
  assert.equal(framesPdf(safari), false);
  assert.equal(framesPdf({ ...chrome, pdfViewerEnabled: false }), false);
  assert.equal(framesPdf({ vendor: 'Google Inc.' }), false);
});

test('framedPdfSrc hides the toolbar and side panel', () => {
  assert.equal(
    framedPdfSrc('blob:x/1'),
    'blob:x/1#toolbar=0&navpanes=0&view=FitH',
  );
});

test('previewBlob takes its type from the listed type, and only when the response agrees', () => {
  const ok = previewBlob(
    {
      ok: true,
      blob: new Blob(['%PDF-']),
      contentType: 'application/pdf; charset=binary',
    },
    PDF,
  );
  assert.equal(ok?.type, PDF);
  assert.equal(
    previewBlob(
      { ok: true, blob: new Blob(['x']), contentType: 'text/html' },
      PDF,
    ),
    null,
  );
  assert.equal(
    previewBlob(
      { ok: false, status: 404, code: 'GIVING_DOCUMENT_NOT_FOUND' },
      PDF,
    ),
    null,
  );
});

test('checkPickedDocument: type, size, then the first bytes', async () => {
  const good = await checkPickedDocument(
    new File(['%PDF-1.4'], 'a.pdf', { type: PDF }),
  );
  assert.equal(good.ok, true);
  assert.equal(good.blob.type, PDF);
  assert.deepEqual(
    await checkPickedDocument(new File(['<html>'], 'a.pdf', { type: PDF })),
    { ok: false, problem: 'type' },
  );
  const big = new Uint8Array(5 * 1024 * 1024 + 1);
  big.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  assert.deepEqual(
    await checkPickedDocument(new File([big], 'a.pdf', { type: PDF })),
    { ok: false, problem: 'size' },
  );
  assert.deepEqual(
    await checkPickedDocument(
      new File(['hi'], 'a.txt', { type: 'text/plain' }),
    ),
    { ok: false, problem: 'type' },
  );
});

const doc = (id, kind, uploadedAt) => ({
  id,
  kind,
  contentType: PDF,
  sizeBytes: 10,
  uploadedAt,
});

test('documentsToShow: the latest of each kind present, in kind order', () => {
  const shown = documentsToShow([
    doc('o1', 'other', '2026-12-01T00:00:00Z'),
    doc('c1', 'registration_certificate', '2026-12-01T00:00:00Z'),
    doc('p1', 'proof_of_authority', '2026-12-02T00:00:00Z'),
    doc('c2', 'registration_certificate', '2026-12-03T00:00:00Z'),
  ]);
  assert.deepEqual(
    shown.map((s) => [s.kind, s.document.id]),
    [
      ['registration_certificate', 'c2'],
      ['proof_of_authority', 'p1'],
      ['other', 'o1'],
    ],
  );
});

test('nextToLoad gives the next document without a preview, in display order', () => {
  const documents = [
    doc('o1', 'other', '2026-12-01T00:00:00Z'),
    doc('p1', 'proof_of_authority', '2026-12-02T00:00:00Z'),
    doc('c1', 'registration_certificate', '2026-12-03T00:00:00Z'),
  ];
  assert.equal(nextToLoad(documents, new Set(['c1'])), 'p1');
  assert.equal(nextToLoad(documents, new Set()), 'c1');
  assert.equal(nextToLoad(documents, new Set(['c1', 'p1', 'o1'])), null);
  assert.equal(nextToLoad([], new Set()), null);
});

const contact = {
  ok: true,
  status: 200,
  data: { contactPerson: 'Ada Okafor' },
};
const file = { ok: true, blob: new Blob(['x']), contentType: PDF };
const docs = [
  doc('d1', 'other', '2026-12-01T00:00:00Z'),
  doc('d2', 'other', '2026-12-02T00:00:00Z'),
];

test('revealDetails: reveal, then each open in turn, all with the same reason', async () => {
  const calls = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const seen = [];
  const run = revealDetails(
    {
      reveal: async (reason) => (calls.push(['reveal', reason]), contact),
      open: async (id, reason) => {
        calls.push(['open', id, reason]);
        if (id === 'd1') await gate;
        return file;
      },
    },
    docs,
    'checking papers',
    (id, r) => seen.push([id, r.ok]),
  );
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, [
    ['reveal', 'checking papers'],
    ['open', 'd1', 'checking papers'],
  ]);
  release();
  assert.equal(await run, contact);
  assert.deepEqual(calls.slice(2), [['open', 'd2', 'checking papers']]);
  assert.deepEqual(seen, [
    ['d1', true],
    ['d2', true],
  ]);
});

test('revealDetails: a refused reveal opens nothing and is returned', async () => {
  const refused = { ok: false, status: 403, code: 'FRESH_CODE_REQUIRED' };
  let opened = 0;
  const result = await revealDetails(
    { reveal: async () => refused, open: async () => (opened++, file) },
    docs,
    'r',
    () => assert.fail('no document'),
  );
  assert.equal(result, refused);
  assert.equal(opened, 0);
});

test('revealDetails: a failed open does not stop the next, and FRESH_CODE_REQUIRED passes through', async () => {
  const answers = {
    d1: { ok: false, status: 404, code: 'GIVING_DOCUMENT_NOT_FOUND' },
    d2: { ok: false, status: 403, code: 'FRESH_CODE_REQUIRED' },
  };
  const seen = [];
  let reveals = 0;
  const result = await revealDetails(
    {
      reveal: async () => (reveals++, contact),
      open: async (id) => answers[id],
    },
    docs,
    'r',
    (id, r) => seen.push([id, r]),
  );
  assert.equal(result, contact);
  assert.equal(reveals, 1);
  assert.deepEqual(seen, [
    ['d1', answers.d1],
    ['d2', answers.d2],
  ]);
});

test('revealDetails: once an open comes back FRESH_CODE_REQUIRED (the code prompt cancelled), the rest fail unopened', async () => {
  const cancelled = { ok: false, status: 403, code: 'FRESH_CODE_REQUIRED' };
  const three = [...docs, doc('d3', 'other', '2026-12-03T00:00:00Z')];
  const opened = [];
  const seen = [];
  const result = await revealDetails(
    {
      reveal: async () => contact,
      open: async (id) => (opened.push(id), id === 'd1' ? file : cancelled),
    },
    three,
    'r',
    (id, r) => seen.push([id, r]),
  );
  assert.equal(result, contact);
  // d2's open prompted and was cancelled; d3 is never opened, so no second prompt shows.
  assert.deepEqual(opened, ['d1', 'd2']);
  assert.deepEqual(seen, [
    ['d1', file],
    ['d2', cancelled],
    ['d3', cancelled],
  ]);
});
