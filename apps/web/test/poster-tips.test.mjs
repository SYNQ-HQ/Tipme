import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { posterTipsPhase } from '../src/lib/poster-tips.ts';

// The poster Tips (plan 2026-12-13-dashboard-tips-fidelity, Task 1): which part of the screen
// shows, from what today's list read says.

const base = { failed: false, items: [{}], filter: 'all', searched: '' };

test('posterTipsPhase: failed wins over everything', () => {
  assert.equal(
    posterTipsPhase({ ...base, failed: true, items: null }),
    'failed',
  );
  assert.equal(posterTipsPhase({ ...base, failed: true }), 'failed');
});

test('posterTipsPhase: no read yet is loading', () => {
  assert.equal(posterTipsPhase({ ...base, items: null }), 'loading');
});

test('posterTipsPhase: no tip at all is none', () => {
  assert.equal(posterTipsPhase({ ...base, items: [] }), 'none');
});

test('posterTipsPhase: a search with no rows is nomatch, never none', () => {
  assert.equal(
    posterTipsPhase({ ...base, items: [], searched: 'ada' }),
    'nomatch',
  );
});

test('posterTipsPhase: a filter with no rows is nomatch', () => {
  for (const filter of ['notes', 'confirming'])
    assert.equal(posterTipsPhase({ ...base, items: [], filter }), 'nomatch');
});

test('posterTipsPhase: the anonymous filter with no rows is nomatch', () => {
  assert.equal(
    posterTipsPhase({ ...base, items: [], filter: 'anonymous' }),
    'nomatch',
  );
});

test('posterTipsPhase: rows are a list', () => {
  assert.equal(posterTipsPhase(base), 'list');
  assert.equal(
    posterTipsPhase({ ...base, filter: 'anonymous', searched: 'x' }),
    'list',
  );
});

/** Every .ts/.tsx file under `dir`, as a path relative to src/. */
function sources(dir, base = '') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const url = new URL(entry, dir);
    if (statSync(url).isDirectory())
      out.push(...sources(new URL(`${entry}/`, dir), `${base}${entry}/`));
    else if (/\.tsx?$/.test(entry)) out.push(`${base}${entry}`);
  }
  return out;
}

test('the list read (`/v1/me/tips?`) is written in use-tips.ts only', () => {
  const found = [];
  for (const dir of [
    'app/dashboard/tips/',
    'components/dashboard-poster/tips/',
  ])
    for (const file of sources(new URL(`../src/${dir}`, import.meta.url), dir))
      if (
        readFileSync(
          new URL(`../src/${file}`, import.meta.url),
          'utf8',
        ).includes('`/v1/me/tips?')
      )
        found.push(file);
  assert.deepEqual(found, ['app/dashboard/tips/use-tips.ts']);
});
