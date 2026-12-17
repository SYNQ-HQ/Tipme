import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectPausedNotice } from '../src/lib/collect-paused.ts';

const ISSUE = '01a283be-6278-72af-a513-da220829a199';

test('while You collect sign-ups are paused, staff are told why and where the issue is', () => {
  const notice = collectPausedNotice({ signupsPaused: { issueId: ISSUE } });
  assert.equal(notice?.title, 'You collect sign-ups are paused');
  assert.match(
    notice?.body ?? '',
    /TipMe’s balance is below what it holds for recipients/,
  );
  assert.match(notice?.body ?? '', /new sign-ups go to account collects/);
  assert.match(notice?.body ?? '', /until it’s resolved/);
  assert.deepEqual(notice?.action, {
    label: 'Open the issue',
    href: `/ops/issues/${ISSUE}`,
  });
});

test('no notice when sign-ups are not paused, nothing was read, or an older API says nothing', () => {
  assert.equal(collectPausedNotice({ signupsPaused: null }), null);
  assert.equal(collectPausedNotice(null), null);
  assert.equal(collectPausedNotice(undefined), null);
  assert.equal(collectPausedNotice({}), null);
});

test('an issue id is put in the link as a path segment, never as markup or a second path', () => {
  const notice = collectPausedNotice({
    signupsPaused: { issueId: '../x?y=<z>' },
  });
  assert.equal(notice?.action.href, '/ops/issues/..%2Fx%3Fy%3D%3Cz%3E');
});
