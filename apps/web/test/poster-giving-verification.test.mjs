import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lampOf,
  paperLean,
  stepHintShown,
} from '../src/lib/poster-giving-verification.ts';

// The poster Get ready and Verification's decisions (the Giving board's G11 on the base scene), as
// pure functions.

test('lampOf: a done step is lit with its tick, the current one rings, the rest are off', () => {
  assert.equal(lampOf('done'), 'done');
  assert.equal(lampOf('current'), 'now');
  assert.equal(lampOf('waiting'), 'off');
});

test('stepHintShown: the categories line always, the others only at the current step', () => {
  assert.equal(stepHintShown('categories', 'done'), true);
  assert.equal(stepHintShown('categories', 'waiting'), true);
  assert.equal(stepHintShown('send', 'current'), true);
  assert.equal(stepHintShown('send', 'done'), false);
  assert.equal(stepHintShown('bank', 'waiting'), false);
  assert.equal(stepHintShown('bank', 'current'), true);
});

test('paperLean: sent documents lean left, then right, as the board’s papers', () => {
  assert.equal(paperLean(0), -2);
  assert.equal(paperLean(1), 2);
  assert.equal(paperLean(2), -2);
});
