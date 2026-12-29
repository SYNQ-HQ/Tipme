import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// A screen reader says the title first, and a row of tabs shows nothing else: thirteen dashboard
// pages were all "Dashboard | TipMe" (28 Dec 2026).
const ROOT = new URL('../src/app/dashboard/', import.meta.url);
const pages = globSync('**/page.tsx', { cwd: ROOT }).sort();
const titleOf = (page) =>
  /export const metadata: Metadata = \{\s*title: '?([^'\n]+?)'?,?\s*\}/.exec(
    readFileSync(new URL(page, ROOT), 'utf8'),
  )?.[1];

test('every dashboard page has a name of its own', () => {
  assert.ok(pages.length > 30, String(pages.length));
  const named = new Map();
  for (const page of pages) {
    // Home is the layout's own "Dashboard".
    if (page === 'page.tsx') continue;
    const title = titleOf(page);
    assert.ok(title, `${page} has no title`);
    assert.equal(named.get(title), undefined, `${page}: ${title}`);
    named.set(title, page);
    const parts = title.split(' · ');
    assert.equal(new Set(parts).size, parts.length, `${page}: ${title}`);
  }
});
