import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STUDIO_PATH,
  coverThumbs,
  inPlaceText,
  presetEdit,
  profileEdit,
  startIndex,
  studioChip,
  thanksBody,
  thanksLocked,
} from '../src/lib/poster-studio.ts';

// The poster Page Studio (reference every-screen.html #/studio) behind the dashboard_poster switch:
// its decisions as pure functions. Saves go to today's endpoints with today's rules.

test('the studio path is the one route the poster serves', () => {
  assert.equal(STUDIO_PATH, '/dashboard/studio');
});

test('the chip reads "Page Studio", with " · Pro" on Free (reference lhd)', () => {
  assert.equal(studioChip('pro'), 'Page Studio');
  assert.equal(studioChip('free'), 'Page Studio · Pro');
  assert.equal(studioChip(undefined), 'Page Studio · Pro');
});

test('text typed on the phone: spaces collapse, ends trim, at most max characters', () => {
  assert.equal(inPlaceText('  Ada \n  Obi  ', 60), 'Ada Obi');
  assert.equal(inPlaceText('a'.repeat(70), 60), 'a'.repeat(60));
  // Code points, so an emoji is never cut in half.
  assert.equal(inPlaceText('😀😀😀', 2), '😀😀');
});

const profile = { displayName: 'Ada Obi', role: 'Barber', bio: 'Hi.' };

test('name: a new name is saved; an empty or unchanged one keeps the last', () => {
  assert.deepEqual(profileEdit('displayName', 'Ada O.', profile), {
    displayName: 'Ada O.',
  });
  assert.equal(profileEdit('displayName', '   ', profile), null);
  assert.equal(profileEdit('displayName', ' Ada  Obi ', profile), null);
  assert.deepEqual(profileEdit('displayName', 'x'.repeat(80), profile), {
    displayName: 'x'.repeat(60),
  });
});

test('what you do and bio: emptied clears them (null), unchanged saves nothing', () => {
  assert.deepEqual(profileEdit('role', '', profile), { role: null });
  assert.deepEqual(profileEdit('role', 'DJ', profile), { role: 'DJ' });
  assert.equal(profileEdit('role', 'Barber', profile), null);
  assert.deepEqual(profileEdit('bio', 'b'.repeat(300), profile), {
    bio: 'b'.repeat(280),
  });
  assert.equal(profileEdit('bio', '', { ...profile, bio: null }), null);
});

const amounts = {
  presetsMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
};

test('an amount typed on the phone is saved with the others and the same minimum', () => {
  const edit = presetEdit('7,500', 1, amounts);
  assert.deepEqual(edit, {
    kind: 'save',
    raised: false,
    body: { presetsMinor: ['200000', '750000', '1000000'], minMinor: '200000' },
  });
});

test('an amount under the smallest tip is raised to it, and says so', () => {
  const edit = presetEdit('1000', 2, amounts);
  assert.equal(edit.kind, 'save');
  assert.equal(edit.raised, true);
  assert.deepEqual(edit.body.presetsMinor, ['200000', '500000', '200000']);
});

test('nothing typed, not a number, or the same amount: nothing is saved', () => {
  assert.deepEqual(presetEdit('', 0, amounts), { kind: 'keep', raised: false });
  assert.deepEqual(presetEdit('abc', 0, amounts), {
    kind: 'keep',
    raised: false,
  });
  assert.deepEqual(presetEdit('5,000', 1, amounts), {
    kind: 'keep',
    raised: false,
  });
  // Raised to what is already there: nothing to save, but it still says the smallest tip.
  assert.deepEqual(presetEdit('500', 0, amounts), {
    kind: 'keep',
    raised: true,
  });
});

test('a chosen start stays while it is still offered, and is cleared when it is not', () => {
  const chosen = { ...amounts, startMinor: '500000' };
  assert.equal(presetEdit('3000', 0, chosen).body.startMinor, '500000');
  assert.equal(presetEdit('3000', 1, chosen).body.startMinor, null);
  // Never chosen: left out, so the server keeps none.
  assert.equal('startMinor' in presetEdit('3000', 0, amounts).body, false);
});

test('the highlighted amount is the page’s start: the chosen one, else ₦2,000 or the closest', () => {
  assert.equal(startIndex(amounts), 0);
  assert.equal(startIndex({ ...amounts, startMinor: '1000000' }), 2);
  assert.equal(
    startIndex({ presetsMinor: ['300000', '900000'], minMinor: '200000' }),
    0,
  );
  assert.equal(startIndex({ presetsMinor: [], minMinor: '200000' }), -1);
});

test('thank-you: Free saves the line only; Pro saves the card style and signature too', () => {
  assert.deepEqual(thanksBody('free', ' Thank you ', 'violet', true), {
    line: 'Thank you',
  });
  assert.deepEqual(thanksBody('pro', 'Thanks', 'night', false), {
    line: 'Thanks',
    style: 'night',
    signed: false,
  });
  assert.deepEqual(thanksBody('free', '   ', 'paper', false), { line: null });
});

test('thank-you card styles: only Paper is free; Violet and Night are Pro', () => {
  assert.equal(thanksLocked('free', 'paper'), false);
  assert.equal(thanksLocked('free', 'violet'), true);
  assert.equal(thanksLocked('free', 'night'), true);
  assert.equal(thanksLocked('pro', 'night'), false);
});

test('cover thumbnails: the style’s own cover types, in its order, with today’s names', () => {
  assert.deepEqual(
    coverThumbs('classic').map((c) => c.value),
    ['yours', 'gradient', 'plain'],
  );
  assert.deepEqual(
    coverThumbs('signboard').map((c) => c.value),
    ['yours', 'plain'],
  );
  for (const c of coverThumbs('classic')) assert.ok(c.label.length > 0);
});
