import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createHighlights } from 'fumadocs-core/highlight/highlights';
import { safeHighlighter } from '../lib/highlighter.mjs';

const CODE = 'curl https://open.usetipme.xyz/v1/me';
const text = (node) =>
  node.type === 'text' ? node.value : (node.children ?? []).map(text).join('');
const coloured = (tree) => /--shiki-light/.test(JSON.stringify(tree));

// Each language is WebAssembly. The live docs' security header refused it, and the refusal took the
// whole page down. First in this file: once anything has loaded, the library starts and hides it.
test('where the browser refuses them, the code still shows, without colours', async (t) => {
  t.mock.method(WebAssembly, 'compile', async () => {
    throw new WebAssembly.CompileError('refused by the security header');
  });
  const highlighter = safeHighlighter(createHighlights());
  await highlighter.loadLanguage('bash', 'json');
  const tree = highlighter.codeToHast(`${CODE}\n  -i`, {
    lang: 'bash',
    meta: { title: 'Example' },
  });
  assert.equal(text(tree), `${CODE}\n  -i`);
  assert.ok(!coloured(tree));
  // The shape the page's code blocks are styled by: pre > code > one .line per line.
  const [pre] = tree.children;
  assert.equal(pre.tagName, 'pre');
  assert.equal(pre.properties.title, 'Example');
  const lines = pre.children[0].children.filter((n) => n.type === 'element');
  assert.deepEqual(
    lines.map((line) => [line.properties.class, text(line)]),
    [
      ['line', CODE],
      ['line', '  -i'],
    ],
  );
  const inline = highlighter.codeToHast('a\nb', {
    lang: 'json',
    structure: 'inline',
  });
  assert.deepEqual(
    inline.children.map((n) => n.value ?? n.tagName),
    ['a', 'br', 'b'],
  );
});

// Its own language: the library remembers one that was refused.
test('code is coloured where the browser lets the colours load', async () => {
  const highlighter = safeHighlighter(createHighlights());
  await highlighter.loadLanguage('python');
  const tree = highlighter.codeToHast('print(1)', { lang: 'python' });
  assert.equal(text(tree), 'print(1)');
  assert.ok(coloured(tree));
});

test('the reference uses it', () => {
  assert.match(
    readFileSync(
      new URL('../components/api-page.tsx', import.meta.url),
      'utf8',
    ),
    /highlighter:\s*safeHighlighter\(createHighlights\(\)\)/,
  );
});
