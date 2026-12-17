import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(docs, '..', 'web');
const sha = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

// The docs site keeps its own copies (no import across apps); they must stay the web app's files.
const COPIES = {
  'fonts/Manrope-Latin.woff2': 'src/fonts/Manrope-Latin.woff2',
  'fonts/Inter-400-700.woff2': 'src/fonts/Inter-400-700.woff2',
  'fonts/OFL-Manrope.txt': 'src/fonts/OFL-Manrope.txt',
  'fonts/OFL-Inter.txt': 'src/fonts/OFL-Inter.txt',
  'public/brand/tipme-wordmark-ink.png': 'public/brand/tipme-wordmark-ink.png',
  'public/brand/tipme-wordmark-accent.png':
    'public/brand/tipme-wordmark-accent.png',
  'public/icons/favicon-32.png': 'public/icons/favicon-32.png',
  'public/icons/favicon-48.png': 'public/icons/favicon-48.png',
  'public/icons/apple-touch-icon.png': 'public/icons/apple-touch-icon.png',
};

for (const [copy, original] of Object.entries(COPIES)) {
  test(`${copy} is byte-identical to apps/web/${original}`, () => {
    assert.equal(sha(join(docs, copy)), sha(join(web, original)));
  });
}
