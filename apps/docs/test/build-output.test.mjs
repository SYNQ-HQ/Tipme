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
  'build-with-ai',
  'errors',
  'reference',
  'guides/button-and-widget',
  'guides/tip-links-and-qr',
  'guides/api-keys',
  'guides/test-mode',
  'guides/checkouts',
  'guides/idempotency',
  'guides/webhooks',
  'guides/reading-tips',
  'guides/rate-limits',
  'guides/connect-with-tipme',
  'guides/app-fees',
  'guides/going-live',
  'whats-new',
];

test('the static export has every page and a 404 page', { skip }, () => {
  for (const page of PAGES)
    assert.ok(existsSync(join(out, page, 'index.html')), page || 'home');
  assert.ok(existsSync(join(out, '404.html')));
});

// Open in production (owner, 22 Dec 2026): the preview banner is gone from every page.
test('no page shows the preview notice', { skip }, () => {
  for (const page of PAGES)
    assert.doesNotMatch(
      visible(html(page)),
      /The TipMe API is not open yet|Preview\./,
      page || 'home',
    );
});

// The API's doc_url is https://docs.usetipme.xyz/errors#CODE: the anchor must survive the build.
test(
  'the built errors page has an anchor for each code',
  { skip },
  async () => {
    const { PUBLIC_API_ERROR_CODES } =
      await import('../../../packages/contracts/src/public-api/errors.ts');
    const markup = html('errors');
    for (const code of PUBLIC_API_ERROR_CODES)
      assert.match(markup, new RegExp(`id="${code}"`), code);
  },
);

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
    assert.doesNotMatch(text, /Try it isn’t on these pages yet/);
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

// Public API step 13 (board W2): What's new as built. The words of the two fixed pieces come from
// components/mdx.tsx, never from a note.
test(
  'What’s new shows the board’s not-open line and day headings',
  { skip },
  () => {
    const text = visible(html('whats-new'));
    assert.match(text, /What’s new|What's new/);
    assert.match(
      text,
      /Changes for developers, newest first\. From TipMe’s own changelog\./,
    );
    if (/<NothingYet|Nothing yet\./.test(text)) return;
    assert.match(text, /\d{1,2} [A-Z][a-z]+ 20\d\d/);
  },
);

// A build from the stub feed (WHATS_NEW_FEED_URL pointing at a local server whose notes try to run
// code; out/whats-new-version.txt is then the stub's version) must show every attempt as plain text.
const STUB_VERSION = 'e'.repeat(64);
const stubBuild =
  existsSync(join(out, 'whats-new-version.txt')) &&
  readFileSync(join(out, 'whats-new-version.txt'), 'utf8').trim() ===
    STUB_VERSION;
test(
  'notes that try to run code show as plain text in the built page',
  { skip: skip || (stubBuild ? false : 'not a stub-feed build') },
  () => {
    const markup = html('whats-new');
    const main = markup.slice(
      markup.indexOf('<article'),
      markup.indexOf('</article>'),
    );
    const text = visible(main);
    for (const attempt of [
      '{process.env.HOME}',
      '<script>window.pwned=1</script>',
      '<Callout title="x">callout</Callout>',
      "import x from 'y'",
      '{1+1}',
    ])
      assert.ok(text.includes(attempt), attempt);
    assert.doesNotMatch(main, /<script>window\.pwned/);
    assert.doesNotMatch(main, /<img[^>]+evil/);
    assert.doesNotMatch(main, /href="(javascript:|https:\/\/evil)/);
    // `{id}` stays code, and a link to the docs stays a link.
    assert.match(main, /<code[^>]*>[^<]*\{id\}/);
    assert.match(
      main,
      /href="https:\/\/docs\.usetipme\.xyz\/guides\/webhooks"/,
    );
  },
);

// Every page is also plain Markdown at its own address plus .md, with an index in /llms.txt, for
// people who paste docs into an assistant and for the assistants themselves.
test('every page has a Markdown copy, listed in llms.txt', { skip }, () => {
  const index = readFileSync(join(out, 'llms.txt'), 'utf8');
  const reference = files(join(out, 'reference'))
    .filter((f) => f.endsWith('/index.html'))
    .map((f) => relative(out, dirname(f)));
  assert.ok(reference.length > 5);
  for (const page of new Set([...PAGES, ...reference])) {
    const file = `${page || 'index'}.md`;
    const text = readFileSync(join(out, file), 'utf8');
    assert.match(text, /^# \S/, file);
    assert.ok(
      index.includes(`(https://docs.usetipme.xyz/${file})`),
      `${file} in llms.txt`,
    );
    assert.deepEqual(forbiddenIn(text), [], file);
    // Outside the samples: TypeScript has its own use for the word.
    assert.doesNotMatch(
      text.replace(/^```[\s\S]*?^```/gm, ''),
      /undefined|\[object Object\]/,
      file,
    );
    // The page itself says where its Markdown is.
    assert.match(
      html(page),
      new RegExp(
        `<link[^>]*text/markdown[^>]*/${file.replaceAll('.', '\\.')}"`,
      ),
      page,
    );
  }
  assert.ok(existsSync(join(out, 'llms-full.txt')));
  assert.ok(!existsSync(join(out, 'md')), 'the build folder is moved away');
});

test(
  'the Markdown copies carry the samples and the reference',
  { skip },
  () => {
    const checkouts = readFileSync(join(out, 'guides/checkouts.md'), 'utf8');
    for (const tab of ['curl', 'TypeScript', 'Rust', 'PHP'])
      assert.ok(checkouts.includes(`tab="${tab}"`), tab);
    const create = readFileSync(
      join(out, 'reference/post-checkouts.md'),
      'utf8',
    );
    assert.match(create, /`POST https:\/\/open\.usetipme\.xyz\/v1\/checkouts`/);
    assert.match(create, /"supporter_name"/);
    assert.match(create, /201/);
    const tips = readFileSync(join(out, 'reference/get-tips.md'), 'utf8');
    assert.match(tips, /- `cursor` \(query/);
  },
);

test(
  'the API description is there for tools, with the public host',
  { skip },
  () => {
    const doc = JSON.parse(readFileSync(join(out, 'openapi.json'), 'utf8'));
    assert.match(doc.openapi, /^3\.1\./);
    assert.deepEqual(doc.servers, [{ url: 'https://open.usetipme.xyz' }]);
    assert.ok(doc.paths['/v1/checkouts'].post);
    assert.deepEqual(
      Object.keys(doc.paths).filter((path) => !path.startsWith('/v1/')),
      [],
    );
    assert.deepEqual(forbiddenIn(JSON.stringify(doc)), []);
  },
);

test('the skill file is served where the page says it is', { skip }, () => {
  const file = readFileSync(join(out, 'skills/tipme/SKILL.md'), 'utf8');
  assert.match(file, /^---\nname: tipme\n/);
  assert.ok(
    readFileSync(join(out, 'build-with-ai.md'), 'utf8').includes(
      'https://docs.usetipme.xyz/skills/tipme/SKILL.md',
    ),
  );
});
