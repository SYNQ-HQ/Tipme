import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../src/ops/referrals-ops.controller.ts', import.meta.url),
  'utf8',
);

// The 202 answer of a serious action lives in one helper; a copy would drift from it.
test('referral serious actions answer through the shared pendingOr helper', () => {
  assert.match(
    source,
    /import \{[^}]*\bpendingOr\b[^}]*\} from '\.\/serious-services\.js'/,
  );
  assert.match(source, /pendingOr[<(]/);
  assert.doesNotMatch(source, /response\.status\(202\)/);
});
