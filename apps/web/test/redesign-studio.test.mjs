import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COVER_ANIMATIONS,
  COVER_DESIGNS,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  defaultStudioDocument,
} from '@tipme/contracts';
import {
  HEART_COVERS,
  PICTURE_COVERS,
  addTitle,
  blockProblem,
  blockWords,
  coverKey,
  coverSaid,
  failureWords,
  kindHint,
  movingHint,
  movingLocked,
  passingLine,
  publishLines,
  statusWords,
  studioScreen,
  styleLine,
} from '../src/lib/redesign-studio.ts';
import { addKinds } from '../src/app/dashboard/studio/blocks-model.ts';

const status = (over = {}) =>
  statusWords({
    save: 'saved',
    changed: false,
    previewing: false,
    live: true,
    lapsed: false,
    ...over,
  });

test('the line under the preview says whether people see this', () => {
  assert.equal(status(), 'This is what people see now');
  assert.equal(status({ changed: true }), 'Saved. Not published yet');
  assert.equal(status({ save: 'pending', changed: true }), 'Saving…');
  assert.equal(status({ save: 'failed', changed: true }), 'Not saved');
  // A preview is never saved, whatever the last save did.
  assert.equal(
    status({ previewing: true, save: 'failed' }),
    'Trying a Pro style. Not saved',
  );
});

test('nobody is told people see a design they do not see', () => {
  assert.doesNotMatch(status({ live: false }), /see now/);
  assert.doesNotMatch(status({ lapsed: true }), /see now/);
});

test('every TipMe cover is in one group, and only one', () => {
  const ids = [...HEART_COVERS, ...PICTURE_COVERS].map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), COVER_DESIGNS.map((d) => d.id).sort());
  assert.equal(HEART_COVERS.length, 6);
});

test('one cover is chosen at a time, and a photo covers TipMe’s own', () => {
  const none = { design: null, colour: 'neutral' };
  const danfo = { design: 'danfo', colour: 'neutral' };
  assert.equal(coverKey('gradient', danfo, true), 'gradient');
  assert.equal(coverKey('yours', danfo, true), 'photo');
  assert.equal(coverKey('yours', danfo, false), 'design:danfo');
  assert.equal(
    coverKey('yours', { ...none, animation: 'rise' }, false),
    'moving:rise',
  );
  assert.equal(coverKey('yours', none, false), 'auto');
});

test('a saved cover is only said to be on the page when it is', () => {
  const danfo = { design: 'danfo', colour: 'neutral' };
  const now = { photo: false, publishedCover: 'yours', live: true };
  assert.equal(coverSaid(danfo, now), 'Danfo is on your page now.');
  assert.match(coverSaid(danfo, { ...now, photo: true }), /Publish to replace/);
  assert.match(
    coverSaid(danfo, { ...now, publishedCover: 'gradient' }),
    /Publish to show/,
  );
  assert.equal(coverSaid(danfo, { ...now, live: false }), 'Danfo saved.');
});

test('moving covers say what Free gets, from the list itself', () => {
  for (const a of COVER_ANIMATIONS) {
    assert.equal(movingHint(a.id, 'pro'), null);
    assert.match(movingHint(a.id, 'free'), a.pro ? /still picture/ : /once/);
    if (a.pro) assert.ok(movingLocked(a.name).startsWith(a.name));
    else assert.ok(movingLocked('Pulse').includes(a.name));
  }
  assert.equal(movingHint(null, 'free'), null);
});

test('the style line counts the free styles', () => {
  assert.ok(
    styleLine('free', 'stage').startsWith(`${STUDIO_FREE_STYLES.length} are`),
  );
  assert.equal(styleLine('pro', 'stage'), STUDIO_STYLES.stage.mood);
});

test('every kind of block has its own words', () => {
  for (const { kind } of addKinds('pro')) {
    assert.ok(kindHint(kind), kind);
    assert.notEqual(addTitle(kind), 'Add a block', kind);
  }
});

test('an unfinished block says what is missing and where', () => {
  const id = 'aaaaaaaa';
  assert.equal(
    blockProblem({ id, kind: 'text', variant: 'heading', text: '' }).field,
    'text',
  );
  const photo = { id, kind: 'photo', imageId: 'x', alt: '' };
  assert.equal(blockProblem(photo).field, 'alt');
  assert.equal(blockProblem({ ...photo, decorative: true }), null);
  assert.equal(blockProblem({ ...photo, alt: 'Braids' }), null);
  assert.equal(blockProblem({ ...photo, imageId: '' }).field, 'photo');
  assert.equal(blockProblem({ id, kind: 'video', url: '' }).field, 'link');
  assert.ok(blockProblem({ id, kind: 'gallery', images: [] }));
  assert.ok(blockProblem({ id, kind: 'services', items: [] }));
  assert.ok(blockProblem({ id, kind: 'events', items: [] }));
});

test('the publish sheet names the cover people will get', () => {
  const doc = defaultStudioDocument();
  const danfo = { design: 'danfo', colour: 'neutral' };
  assert.equal(publishLines(doc, danfo, null, false).cover, 'Danfo');
  assert.equal(publishLines(doc, danfo, null, true).cover, 'Your photo');
  assert.equal(
    publishLines(doc, danfo, { action: 'remove' }, true).cover,
    'Danfo',
  );
  assert.equal(
    publishLines({ ...doc, cover: 'plain' }, danfo, null, true).cover,
    'Plain',
  );
  assert.equal(publishLines(doc, danfo, null, false).blocks, '0');
});

test('a failed publish never says it didn’t go through when it might have', () => {
  assert.match(failureWords('network', true, false), /couldn’t confirm/);
  for (const why of ['network', 'stale', 'unavailable', 'other'])
    assert.doesNotMatch(failureWords(why, true, true), /Page Studio|draft/i);
});

test('the page’s weight is said as what it means', () => {
  assert.equal(
    passingLine('Page weight: 120 KB of 2 MB'),
    'Loads fast on phones',
  );
  assert.equal(passingLine('Long words fit'), 'Long words fit');
});

test('the preview fits its room in whole pixels', () => {
  assert.deepEqual(studioScreen(500, true), { w: 342, h: 622 });
  assert.deepEqual(studioScreen(300.6, false), { w: 282, h: 322 });
});

test('a long quote is given whole to its row, never cut in a word', () => {
  const text = 'Best braids in Surulere, and she plays good music all day.';
  assert.equal(blockWords({ id: 'a', kind: 'quote', text }, 'cut'), text);
  assert.equal(
    blockWords({ id: 'a', kind: 'quote', text: '' }, 'No words yet'),
    'No words yet',
  );
  assert.equal(
    blockWords({ id: 'a', kind: 'events', items: [] }, 'No events yet'),
    'No events yet',
  );
});
