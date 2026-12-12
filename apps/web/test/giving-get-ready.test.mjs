import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingVerificationInputSchema } from '@tipme/contracts';
import {
  canSend,
  documentProblem,
  getReadySteps,
  hashTarget,
  latestDocument,
  verificationInput,
  verificationWait,
} from '../src/lib/giving/get-ready.ts';

// TipMe Giving, get-ready (spec 2026-12-10): the owner's checklist and its rules, pure.
const IDS = ['created', 'categories', 'send', 'checking', 'verified', 'bank'];
const states = (steps) => steps.map((s) => s.state);

test('an owner who has sent nothing: created and categories done, send is next', () => {
  for (const verification of ['not_started', 'draft', 'more_needed']) {
    const steps = getReadySteps({
      role: 'owner',
      status: 'pending',
      verification,
    });
    assert.deepEqual(
      steps.map((s) => s.id),
      IDS,
    );
    assert.deepEqual(states(steps), [
      'done',
      'done',
      'current',
      'waiting',
      'waiting',
      'waiting',
    ]);
  }
});

test('sent: TipMe is checking is next', () => {
  const steps = getReadySteps({
    role: 'owner',
    status: 'pending',
    verification: 'submitted',
  });
  assert.deepEqual(states(steps), [
    'done',
    'done',
    'done',
    'current',
    'waiting',
    'waiting',
  ]);
});

test('a verified owner without a bank: every earlier step is done and the bank is next', () => {
  const steps = getReadySteps({
    role: 'owner',
    status: 'verified',
    verification: 'approved',
    bank: null,
  });
  assert.deepEqual(
    steps.map((s) => s.id),
    IDS,
  );
  assert.deepEqual(states(steps), [
    'done',
    'done',
    'done',
    'done',
    'done',
    'current',
  ]);
});

test('a bank TipMe is still checking is still the next step', () => {
  const steps = getReadySteps({
    role: 'owner',
    status: 'verified',
    verification: 'approved',
    bank: { nameCheck: 'review' },
  });
  assert.equal(steps.at(-1).state, 'current');
});

test('a verified owner with a checked bank, one not yet read, an HQ admin, or another role has no checklist', () => {
  const verified = { status: 'verified', verification: 'approved' };
  for (const nameCheck of ['matched', 'approved'])
    assert.equal(
      getReadySteps({ role: 'owner', ...verified, bank: { nameCheck } }),
      null,
      nameCheck,
    );
  // Not read yet: no flash of a step the owner may have done.
  assert.equal(getReadySteps({ role: 'owner', ...verified }), null);
  for (const role of ['hq_admin', 'finance', 'viewer', 'branch_admin'])
    assert.equal(getReadySteps({ role, ...verified, bank: null }), null, role);
});

test('no checklist once verified, while suspended, or for anyone but the owner', () => {
  assert.equal(
    getReadySteps({
      role: 'owner',
      status: 'verified',
      verification: 'approved',
    }),
    null,
  );
  assert.equal(
    getReadySteps({
      role: 'owner',
      status: 'suspended',
      verification: 'submitted',
    }),
    null,
  );
  assert.equal(
    getReadySteps({
      role: 'hq_admin',
      status: 'pending',
      verification: 'draft',
    }),
    null,
  );
});

test('the wait line links to the step that is next', () => {
  assert.deepEqual(
    verificationWait({
      role: 'owner',
      status: 'pending',
      verification: 'not_started',
    }),
    { href: '#verification', label: 'Send for verification' },
  );
  assert.equal(
    verificationWait({
      role: 'owner',
      status: 'pending',
      verification: 'submitted',
    }).label,
    'TipMe is checking',
  );
  assert.equal(
    verificationWait({
      role: 'owner',
      status: 'verified',
      verification: 'approved',
      bank: null,
    }),
    null,
  );
  assert.equal(
    verificationWait({
      role: 'owner',
      status: 'suspended',
      verification: 'draft',
    }),
    null,
  );
  assert.equal(
    verificationWait({
      role: 'hq_admin',
      status: 'pending',
      verification: 'draft',
    }),
    null,
  );
});

test('Send to TipMe needs every document and both names', () => {
  const names = { registeredName: 'Grace Assembly', contactPerson: 'Ada' };
  assert.equal(canSend({ state: 'draft', missing: [] }, names), true);
  assert.equal(
    canSend({ state: 'draft', missing: ['proof_of_authority'] }, names),
    false,
  );
  assert.equal(
    canSend(
      { state: 'draft', missing: [] },
      { ...names, registeredName: '   ' },
    ),
    false,
  );
  assert.equal(
    canSend({ state: 'draft', missing: [] }, { ...names, contactPerson: '' }),
    false,
  );
  assert.equal(canSend({ state: 'submitted', missing: [] }, names), false);
  assert.equal(canSend({ state: 'approved', missing: [] }, names), false);
  assert.equal(canSend({ state: 'more_needed', missing: [] }, names), true);
});

