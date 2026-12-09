import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mailboxKey } from '../dist/index.js';

// Security re-review M-1/M-2 (PR #407): the key that email codes are counted under. One mailbox
// written several ways must share one key, including full-width and Unicode spellings of its
// domain. A key only: nobody's address is rejected or rewritten by it.

test('+tags, Gmail dots and googlemail share one key', () => {
  for (const email of [
    'victim@gmail.com',
    'Victim+1@gmail.com',
    'v.i.c.t.i.m@googlemail.com',
  ])
    assert.equal(mailboxKey(email), 'victim@gmail.com');
});

test('a full-width domain shares the key of its plain spelling', () => {
  assert.equal(mailboxKey('victim@ｇｍａｉｌ.com'), 'victim@gmail.com');
  assert.equal(mailboxKey('ｖｉｃｔｉｍ@ｇｍａｉｌ.com'), 'victim@gmail.com');
});

test('a Unicode domain shares the key of its punycode spelling', () => {
  assert.equal(
    mailboxKey('anna@bücher.de'),
    mailboxKey('anna@xn--bcher-kva.de'),
  );
  assert.equal(mailboxKey('anna@BÜCHER.de'), 'anna@xn--bcher-kva.de');
});

test('a domain with no ASCII form keeps its own spelling rather than collapsing to empty', () => {
  assert.equal(mailboxKey('a@b c.com'), 'a@b c.com');
});
