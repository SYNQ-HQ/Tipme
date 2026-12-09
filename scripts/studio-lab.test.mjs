// The Studio lab's examples are valid documents, and the stress ones really reach the limits.
// (The v1 lab examples, Kemi, Sule, Ify and a specimen per font, went with the v1 renderer in PR 4b.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SOCIAL_PLATFORMS,
  STUDIO_LIMITS,
  STUDIO_STYLE_IDS,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  detectPlatform,
  linkKey,
  resolveStudio,
  studioDocumentSchema,
  templateView,
} from '../packages/contracts/dist/index.js';
import {
  LAB_LONG_NAMES,
  LAB_STYLE_EXAMPLES,
  LAB_TEMPLATE_EXAMPLES,
  labStyleExample,
  labTemplateLinks,
} from '../apps/web/src/app/dev/studio-lab/examples.ts';

const valid = (name, doc) => {
  const r = studioDocumentSchema.safeParse(doc);
  assert.equal(
    r.success,
    true,
    `${name}: ${JSON.stringify(r.error?.issues?.[0])}`,
  );
};

test('every style has a valid lab example', () => {
  for (const style of STUDIO_STYLE_IDS) {
    const doc = LAB_STYLE_EXAMPLES[style];
    assert.ok(doc, `${style} has an example`);
    assert.equal(doc.style, style);
    valid(style, doc);
  }
});

test('the stress examples are valid v2 documents in every style', () => {
  for (const style of STUDIO_STYLE_IDS)
    for (const example of ['styles-min', 'styles-max', 'hostile']) {
      const doc = labStyleExample(example, style);
      assert.ok(doc, `${style} ${example}`);
      valid(`${style} ${example}`, { ...doc, style });
    }
  assert.equal(labStyleExample('nope', 'clear'), null);
  assert.equal(LAB_LONG_NAMES.length, 3);
});

test('styles-max reaches every page limit a v2 document has', () => {
  const doc = labStyleExample('styles-max', 'clear');
  const count = (kind) => doc.blocks.filter((b) => b.kind === kind).length;
  assert.ok(doc.blocks.length > 20, `${doc.blocks.length} blocks`);
  assert.ok(doc.blocks.length <= STUDIO_LIMITS.blocks);
  assert.equal(count('video'), STUDIO_LIMITS.videos);
  const items = (kind) =>
    doc.blocks
      .filter((b) => b.kind === kind)
      .reduce((sum, b) => sum + b.items.length, 0);
  assert.equal(items('events'), STUDIO_LIMITS.events);
  assert.equal(items('services'), STUDIO_LIMITS.services);
});

// Templates design §7.4 / plan "No visible change elsewhere": the template fields are optional, so
// a document without them reads back byte for byte, with no new key.
test('every lab example document is byte-identical through resolve', () => {
  const docs = STUDIO_STYLE_IDS.flatMap((style) => [
    [style, LAB_STYLE_EXAMPLES[style]],
    ...['styles-min', 'styles-max', 'long-names', 'hostile'].map((name) => [
      `${style} ${name}`,
      labStyleExample(name, style),
    ]),
  ]);
  for (const [name, doc] of docs) {
    const once = resolveStudio(doc, '2000-01-01');
    assert.equal(JSON.stringify(once), JSON.stringify(doc), name);
    assert.deepEqual(
      Object.keys(once),
      ['v', 'style', 'accent', 'mode', 'cover', 'blocks'],
      name,
    );
  }
});

// Templates plan Task 3: `?template=<id>` opens one lab example per template, in the template's
// style, accent and mode, its starter blocks filled, and its suggested rows labelled on real links.
test('every template has a lab example: its look, its starter filled, its rows labelled', () => {
  assert.deepEqual(
    Object.keys(LAB_TEMPLATE_EXAMPLES).sort(),
    [...STUDIO_TEMPLATE_IDS].sort(),
  );
  for (const id of STUDIO_TEMPLATE_IDS) {
    const t = STUDIO_TEMPLATES[id];
    const doc = LAB_TEMPLATE_EXAMPLES[id];
    valid(id, doc);
    assert.equal(doc.template, id);
    assert.deepEqual(
      [doc.style, doc.accent, doc.mode],
      [t.style, t.accent, t.mode],
      id,
    );
    assert.deepEqual(
      doc.blocks.map((b) => (b.kind === 'text' ? `text:${b.variant}` : b.kind)),
      t.starter.map((s) => (s.kind === 'text' ? `text:${s.variant}` : s.kind)),
      id,
    );
    // Filled, never empty: every block has words, photos or items.
    for (const b of doc.blocks)
      assert.ok(
        (b.text ?? '').length > 0 || (b.images ?? b.items ?? []).length > 0,
        `${id} ${b.kind} is filled`,
      );
    // The links are real (each URL is its site's), and each suggested row's label applies.
    const links = labTemplateLinks(id);
    for (const link of links)
      assert.equal(detectPlatform(link.url), link.platform, link.url);
    assert.equal(new Set(links.map((l) => linkKey(l.url))).size, links.length);
    const view = templateView(doc, links);
    assert.deepEqual(
      [...view.rows.values()].sort(),
      [...t.suggestedRows].sort(),
      id,
    );
    // One featured link, and one link on an icon site with no label.
    assert.equal(links.filter((l) => l.featured).length, 1, id);
    const unlabelled = links.filter((l) => !view.rows.has(linkKey(l.url)));
    assert.equal(unlabelled.length, 1, id);
    assert.equal(SOCIAL_PLATFORMS[unlabelled[0].platform].place, 'icon', id);
    // Byte-identical through resolve: the template fields survive, nothing is added.
    assert.equal(
      JSON.stringify(resolveStudio(doc, '2000-01-01')),
      JSON.stringify(doc),
      id,
    );
  }
});
