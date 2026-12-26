import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isReservedHandle,
  normaliseHandle,
  suggestedHandles,
} from '../dist/index.js';

// A username for someone who hasn't picked one (owner-approved, 26 Dec 2026), from their own email.
test('best first: the whole name, then shorter, then a small addition', () => {
  assert.deepEqual(suggestedHandles('chioma.eze@example.com'), [
    'chioma_eze',
    'chiomaeze',
    'chioma_e',
    'its_chiomaeze',
    'iam_chiomaeze',
    'chiomaeze_ng',
  ]);
  assert.deepEqual(suggestedHandles('Tunde@yahoo.com'), [
    'tunde',
    'its_tunde',
    'iam_tunde',
    'tunde_ng',
  ]);
  assert.deepEqual(suggestedHandles('ade.bola.cuts@gmail.com').slice(0, 4), [
    'ade_bola_cuts',
    'adebolacuts',
    'ade_cuts',
    'ade_c',
  ]);
});

test('a number is never used: it is often a birth year or a phone number', () => {
  assert.equal(suggestedHandles('ada.edits94@gmail.com')[0], 'ada_edits');
  assert.deepEqual(suggestedHandles('08031234567@gmail.com'), []);
  for (const handle of suggestedHandles('kemi1994cuts2@gmail.com'))
    assert.doesNotMatch(handle, /\d/);
});

test('what follows a + is left out; accents are plain letters', () => {
  assert.equal(
    suggestedHandles('chioma.eze+tips@outlook.com')[0],
    'chioma_eze',
  );
  assert.equal(suggestedHandles('zoë.bright@gmail.com')[0], 'zoe_bright');
});

test('a work address with a general name uses the business’s; a mail company’s name is never used', () => {
  assert.equal(suggestedHandles('info@mamaputlekki.com')[0], 'mamaputlekki');
  for (const email of [
    'info@gmail.com',
    'hello@yahoo.co.uk',
    'support123@outlook.com',
    'jo@icloud.com',
    // A school's or office's part of a longer address says nothing about the person.
    'info@student.unilag.edu.ng',
    'info@unilag.edu.ng',
    '190401@students.example.com',
    'info@lagos.gov.ng',
  ])
    assert.deepEqual(suggestedHandles(email), [], email);
});

test('a business address in Nigeria or abroad works too', () => {
  assert.equal(suggestedHandles('info@mamaput.com.ng')[0], 'mamaput');
  assert.equal(suggestedHandles('info@mamaput.co.uk')[0], 'mamaput');
  assert.equal(suggestedHandles('info@mamaput.ng')[0], 'mamaput');
});

test('letters left over from a code are not a name', () => {
  for (const email of ['x7k2m9@gmail.com', 'a1b2c3d4@icloud.com'])
    assert.deepEqual(suggestedHandles(email), [], email);
  // An initial beside a real name is fine.
  assert.equal(suggestedHandles('j.okafor@gmail.com')[0], 'j_okafor');
});

test('nothing usable gives nothing, and never a name that can’t be a username', () => {
  for (const email of ['', '@', 'a@b.c', '...@gmail.com', 'х.у@gmail.com', 'x'])
    assert.deepEqual(suggestedHandles(email), [], email);
  for (const email of [
    `${'oluwadamilola'.repeat(3)}@gmail.com`,
    'oluwadamilola.adebayowilliams@gmail.com',
    'pay.tipme@gmail.com',
  ])
    for (const handle of suggestedHandles(email)) {
      assert.equal(normaliseHandle(handle), handle);
      assert.ok(handle.length <= 20, handle);
    }
  // The caller refuses reserved and taken names: this list doesn't.
  assert.equal(isReservedHandle(suggestedHandles('ada@gmail.com')[0]), true);
});
