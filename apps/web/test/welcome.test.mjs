import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STUDIO_TEMPLATE_IDS, defaultStudioDocument } from '@tipme/contracts';
import {
  TEMPLATE_UI,
  templateCards,
  templateEntry,
  templateFromQuery,
  templateHref,
} from '../src/app/dashboard/studio/template-model.ts';
import { studioEntry } from '../src/app/dashboard/studio/studio-editor-model.ts';

// Setup's done screen, "What best describes you?" (templates design 2026-11-28 §10.2; plan Task 9).
// The offer links into Page Studio with `?template=<id>` and stores nothing itself; the editor
// applies a template straight away only on a new empty page, and asks first on any other (ruling
// T10). The offer shows only where Page Studio opens (ruling P-6: `page_studio` is off in
// production, and the editor's route answers 404 then).

const classic = () => defaultStudioDocument();
const PARAGRAPH = {
  id: 'wlcm0001',
  kind: 'text',
  variant: 'paragraph',
  text: 'Hello.',
};

test('templateFromQuery accepts only catalogue ids', () => {
  for (const id of STUDIO_TEMPLATE_IDS) assert.equal(templateFromQuery(id), id);
  // Business and giving ids (§12) are not in the phase-1 catalogue, nor are names or nothing.
  for (const value of [
    'church',
    'restaurant',
    '',
    'Musician',
    ' musician',
    'musician ',
    'constructor',
    '__proto__',
    'toString',
    null,
  ])
    assert.equal(templateFromQuery(value), null, String(value));
});

test('each card links to the editor with its id, and the editor reads it back', () => {
  for (const id of STUDIO_TEMPLATE_IDS) {
    const href = templateHref(id);
    assert.equal(href, `/dashboard/studio?template=${id}`);
    const query = new URL(href, 'https://tipme.example').searchParams;
    assert.equal(templateFromQuery(query.get('template')), id);
  }
});

test('templateEntry is apply only for a Classic-default draft with nothing published', () => {
  assert.equal(templateEntry(classic(), null), 'apply');
  // Anything else is a page with content: it asks first (§10.2).
  assert.equal(
    templateEntry({ ...classic(), blocks: [PARAGRAPH] }, null),
    'confirm',
  );
  assert.equal(
    templateEntry({ ...classic(), style: 'clear' }, null),
    'confirm',
  );
  assert.equal(
    templateEntry({ ...classic(), accent: 'rose' }, null),
    'confirm',
  );
  assert.equal(templateEntry({ ...classic(), mode: 'dark' }, null), 'confirm');
  assert.equal(
    templateEntry({ ...classic(), cover: 'gradient' }, null),
    'confirm',
  );
  // A published design, even one that looks like the default.
  assert.equal(templateEntry(classic(), classic()), 'confirm');
  // A template held while the page shows Classic is the person's choice too: never replaced quietly.
  assert.equal(
    templateEntry({ ...classic(), template: 'musician', tipLabel: null }, null),
    'confirm',
  );
});

test('the done screen offers the six templates, and only where Page Studio opens', () => {
  const cards = templateCards();
  assert.deepEqual(
    cards.map((card) => card.id),
    [...STUDIO_TEMPLATE_IDS],
  );
  assert.equal(cards.length, 6);
  // P-6: the same answer that opens the editor; off (404), failed or not yet asked offers nothing.
  assert.equal(studioEntry({ status: 200, access: 'edit' }), 'edit');
  assert.equal(studioEntry({ status: 404 }), null);
  assert.equal(studioEntry({ status: 500 }), null);
});

test('the setup offer says the decided words', () => {
  assert.equal(TEMPLATE_UI.setupHeading, 'What best describes you?');
  assert.equal(TEMPLATE_UI.skip, 'Skip');
});
