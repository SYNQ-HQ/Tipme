import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, SIGN_INKS, wrapWords } from '../src/lib/redesign-sign.ts';
import { businessCodesQuery } from '../src/lib/redesign-business.ts';
import { contrastRatio } from '../src/lib/qr-render.ts';

// One letter is one wide.
const wrap = (text, width, lines) =>
  wrapWords(text, width, lines, (words) => Array.from(words).length);

test('a name on a sign wraps, and ends in … only when it doesn’t fit', () => {
  assert.deepEqual(wrap('Mama Put, Yaba', 20, 2), ['Mama Put, Yaba']);
  assert.deepEqual(wrap('Mama Put, Yaba', 10, 2), ['Mama Put,', 'Yaba']);
  assert.deepEqual(wrap('Iya Basira and Daughters Catering', 12, 2), [
    'Iya Basira',
    'and Daughte…',
  ]);
  // One word wider than the card, alone, first or last.
  assert.deepEqual(wrap('Abcdefghijkl', 6, 1), ['Abcde…']);
  assert.deepEqual(wrap('Abcdefghijkl me', 6, 2), ['Abcde…', 'me']);
  assert.deepEqual(wrap('Me Abcdefghijkl', 6, 2), ['Me', 'Abcde…']);
  assert.deepEqual(wrap('', 6, 2), []);
  for (const line of wrap('Iya Basira and Daughters Amala', 9, 3))
    assert.ok(Array.from(line).length <= 9, line);
});

test('a name that would be cut is written smaller, down to a smallest size', () => {
  // One letter is as wide as its size.
  const fit = (text, width, lines) =>
    fitSize(
      text,
      width,
      lines,
      { size: 10, least: 4 },
      (words, size) => Array.from(words).length * size,
    );
  assert.equal(fit('Tip Ime', 70, 1), 10);
  const smaller = fit('Tip Blessing Okafor', 70, 3);
  assert.ok(smaller < 10 && smaller > 8, String(smaller));
  assert.ok(8 * smaller <= 70);
  assert.equal(fit('Oluwaseunfunmilayo', 60, 3), 4);
});

test('the words on both papers can be read', () => {
  for (const { ink, paper, name } of SIGN_INKS)
    assert.ok(contrastRatio(ink, paper) >= 4.5, name);
});

test('the print page keeps today’s addresses', () => {
  const ask = (query) => businessCodesQuery(new URLSearchParams(query));
  assert.deepEqual(ask('business=b1'), {
    businessId: 'b1',
    onlyPlace: null,
    onlyMember: null,
    start: 'sign',
  });
  assert.equal(ask('business=b1&member=m1').start, 'badge');
  assert.equal(ask('business=b1&format=badge').start, 'badge');
  assert.equal(ask('business=b1&format=tent&location=l1').start, 'tent');
  assert.equal(ask('business=b1&location=l1').onlyPlace, 'l1');
  assert.equal(ask('').businessId, '');
});
