import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { lastTippedLine } from '../src/lib/business/place-words.ts';

// What a customer sees at a business, redesigned (24 Dec 2026), behind dashboard_redesign.

test('the last tip here is told by its Lagos day', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const said = (at) => lastTippedLine(at, now);
  assert.equal(said('2026-12-14T10:00:00Z'), 'You tipped them on 14 December');
  assert.equal(said('2026-12-24T08:00:00Z'), 'You tipped them today');
  // Half past midnight in Lagos is still the day before in London.
  assert.equal(said('2026-12-23T23:30:00Z'), 'You tipped them today');
  assert.equal(
    said('2025-12-14T10:00:00Z'),
    'You tipped them on 14 December 2025',
  );
  assert.equal(said('nonsense'), 'You tipped them before');
  assert.equal(said(null), 'You tipped them before');
});

const SRC = new URL('../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');

test('every rule of the customer pages sits under .plc, or reads it from the document', () => {
  const css = read('components/business/place/place.css').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  const heads = css
    .split('{')
    .slice(0, -1)
    .map((part) => part.split(/[;}]/).at(-1).trim())
    .filter((head) => !head.startsWith('@'));
  assert.ok(heads.length > 30);
  for (const head of heads)
    assert.match(head, /^(\.plc|(body|html):has\(\s*main\.plc)/, head);
});

test('its sheet is loaded only by the pages that show it', () => {
  const importers = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(dir, SRC))) {
      const path = `${dir}${entry}`;
      if (statSync(new URL(path, SRC)).isDirectory()) walk(`${path}/`);
      else if (/\.tsx?$/.test(path) && /place\.css['"]/.test(read(path)))
        importers.push(path);
    }
  };
  walk('');
  assert.deepEqual(importers, ['components/business/place/place-sheet.tsx']);
  assert.match(
    read('components/business/place/place-styles.tsx'),
    /dynamic\(\(\) => import\('\.\/place-sheet'\)\)/,
  );
});
