import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseMarkdown,
  plainText,
  safeHref,
} from '../src/lib/careers/markdown.ts';
import {
  Markdown,
  createElement,
  renderToStaticMarkup,
} from './careers-render.mjs';

// The careers pages' own small Markdown (ruling CM-1: no new dependency). Only the listed formats
// become HTML; everything else is shown as the plain text it is, escaped by React.
const html = (source) =>
  renderToStaticMarkup(
    createElement(Markdown, { blocks: parseMarkdown(source) }),
  );

test('paragraphs, split by a blank line; a single line break is a space', () => {
  assert.equal(html('One\ntwo.\n\nThree.'), '<p>One two.</p><p>Three.</p>');
});

test('a line ending in two spaces or a backslash is a hard line break', () => {
  assert.equal(html('One  \ntwo\\\nthree'), '<p>One<br/>two<br/>three</p>');
});

test('bold and italic, and bold inside italic', () => {
  assert.equal(
    html('A **bold** and *italic* and *one **two***.'),
    '<p>A <strong>bold</strong> and <em>italic</em> and <em>one <strong>two</strong></em>.</p>',
  );
});

test('a star with spaces round it is just a star', () => {
  assert.equal(html('5 * 3 * 2 and **open'), '<p>5 * 3 * 2 and **open</p>');
});

test('## and ### are headings; # and #### stay text', () => {
  assert.equal(
    html('## Two\n\n### Three\n\n# One\n\n#### Four'),
    '<h2>Two</h2><h3>Three</h3><p># One</p><p>#### Four</p>',
  );
});

test('bullets with - or *, and bold inside an item', () => {
  assert.equal(
    html('- **Find and win.** Identify\n* Second'),
    '<ul><li><strong>Find and win.</strong> Identify</li><li>Second</li></ul>',
  );
});

test('a numbered list, and a wrapped item line joins its item', () => {
  assert.equal(
    html('1. First\n   more\n2. Second'),
    '<ol><li>First more</li><li>Second</li></ol>',
  );
});

test('a bullet list then a numbered list are two lists', () => {
  assert.equal(html('- a\n1. b'), '<ul><li>a</li></ul><ol><li>b</li></ol>');
});

test('links: https, mailto and site paths only', () => {
  assert.equal(
    html(
      '[Site](https://www.usetipme.xyz/x) [Mail](mailto:hr@usetipme.xyz) [Home](/)',
    ),
    '<p><a href="https://www.usetipme.xyz/x">Site</a> <a href="mailto:hr@usetipme.xyz">Mail</a> <a href="/">Home</a></p>',
  );
});

test('javascript:, data:, http:, // and relative links are only their words', () => {
  for (const url of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://example.com',
    '//evil.example',
    '/\\evil.example',
    'page.html',
  ]) {
    const out = html(`[click](${url})`);
    assert.doesNotMatch(out, /<a|href/, url);
    assert.match(out, /click/, url);
  }
  assert.equal(safeHref('javascript:alert(1)'), undefined);
  assert.equal(safeHref('/careers'), '/careers');
});

test('<script> and raw HTML are shown as text, never as HTML', () => {
  const out = html('<script>alert(1)</script>\n\n<b onclick="x">hi</b>');
  assert.doesNotMatch(out, /<script|<b /);
  assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(out, /&lt;b onclick=&quot;x&quot;&gt;hi&lt;\/b&gt;/);
});

test('images, code, quotes and rules are plain text', () => {
  assert.equal(
    html('![logo](https://x.test/a.png)'),
    '<p>![logo](https://x.test/a.png)</p>',
  );
  assert.equal(html('`code`'), '<p>`code`</p>');
  assert.equal(html('> quote'), '<p>&gt; quote</p>');
  assert.equal(html('```\nx\n```'), '<p>``` x ```</p>');
});

test('a pipe table with a header row; the first cell of a row heads it', () => {
  assert.equal(
    html(
      '| When | What we expect |\n| --- | --- |\n| First 7 days | Learn **it** |\n| By day 15 | Run |',
    ),
    '<table class="role-table"><thead><tr><th scope="col">When</th><th scope="col">What we expect</th></tr></thead>' +
      '<tbody><tr><th scope="row">First 7 days</th><td>Learn <strong>it</strong></td></tr>' +
      '<tr><th scope="row">By day 15</th><td>Run</td></tr></tbody></table>',
  );
});

test('pipes with no divider row are a paragraph', () => {
  assert.equal(html('| a | b |'), '<p>| a | b |</p>');
});

test('a backslash keeps a star as a star', () => {
  assert.equal(html('\\*not italic\\*'), '<p>*not italic*</p>');
});

test('plain text drops the formatting', () => {
  assert.equal(
    plainText(
      parseMarkdown(
        '## Do\n\n- **Find.** Win [here](/)\n\n| A | B |\n|---|---|\n| 1 | 2 |',
      ),
    ),
    'Do\n\nFind. Win here\n\nA: B\n1: 2',
  );
});

test('each block knows the line it starts on', () => {
  const blocks = parseMarkdown('Intro\n\n## Head\n\n- a\n- b', 10);
  assert.deepEqual(
    blocks.map((b) => [b.type, b.line]),
    [
      ['paragraph', 10],
      ['heading', 12],
      ['list', 14],
    ],
  );
});

// Review M-1: the heading pattern backtracked over long runs of spaces (about n³: 2,000 spaces
// took 4 s). Every line is now read in one pass. The old pattern would take hours on 50,000
// spaces, so a 1 s budget still catches it while leaving room for a busy machine (100 ms failed
// pre-push at 150–205 ms when several builds ran at once).
test('lines with 50,000 spaces are read in under 1 s', async () => {
  const { parseRoleFile } = await import('../src/lib/careers/role-file.ts');
  const spaces = ' '.repeat(50_000);
  for (const line of [
    `## a${spaces}b`,
    `## a${spaces}#`,
    `### ${spaces}`,
    `a${spaces}b`,
    `- a${spaces}b`,
    `| a${spaces}b | c |`,
  ]) {
    const source = `${line}\nnext line\n\n${line}`;
    let start = performance.now();
    parseMarkdown(source);
    assert.ok(performance.now() - start < 1000, `parse: ${line.slice(0, 6)}…`);
    start = performance.now();
    parseRoleFile(
      'tester.md',
      `---\ntitle: T\n---\n\nIntro.\n\n## How to apply\n\n${source}\n\nEnd.\n`,
    );
    assert.ok(performance.now() - start < 1000, `check: ${line.slice(0, 6)}…`);
  }
});

test('a closing run of # is dropped from a heading', () => {
  assert.equal(html('## Offer ##'), '<h2>Offer</h2>');
  assert.equal(html('## C#'), '<h2>C#</h2>');
});
