import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CURSOR_KEY,
  effectRuns,
  MOMENTS_KEY,
  readCursor,
  readMomentsOn,
  writeCursor,
  writeMomentsOn,
} from '../src/lib/dashboard-prefs.ts';

// Fix batch C (owner, 14 Dec 2026): the poster dashboard's own choices, kept in this browser as the
// sound toggle keeps its own. Money moments on, and the heart cursor, unless the person says not.

const memory = () => {
  const saved = new Map();
  return {
    saved,
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
  };
};
const blocked = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

test('money moments are on until turned off, and the choice is kept', () => {
  assert.equal(MOMENTS_KEY, 'tm-dp-moments');
  assert.equal(readMomentsOn(null), true);
  assert.equal(readMomentsOn(blocked), true);
  const storage = memory();
  assert.equal(readMomentsOn(storage), true);
  writeMomentsOn(storage, false);
  assert.equal(storage.saved.get(MOMENTS_KEY), '0');
  assert.equal(readMomentsOn(storage), false);
  writeMomentsOn(storage, true);
  assert.equal(readMomentsOn(storage), true);
  // Storage that refuses never throws.
  writeMomentsOn(blocked, false);
  writeMomentsOn(null, false);
});

test('the cursor is the heart until Normal is chosen, and the choice is kept', () => {
  assert.equal(CURSOR_KEY, 'tm-dp-cursor');
  assert.equal(readCursor(null), 'heart');
  assert.equal(readCursor(blocked), 'heart');
  const storage = memory();
  assert.equal(readCursor(storage), 'heart');
  writeCursor(storage, 'normal');
  assert.equal(storage.saved.get(CURSOR_KEY), 'normal');
  assert.equal(readCursor(storage), 'normal');
  writeCursor(storage, 'heart');
  assert.equal(readCursor(storage), 'heart');
  // Anything else saved there reads as the default.
  storage.setItem(CURSOR_KEY, 'sparkle');
  assert.equal(readCursor(storage), 'heart');
  writeCursor(blocked, 'normal');
  writeCursor(null, 'normal');
});

const all = {
  moments: true,
  cursor: 'heart',
  reduced: false,
  lite: false,
  fine: true,
};

test('effectRuns heart: the Heart choice on a mouse or pen, never reduced, lite or Normal', () => {
  assert.equal(effectRuns('heart', all), true);
  assert.equal(effectRuns('heart', { ...all, cursor: 'normal' }), false);
  assert.equal(effectRuns('heart', { ...all, fine: false }), false);
  assert.equal(effectRuns('heart', { ...all, reduced: true }), false);
  assert.equal(effectRuns('heart', { ...all, lite: true }), false);
  // The money moments switch has nothing to do with the cursor.
  assert.equal(effectRuns('heart', { ...all, moments: false }), true);
});

test('effectRuns wipe: on every pointer, never reduced or lite; no setting of its own', () => {
  assert.equal(effectRuns('wipe', all), true);
  assert.equal(effectRuns('wipe', { ...all, fine: false }), true);
  assert.equal(effectRuns('wipe', { ...all, cursor: 'normal' }), true);
  assert.equal(effectRuns('wipe', { ...all, moments: false }), true);
  assert.equal(effectRuns('wipe', { ...all, reduced: true }), false);
  assert.equal(effectRuns('wipe', { ...all, lite: true }), false);
});

test('effectRuns moments: the switch alone decides; reduced motion and lite only play it still', () => {
  assert.equal(effectRuns('moments', all), true);
  assert.equal(effectRuns('moments', { ...all, moments: false }), false);
  assert.equal(effectRuns('moments', { ...all, fine: false }), true);
  assert.equal(effectRuns('moments', { ...all, reduced: true }), true);
  assert.equal(effectRuns('moments', { ...all, lite: true }), true);
  assert.equal(
    effectRuns('moments', { ...all, moments: false, reduced: true }),
    false,
  );
});
