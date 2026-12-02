// Shared by the careers tests: the careers components are TSX with the `@/` alias, so each is
// transpiled with the project's TypeScript into a cache folder, with its imports pointed at the
// real .ts modules (node loads those as they are) and `next/link` as a plain <a>. Rendered to the
// HTML a visitor's first response holds.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const out = new URL('../node_modules/.cache/careers-test/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('next-link.mjs', out),
  "import { createElement } from 'react';\nexport default function Link({ href, ...rest }) { return createElement('a', { href, ...rest }); }\n",
);

function build(name, from) {
  let js = ts.transpileModule(readFileSync(new URL(from, src), 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  js = js
    .replace(/'@\/lib\/careers\/([a-z-]+)'/g, (_, file) =>
      JSON.stringify(new URL(`lib/careers/${file}.ts`, src).href),
    )
    .replace(/'@\/components\/careers\/([a-z-]+)'/g, "'./$1.mjs'")
    .replaceAll("'next/link'", "'./next-link.mjs'");
  writeFileSync(new URL(name, out), js);
}

build('markdown.mjs', 'components/careers/markdown.tsx');
build('careers-list.mjs', 'components/careers/careers-list.tsx');
build('role-detail.mjs', 'components/careers/role-detail.tsx');

export const { Markdown } = await import(new URL('markdown.mjs', out));
export const { CareersList } = await import(new URL('careers-list.mjs', out));
export const { RoleDetail } = await import(new URL('role-detail.mjs', out));
export const { renderToStaticMarkup } = require('react-dom/server');
export const { createElement } = require('react');
