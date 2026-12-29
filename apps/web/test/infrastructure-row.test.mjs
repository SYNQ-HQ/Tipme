import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// The header's "Infrastructure" row: a link to the developer guides while the developer API is open,
// words with "Coming soon" while it isn't, and words alone while that is being read. Transpiled into a
// cache folder inside the app, as business-who-text.test.mjs does.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const out = new URL(
  '../node_modules/.cache/infrastructure-row-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });

const FILES = {
  'components/who-words.tsx': 'who-words.mjs',
  'components/menu-icon.tsx': 'menu-icon.mjs',
  'components/infrastructure-row.tsx': 'infrastructure-row.mjs',
  'lib/docs-url.ts': 'docs-url.mjs',
  'lib/who-choices.ts': 'who-choices.mjs',
};
for (const [from, to] of Object.entries(FILES)) {
  let js = ts.transpileModule(readFileSync(new URL(from, src), 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  for (const name of Object.values(FILES)) {
    const bare = name.replace('.mjs', '');
    js = js.replace(
      new RegExp(`(['"])(?:\\.|@/lib)/${bare}\\1`, 'g'),
      `'./${name}'`,
    );
  }
  writeFileSync(new URL(to, out), js);
}

const { createElement } = require('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { InfrastructureRow } = await import(
  new URL('infrastructure-row.mjs', out).href
);
const html = (props) =>
  renderToStaticMarkup(createElement(InfrastructureRow, props));

test('open: a link to the developer guides, with no pill', () => {
  const row = html({ open: true });
  assert.match(row, /^<a [^>]*href="https:\/\/docs\.usetipme\.xyz"/);
  assert.match(row, /Consume the Tipme APIs\./);
  assert.doesNotMatch(row, /Coming soon/);
});

test('not open: words with "Coming soon", and nothing to press', () => {
  const row = html({ open: false });
  assert.doesNotMatch(row, /<a /);
  assert.match(row, /<span class="who__soon">Coming soon<\/span>/);
});

test('not known yet: the words alone, so nothing flashes and goes', () => {
  const row = html({});
  assert.doesNotMatch(row, /<a |Coming soon/);
  assert.match(row, /Consume the Tipme APIs\./);
});
