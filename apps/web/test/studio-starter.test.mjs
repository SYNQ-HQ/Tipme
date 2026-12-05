import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STUDIO_STYLE_IDS,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  TEMPLATE_COPY,
  checkDesign,
  studioDocumentSchema,
} from '@tipme/contracts';
import {
  blockCounts,
  freshId,
} from '../src/app/dashboard/studio/blocks-model.ts';
import {
  STARTER_TITLE,
  derivedStarterHints,
  starterLine,
  starterOffer,
  starterOffered,
  starterSize,
  withStarter,
} from '../src/app/dashboard/studio/starter-layout.ts';
import { applyTemplate } from '../src/app/dashboard/studio/template-model.ts';

// "Start with this layout" (addendum 2026-11-27-studio-creator-professional §7.6; plan Task 7):
// Creator and Professional offer their starter blocks to a Pro page with no blocks yet. Every
// block is new and empty; the hints are placeholders the editor holds, never words on the page.

const doc = (extra = {}) => ({
  v: 2,
  style: 'creator',
  accent: null,
  mode: 'dark',
  cover: 'yours',
  blocks: [],
  ...extra,
});
const PARAGRAPH = {
  id: 'blk00001',
  kind: 'text',
  variant: 'paragraph',
  text: 'Hello',
};
/** Ids in order, as `freshId` would pick them, so the tests can name them. */
const counter = () => {
  let n = 0;
  return (taken) => {
    let id;
    do id = `strt${String(++n).padStart(4, '0')}`;
    while (taken.has(id));
    return id;
  };
};
const ctx = {
  images: {},
  videos: {},
  profile: { name: 'Kemi', bio: true, links: 1 },
  plan: 'pro',
  coverKind: 'photo',
  hasAvatar: true,
};
const shape = (block) =>
  block.kind === 'text' ? `${block.variant}` : block.kind;

test('the offer shows only for Creator or Professional, zero blocks and Pro', () => {
  for (const style of STUDIO_STYLE_IDS)
    for (const blocks of [[], [PARAGRAPH]])
      for (const plan of ['free', 'pro']) {
        const expected =
          (style === 'creator' || style === 'professional') &&
          blocks.length === 0 &&
          plan === 'pro';
        assert.equal(
          starterOffered(doc({ style, blocks }), plan),
          expected,
          `${style}, ${blocks.length} blocks, ${plan}`,
        );
      }
});

test('Creator adds heading, gallery, heading, paragraph, quote, all empty', () => {
  const made = withStarter(doc(), 'pro', counter());
  assert.ok(made);
  assert.deepEqual(made.doc.blocks.map(shape), [
    'heading',
    'gallery',
    'heading',
    'paragraph',
    'quote',
  ]);
  assert.deepEqual(made.doc.blocks, [
    { id: 'strt0001', kind: 'text', variant: 'heading', text: '' },
    { id: 'strt0002', kind: 'gallery', images: [] },
    { id: 'strt0003', kind: 'text', variant: 'heading', text: '' },
    { id: 'strt0004', kind: 'text', variant: 'paragraph', text: '' },
    { id: 'strt0005', kind: 'quote', text: '' },
  ]);
  // Only the blocks change: style, accent, mode and cover are as they were.
  assert.deepEqual({ ...made.doc, blocks: [] }, doc());
  assert.equal(starterSize('creator'), 5);
});

test('Professional adds heading, paragraph, heading, gallery, heading, services, all empty', () => {
  const made = withStarter(
    doc({ style: 'professional', mode: 'light' }),
    'pro',
    counter(),
  );
  assert.ok(made);
  assert.deepEqual(made.doc.blocks.map(shape), [
    'heading',
    'paragraph',
    'heading',
    'gallery',
    'heading',
    'services',
  ]);
  for (const block of made.doc.blocks) {
    if ('text' in block) assert.equal(block.text, '');
    if ('images' in block) assert.deepEqual(block.images, []);
    if ('items' in block) assert.deepEqual(block.items, []);
  }
  assert.equal(starterSize('professional'), 6);
});

test('starter ids are unique, new and valid, with the real id maker too', () => {
  for (const style of ['creator', 'professional']) {
    const base = doc({ style });
    const made = withStarter(base, 'pro', (taken) => freshId(base, taken));
    assert.ok(made);
    const ids = made.doc.blocks.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z0-9]{8}$/);
  }
  // The id maker is told every id the starter has taken so far.
  const seen = [];
  const made = withStarter(doc(), 'pro', (taken) => {
    seen.push(new Set(taken));
    return `strt000${taken.size + 1}`;
  });
  assert.deepEqual(
    made.doc.blocks.map((b) => b.id),
    ['strt0001', 'strt0002', 'strt0003', 'strt0004', 'strt0005'],
  );
  assert.deepEqual(
    seen.map((s) => s.size),
    [0, 1, 2, 3, 4],
  );
});

test('a starter draft passes the strict write schema and holds no photo, image or video', () => {
  for (const style of ['creator', 'professional']) {
    const made = withStarter(doc({ style }), 'pro', counter());
    const parsed = studioDocumentSchema.safeParse(made.doc);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
    const counts = blockCounts(made.doc);
    assert.equal(counts.images, 0);
    assert.equal(counts.videos, 0);
    assert.ok(made.doc.blocks.every((b) => b.kind !== 'video'));
    assert.ok(made.doc.blocks.every((b) => b.kind !== 'photo'));
  }
});

