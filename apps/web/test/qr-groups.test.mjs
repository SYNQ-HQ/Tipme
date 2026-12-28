import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRO_QR_STYLES } from '@tipme/contracts';
import { groupDesigns, waitingDesigns } from '../src/lib/qr-groups.ts';

const item = (id, kind) => ({
  id,
  name: id,
  kind,
  locked: true,
  thumb: '',
  note: null,
});

test('designs keep the API order inside Patterns, Cards and Photo', () => {
  const items = [
    item('heart', 'style'),
    item('jewel', 'style'),
    item('mosaic', 'photo'),
    item('indigo', 'card'),
    item('woven', 'card'),
    item('naira', 'style'),
  ];
  const groups = groupDesigns(items);
  assert.deepEqual(
    groups.map((g) => [g.id, g.legend, g.items.map((i) => i.id)]),
    [
      ['patterns', 'Patterns', ['heart', 'jewel', 'naira']],
      ['cards', 'Cards', ['indigo', 'woven']],
      ['photo', 'Photo', ['mosaic']],
    ],
  );
  // Every design is listed exactly once.
  assert.equal(
    groups.reduce((n, g) => n + g.items.length, 0),
    items.length,
  );
});

test('an unknown kind joins Patterns; an empty group is dropped', () => {
  const groups = groupDesigns([
    item('heart', 'style'),
    item('future', 'hologram'),
    item('mosaic', 'photo'),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.id, g.items.map((i) => i.id)]),
    [
      ['patterns', ['heart', 'future']],
      ['photo', ['mosaic']],
    ],
  );
  assert.deepEqual(groupDesigns([]), []);
});

test('while the list is on its way, every design has its place, named and in its group', () => {
  const waiting = waitingDesigns(false);
  assert.deepEqual(waiting.map((d) => d.id).sort(), [...PRO_QR_STYLES].sort());
  assert.deepEqual(
    groupDesigns(waiting).map((g) => g.id),
    ['patterns', 'cards', 'photo'],
  );
  for (const design of waiting) {
    assert.ok(design.name);
    assert.equal(design.thumb, '', 'no picture is asked for yet');
    assert.equal(design.locked, true, 'locked on Free, as the list will say');
  }
  assert.ok(waitingDesigns(true).every((design) => !design.locked));
});
