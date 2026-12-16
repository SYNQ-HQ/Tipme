import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { forbiddenIn } from './forbidden.mjs';

const content = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'content',
  'docs',
);
const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
const page = (slug) => readFileSync(join(content, `${slug}.mdx`), 'utf8');

export const PAGES = [
  'index',
  'quick-start',
  'errors',
  'reference/index',
  'guides/button-and-widget',
  'guides/tip-links-and-qr',
  'guides/api-keys',
  'guides/test-mode',
  'guides/webhooks',
  'guides/connect-with-tipme',
  'whats-new',
];

for (const slug of PAGES) {
  test(`${slug} has a title and a description`, () => {
    const front = /^---\n([\s\S]*?)\n---/.exec(page(slug))?.[1] ?? '';
    assert.match(front, /^title: \S/m);
    assert.match(front, /^description: \S/m);
  });
}

// Nothing of the public API is built yet: every page that describes it says so.
for (const slug of PAGES.filter((s) => s !== 'guides/tip-links-and-qr')) {
  test(`${slug} marks what is not built as Coming soon`, () => {
    assert.match(page(slug), /Coming soon/);
  });
}

test('tip links describe only what exists today, and mark the rest Coming soon', () => {
  const text = page('guides/tip-links-and-qr');
  assert.match(text, /https:\/\/usetipme\.xyz\/@yourhandle/);
  assert.match(text, /My QR/);
  const [today, later = ''] = text.split('## Coming soon');
  assert.doesNotMatch(today, /preset amount|source tag/i);
  assert.match(later, /preset amount/i);
  assert.match(later, /source tag/i);
});

test('the quick start uses a test key, never a live one', () => {
  const text = page('quick-start');
  assert.match(text, /tm_test_sk_/);
  assert.doesNotMatch(text, /tm_live_/);
});

test('no page names a provider, carries a badge or claims an approval', () => {
  for (const file of files(content)) {
    assert.deepEqual(
      forbiddenIn(readFileSync(file, 'utf8')),
      [],
      relative(content, file),
    );
  }
});
