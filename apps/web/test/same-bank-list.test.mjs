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
  const labels = source('../../../packages/contracts/src/issue-labels.ts');
  assert.match(labels, /collect_same_bank: COLLECT_SAME_BANK_WORDS\.listLabel/);
  assert.ok(!labels.includes('Bank account shared by two recipients'));
});

test('a refused generic close of a shared-bank issue says where to clear it', async () => {
  const { refusalWords, SAME_BANK_CLEAR_POINTER } =
    await import('../src/lib/ops-answers.ts');
  assert.equal(
    SAME_BANK_CLEAR_POINTER,
    'Clear this from You collect → Transfers. It needs a second person.',
  );
  assert.equal(
    refusalWords({ status: 409, code: 'ISSUE_SAME_BANK_CLEAR' }),
    SAME_BANK_CLEAR_POINTER,
  );
});

// Both the issue page and the poster's issue sheet render this one detail screen.
test('the issue page and the poster sheet share one issue detail', () => {
  assert.match(source('app/ops/issues/[issueId]/page.tsx'), /<IssueDetail /);
  assert.match(source('app/ops/issues/poster-issues.tsx'), /<IssueDetail/);
});

test('the issue screen offers no generic close for a shared-bank issue, and links to Transfers', () => {
  const page = source('app/ops/issues/issue-detail.tsx');
  assert.match(page, /issue\.kind !== 'collect_same_bank'/);
  assert.match(page, /href="\/ops\/collect\/transfers"/);
  assert.match(page, /SAME_BANK_CLEAR_POINTER/);
});

// The staff notice (owner, 7 Dec 2026): a pair sharing a bank account that holds nothing. One person
// closes it with the normal Resolve; only `collect_same_bank` is sent to Transfers.
test('the notice kind has its own words in the issue list', () => {
  assert.equal(
    COLLECT_SAME_BANK_WORDS.noticeLabel,
    'Bank account shared by two pages, nothing held',
  );
  const labels = source('../../../packages/contracts/src/issue-labels.ts');
  assert.match(
    labels,
    /same_bank_notice: COLLECT_SAME_BANK_WORDS\.noticeLabel/,
  );
});

test('the issue screen offers the normal Resolve for a notice', () => {
  const page = source('app/ops/issues/issue-detail.tsx');
  // The Resolve action is withheld from collect_same_bank alone, never from the notice.
  assert.ok(!page.includes('same_bank_notice'));
  const resolve = page.slice(
    page.indexOf("can(access, 'issues.resolve')"),
    page.indexOf('submit="Resolve issue"'),
  );
  assert.match(resolve, /issue\.kind !== 'collect_same_bank'/);
  assert.doesNotMatch(resolve, /startsWith|includes\(issue\.kind\)/);
});
