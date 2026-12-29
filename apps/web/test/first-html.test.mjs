import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const page = (path) =>
  readFileSync(new URL(`../src/app/${path}/page.tsx`, import.meta.url), 'utf8');

// Browser tests open both on a copy built with NEXT_PUBLIC_PRETEND_DELIVERY=on, which production's
// build never is (scripts/workflow-contracts.test.mjs).
test('the design specimens are a 404 in production, by the gate /dev/inbox has', () => {
  const gate =
    /process\.env\.NODE_ENV === 'production' &&\s+process\.env\.NEXT_PUBLIC_PRETEND_DELIVERY !== 'on'\s+\)\s+notFound\(\);/;
  assert.match(page('dev/inbox'), gate);
  for (const path of ['preview-states', 'design-system'])
    assert.match(page(path), gate, path);
});

test('the business page knows whether businesses are open before it sends anything', () => {
  const source = page('for-businesses');
  assert.match(source, /const flags = await getReleaseFlags\(\);/);
  // A Suspense fallback would put "on its way" in the first HTML of an open copy.
  assert.doesNotMatch(source, /Suspense|ReleaseFlagsSlot|fallback=/);
});
