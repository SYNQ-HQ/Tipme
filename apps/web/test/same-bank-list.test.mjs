import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLLECT_SAME_BANK_WORDS } from '@tipme/contracts/copy';
import { SAME_BANK_KIND_WORDS } from '../src/lib/collect-ops-words.ts';

// You collect trust limits, Task 6 (spec 2026-12-05 §4.5): the same-bank list on Ops → You collect →
// Transfers shows direct pages too. Its label is the owner's words, kept in one place, and each row
// says whether the page is direct or on You collect.
const source = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('the same-bank list label is the agreed words', () => {
  assert.equal(
    COLLECT_SAME_BANK_WORDS.listLabel,
    'Bank account shared by two pages',
  );
});

test('each row says Direct or You collect', () => {
  assert.deepEqual(SAME_BANK_KIND_WORDS, {
    direct: 'Direct',
    collect: 'You collect',
  });
  const page = source('app/ops/collect/transfers/page.tsx');
  assert.match(page, /COLLECT_SAME_BANK_WORDS\.listLabel/);
  assert.match(page, /SAME_BANK_KIND_WORDS\[row\.kind\]/);
  assert.ok(!page.includes('Shared bank accounts'), 'the old heading is gone');
});

test('the issue list names the kind with the same words', () => {
  const client = source('lib/ops-client.ts');
  assert.match(client, /collect_same_bank: COLLECT_SAME_BANK_WORDS\.listLabel/);
  assert.ok(!client.includes('Bank account shared by two recipients'));
});
