import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typedUsername } from '../src/lib/not-open.ts';

test('a username is read from a name, an @name or a whole link', () => {
  for (const typed of [
    'adaeze',
    ' @Adaeze ',
    'usetipme.xyz/@adaeze',
    'https://usetipme.xyz/@adaeze?src=qr',
    'https://usetipme.xyz/@adaeze/braids',
  ])
    assert.equal(typedUsername(typed), 'adaeze', typed);
});

test('what can’t be a username opens nothing', () => {
  for (const typed of [
    '',
    '@',
    'ad',
    'two words',
    '../dashboard',
    'a'.repeat(31),
    'ada-eze',
  ])
    assert.equal(typedUsername(typed), null, typed);
});