test('every starter block is listed by empty-block until filled', () => {
  for (const style of ['creator', 'professional']) {
    const made = withStarter(doc({ style }), 'pro', counter());
    const empty = checkDesign(made.doc, ctx).issues.filter(
      (i) => i.rule === 'empty-block',
    );
    assert.equal(empty.length, made.doc.blocks.length, style);
    assert.deepEqual(
      empty.map((i) => i.at.block),
      made.doc.blocks.map((b) => b.id),
    );
  }
});

test('hints are placeholders keyed by the headings and never in the document', () => {
  const creator = withStarter(doc(), 'pro', counter());
  assert.deepEqual(creator.hints, {
    strt0001: 'e.g. My work',
    strt0003: 'e.g. About me',
  });
  const professional = withStarter(
    doc({ style: 'professional' }),
    'pro',
    counter(),
  );
  assert.deepEqual(professional.hints, {
    strt0001: 'e.g. About me',
    strt0003: 'e.g. My portfolio',
    strt0005: 'e.g. Work with me',
  });
  for (const made of [creator, professional]) {
    // Every hint names a heading of the starter.
    for (const id of Object.keys(made.hints)) {
      const block = made.doc.blocks.find((b) => b.id === id);
      assert.equal(block?.kind, 'text');
      assert.equal(block.variant, 'heading');
    }
    assert.doesNotMatch(JSON.stringify(made.doc), /e\.g\./);
  }
});

test('withStarter refuses a page with blocks and a Free account', () => {
  assert.equal(
    withStarter(doc({ blocks: [PARAGRAPH] }), 'pro', counter()),
    null,
  );
  assert.equal(withStarter(doc(), 'free', counter()), null);
  assert.equal(
    withStarter(doc({ style: 'professional' }), 'free', counter()),
    null,
  );
  assert.equal(withStarter(doc({ style: 'clear' }), 'pro', counter()), null);
  // A second press sees the first one's blocks and adds nothing.
  const once = withStarter(doc(), 'pro', counter());
  assert.equal(withStarter(once.doc, 'pro', counter()), null);
});

test('the line counts the blocks', () => {
  assert.equal(
    starterLine(5),
    'Adds 5 empty blocks you can fill in or remove. Nothing on your page moves.',
  );
  assert.equal(
    starterLine(6),
    'Adds 6 empty blocks you can fill in or remove. Nothing on your page moves.',
  );
});

// Templates (templates design §9.2; plan Task 7, ruling P-7): a template on its own style offers its
// own starter, titled for it, and its hints are derived from the blocks, so a reload keeps them.
test("the starter offer uses the template's blocks and hints, and hints come back after a reload", () => {
  const musician = applyTemplate(doc(), 'musician').doc;
  assert.deepEqual(starterOffer(musician), {
    title: 'Add the Musician blocks',
    count: 5,
  });
  const made = withStarter(musician, 'pro', counter());
  assert.ok(made);
  assert.deepEqual(made.doc.blocks, [
    { id: 'strt0001', kind: 'text', variant: 'heading', text: '' },
    { id: 'strt0002', kind: 'gallery', images: [] },
    { id: 'strt0003', kind: 'text', variant: 'heading', text: '' },
    { id: 'strt0004', kind: 'events', items: [] },
    { id: 'strt0005', kind: 'quote', text: '' },
  ]);
  // Hints stay text (ruling P-7) and are never in the document.
  assert.deepEqual(made.hints, {
    strt0001: 'e.g. My music',
    strt0003: 'e.g. Upcoming shows',
  });
  assert.doesNotMatch(JSON.stringify(made.doc), /e\.g\./);
  // The template fields ride along unchanged.
  assert.equal(made.doc.template, 'musician');
  // After a reload the session's hints are gone; the saved draft gives the same ones back.
  const saved = JSON.parse(JSON.stringify(made.doc));
  assert.deepEqual(derivedStarterHints(saved), made.hints);
  // A filled heading loses its hint; a page that no longer starts with the starter has none.
  const filled = structuredClone(saved);
  filled.blocks[0].text = 'Songs';
  assert.deepEqual(derivedStarterHints(filled), {
    strt0003: 'e.g. Upcoming shows',
  });
  assert.deepEqual(
    derivedStarterHints({ ...saved, blocks: saved.blocks.slice(1) }),
    {},
  );

  for (const id of STUDIO_TEMPLATE_IDS) {
    const t = STUDIO_TEMPLATES[id];
    const start = applyTemplate(doc(), id).doc;
    assert.deepEqual(starterOffer(start), {
      title: `Add the ${TEMPLATE_COPY.name[id]} blocks`,
      count: t.starter.length,
    });
    const each = withStarter(start, 'pro', counter());
    assert.deepEqual(
      each.doc.blocks.map(shape),
      t.starter.map((p) => p.variant ?? p.kind),
      id,
    );
    assert.deepEqual(derivedStarterHints(each.doc), each.hints, id);
    const parsed = studioDocumentSchema.safeParse(each.doc);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
    const empty = checkDesign(each.doc, ctx).issues.filter(
      (i) => i.rule === 'empty-block',
    );
    assert.equal(empty.length, each.doc.blocks.length, id);
  }

  // With the template hidden (another style), the style's own starter and title.
  const hidden = { ...musician, style: 'professional' };
  assert.deepEqual(starterOffer(hidden), {
    title: STARTER_TITLE,
    count: starterSize('professional'),
  });
  assert.equal(withStarter(hidden, 'pro', counter()).doc.blocks.length, 6);
  assert.deepEqual(derivedStarterHints(hidden), {});
  // No template: as built.
  assert.deepEqual(starterOffer(doc()), {
    title: STARTER_TITLE,
    count: starterSize('creator'),
  });
  // Free never gets it.
  assert.equal(withStarter(musician, 'free', counter()), null);
});