test('a document must be a PDF, PNG or JPEG of 5 MB at most', () => {
  const MB5 = 5 * 1024 * 1024;
  assert.equal(documentProblem({ type: 'text/plain', size: 10 }), 'type');
  assert.equal(documentProblem({ type: 'application/pdf', size: MB5 }), null);
  assert.equal(
    documentProblem({ type: 'application/pdf', size: MB5 + 1 }),
    'size',
  );
  assert.equal(documentProblem({ type: 'image/jpeg', size: 10 }), null);
});

test('the latest upload of a kind is the one shown', () => {
  const doc = (id, kind, uploadedAt) => ({
    id,
    kind,
    contentType: 'application/pdf',
    sizeBytes: 1,
    uploadedAt,
  });
  const view = {
    documents: [
      doc('b', 'registration_certificate', '2026-12-10T11:00:00.000Z'),
      doc('a', 'registration_certificate', '2026-12-10T10:00:00.000Z'),
    ],
  };
  assert.equal(latestDocument(view, 'registration_certificate').id, 'b');
  assert.equal(latestDocument(view, 'other'), null);
});

test('every place that waits on verification uses WaitsLine', async () => {
  const { readFile } = await import('node:fs/promises');
  const dir = new URL('../src/app/dashboard/giving/', import.meta.url);
  for (const file of [
    'sections/codes.tsx',
    'sections/plan.tsx',
    'sections/look.tsx',
  ])
    assert.match(
      await readFile(new URL(file, dir), 'utf8'),
      /<WaitsLine/,
      file,
    );
  assert.match(
    await readFile(new URL('giving-shell.tsx', dir), 'utf8'),
    /<GetReadyChecklist/,
  );
});

test('a hash names an element id, and a malformed one never throws', () => {
  assert.equal(hashTarget('#verification'), 'verification');
  assert.equal(hashTarget(''), '');
  assert.equal(hashTarget('#a%20b'), 'a b');
  assert.doesNotThrow(() => hashTarget('#%E0%A4%A'));
  assert.equal(hashTarget('#%E0%A4%A'), '%E0%A4%A');
});

test('the body Save and Send put leaves blank fields out, so the API takes it', () => {
  const body = verificationInput({
    registeredName: '  Grace Assembly Incorporated Trustees ',
    registrationNumber: '',
    contactPerson: 'Church Office',
    authorityNote: '   ',
  });
  assert.deepEqual(body, {
    registeredName: 'Grace Assembly Incorporated Trustees',
    contactPerson: 'Church Office',
  });
  assert.equal(givingVerificationInputSchema.safeParse(body).success, true);
});

test('an empty form puts an empty body: the API reads every field as cleared', () => {
  const body = verificationInput({
    registeredName: '',
    registrationNumber: ' ',
    contactPerson: '',
    authorityNote: '',
  });
  assert.deepEqual(body, {});
  assert.equal(givingVerificationInputSchema.safeParse(body).success, true);
});

test('every field typed: all four go, trimmed', () => {
  const body = verificationInput({
    registeredName: 'Grace Assembly Incorporated Trustees',
    registrationNumber: ' RC 123456 ',
    contactPerson: 'Church Office',
    authorityNote: 'The pastor signs for the trustees.',
  });
  assert.deepEqual(body, {
    registeredName: 'Grace Assembly Incorporated Trustees',
    registrationNumber: 'RC 123456',
    contactPerson: 'Church Office',
    authorityNote: 'The pastor signs for the trustees.',
  });
  assert.equal(givingVerificationInputSchema.safeParse(body).success, true);
});

test('verification documents: a hidden real input, opened by a Button with the new words', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(
    new URL(
      '../src/app/dashboard/giving/sections/verification-form.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(source, /type="file"\s+className="sr-only"/);
  assert.match(
    source,
    /<legend className="sr-only">\{WORDS\.documentsLegend\}/,
  );
  assert.match(
    source,
    /<Button[^>]*variant="secondary"[\s\S]*?WORDS\.replaceFile : WORDS\.chooseFile/,
  );
  assert.match(
    source,
    /className="sr-only"\s+tabIndex=\{-1\}\s+aria-hidden="true"/,
  );
  assert.match(
    source,
    /aria-labelledby=[\s\S]*?aria-invalid=\{Boolean\(fileErrors\[kind\]\)\}[\s\S]*?onClick=/,
  );
});
