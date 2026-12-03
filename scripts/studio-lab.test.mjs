// The Studio lab's examples are valid documents, and the stress ones really reach the limits.
// (The v1 lab examples, Kemi, Sule, Ify and a specimen per font, went with the v1 renderer in PR 4b.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STUDIO_LIMITS,
  STUDIO_STYLE_IDS,
  resolveStudio,
  studioDocumentSchema,
} from '../packages/contracts/dist/index.js';
import {
  LAB_LONG_NAMES,
  LAB_STYLE_EXAMPLES,
  labStyleExample,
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
