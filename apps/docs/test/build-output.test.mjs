import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { forbiddenIn } from './forbidden.mjs';

// The static export (`next build`, output: 'export'). turbo runs `test` after `build`, so CI always
// has it; locally, run the build first.
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');
const skip =
  existsSync(out) || process.env.CI
    ? false
    : 'no build: run `pnpm --filter @tipme/docs build` first';
const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
const html = (path) => readFileSync(join(out, path, 'index.html'), 'utf8');
// The text a reader sees: no scripts or styles, tags and entities flattened.
const visible = (markup) =>
  markup
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#123;|&#x7B;/gi, '{')
    .replace(/&#125;|&#x7D;/gi, '}');

const PAGES = [
  '',
  'quick-start',
  'errors',
  'reference',
  'guides/button-and-widget',
  'guides/tip-links-and-qr',
  'guides/api-keys',
  'guides/test-mode',
  'guides/webhooks',
  'guides/connect-with-tipme',
  'whats-new',
];

test('the static export has every page and a 404 page', { skip }, () => {
  for (const page of PAGES)
    assert.ok(existsSync(join(out, page, 'index.html')), page || 'home');
  assert.ok(existsSync(join(out, '404.html')));
});

test('every page shows the preview notice', { skip }, () => {
  for (const page of PAGES)
    assert.match(
      visible(html(page)),
      /The TipMe API is not open yet/,
      page || 'home',
    );
});

test(
  'the reference renders GET /v1/me and GET /v1/pages/{handle}',
  { skip },
  () => {
    for (const page of ['reference/get-me', 'reference/get-pages-handle'])
      assert.ok(existsSync(join(out, page, 'index.html')), page);
    const reference = files(join(out, 'reference')).filter((f) =>
      f.endsWith('.html'),
    );
    // The path is drawn one segment per element ("/ v1 / me"), so spaces around slashes go.
    const text = reference
      .map((f) => visible(readFileSync(f, 'utf8')).replace(/\s*\/\s*/g, '/'))
      .join('\n');
    assert.match(text, /\/v1\/me\b/);
    assert.match(text, /\/v1\/pages\/\{handle\}/);
    assert.match(text, /Try it is coming with test mode/);
  },
);

test('search works from a static index', { skip }, () => {
  const index = JSON.parse(readFileSync(join(out, 'api', 'search'), 'utf8'));
  assert.match(JSON.stringify(index), /Quick start/);
});

// What a reader can see: every page's visible text and the search index. Library code and licence
// banners in the scripts are not copy, and words like "striped" would trip the provider pattern.
test(
  'no page or search entry names a provider, carries a badge or claims an approval',
  { skip },
  () => {
    const pages = files(out).filter((f) => f.endsWith('.html'));
    assert.ok(pages.length > 10);
    for (const file of pages)
      assert.deepEqual(
        forbiddenIn(visible(readFileSync(file, 'utf8'))),
        [],
        relative(out, file),
      );
    assert.deepEqual(
      forbiddenIn(readFileSync(join(out, 'api', 'search'), 'utf8')),
      [],
      'api/search',
    );
  },
);

test('no page loads third-party code or fonts', { skip }, () => {
  for (const file of files(out).filter((f) => f.endsWith('.html'))) {
    const markup = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      markup,
      /fonts\.googleapis|fonts\.gstatic/,
      relative(out, file),
    );
    assert.doesNotMatch(
      markup,
      /<script[^>]+src="(https?:)?\/\//,
      relative(out, file),
    );
  }
});
