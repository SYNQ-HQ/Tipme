import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = (path) =>
  readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');

// UI-20: the same download was a quiet text button on Tips and a bordered button on Earnings.
test('Download as CSV is the same secondary button on Tips and Earnings', async () => {
  for (const path of [
    'app/dashboard/tips/tips-view.tsx',
    'app/dashboard/earnings/earnings-view.tsx',
  ]) {
    const src = await source(path);
    const button =
      /<Button\s+variant="(\w+)"[^>]*>(?:(?!<\/Button>)[\s\S])*Download as CSV/.exec(
        src,
      );
    assert.ok(button, path);
    assert.equal(button[1], 'secondary', path);
  }
});
