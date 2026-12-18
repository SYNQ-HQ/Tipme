import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The issues inbox (today's admin, app/ops/issues) shows up to 50 rows a page, each a link to the
// issue. In a production build every row link in view prefetched /ops/issues/<id>, so a full inbox
// fired dozens of requests at once and the list's own reads queued behind them (the e2e note on
// 5e9078287: the rows' prefetches filled 250 resource-timing entries within seconds). A row opens
// one issue at a time, so the rows never prefetch.

const page = readFileSync(
  new URL('../src/app/ops/issues/page.tsx', import.meta.url),
  'utf8',
);

test('the issues inbox rows link to the issue without prefetching it', () => {
  const rows = [
    ...page.matchAll(
      /<Link\b[^>]*href=\{`\/ops\/issues\/\$\{issue\.id\}`\}[^>]*>/g,
    ),
  ];
  assert.equal(rows.length, 1, 'one row link to /ops/issues/<id>');
  assert.match(rows[0][0], /\bprefetch=\{false\}/);
});
