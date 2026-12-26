import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alertsLine,
  bareLink,
  onFreeAgain,
  placeOf,
  SETTINGS,
  sideBySide,
  wholeLink,
} from '../src/lib/redesign-settings.ts';
import { POSTER_SETTINGS_SECTIONS } from '../src/lib/poster-settings.ts';

test('every link today’s Settings answers still opens something', () => {
  for (const { id } of POSTER_SETTINGS_SECTIONS)
    assert.equal(placeOf(`#${id}`).part, id);
  for (const { id } of SETTINGS)
    assert.deepEqual(placeOf(`#${id}`), { part: id, sheet: null });
  assert.deepEqual(placeOf('#get-paid'), { part: 'paid', sheet: null });
  assert.deepEqual(placeOf('#handle'), { part: 'page', sheet: 'username' });
  assert.deepEqual(placeOf('#tip-amounts'), { part: 'page', sheet: 'amounts' });
  assert.deepEqual(placeOf('#recovery'), {
    part: 'security',
    sheet: 'recovery',
  });
});

test('no hash, or one nobody knows, opens no part', () => {
  for (const hash of ['', '#', '#nope', '#constructor', '#__proto__'])
    assert.deepEqual(placeOf(hash), { part: null, sheet: null }, hash);
});

test('a typed link is made whole, and shown short', () => {
  assert.equal(wholeLink(' instagram.com/ada '), 'https://instagram.com/ada');
  assert.equal(wholeLink('http://ada.ng'), 'http://ada.ng');
  assert.equal(wholeLink('javascript:alert(1)'), 'javascript:alert(1)');
  assert.equal(wholeLink('  '), '');
  assert.equal(bareLink('https://www.tiktok.com/@ada/'), 'tiktok.com/@ada');
});

test('notifications in one line', () => {
  assert.equal(
    alertsLine([true, true, false], false),
    '2 of 3 emails on, sound off',
  );
});

test('the comparison never makes up a price or a rate', () => {
  const none = sideBySide({ price: null, rates: null, kept: null });
  assert.ok(!none.some((row) => /₦|%/.test(row.free + row.pro)));
  const all = sideBySide({
    price: '₦3,000',
    rates: { freePercent: 5, proPercent: 2.5 },
    kept: null,
  });
  assert.deepEqual(all[1], { what: 'TipMe keeps', free: '5%', pro: '2.5%' });
  assert.ok(
    !onFreeAgain({ rates: null, amounts: '₦2,000' }).some(
      (row) => row.what === 'Fee',
    ),
  );
});
