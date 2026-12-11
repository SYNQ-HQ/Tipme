// Shared by the landing render tests: the landing components are TSX with the `@/` alias, so each
// is transpiled with the project's TypeScript into a per-process cache folder (see
// careers-render.mjs for why per-process), with its imports pointed at the real .ts modules and
// `next/link` as a plain <a>. Rendered to the HTML a visitor's first response holds.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = new URL('../src/', import.meta.url);
const cache = new URL('../node_modules/.cache/', import.meta.url);
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(fileURLToPath(new URL('landing-test-', cache)));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const out = pathToFileURL(`${dir}/`);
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
    .replace(/'@\/lib\/landing\/([a-z-]+)'/g, (_, file) =>
      JSON.stringify(new URL(`lib/landing/${file}.ts`, src).href),
    )
    .replace(/'@\/components\/landing\/([a-z-]+)'/g, "'./$1.mjs'")
    .replaceAll("'next/link'", "'./next-link.mjs'");
  writeFileSync(new URL(name, out), js);
}

for (const f of ['sticker', 'pill', 'styled-qr', 'handle-text'])
  build(`${f}.mjs`, `components/landing/${f}.tsx`);

export const { Sticker } = await import(new URL('sticker.mjs', out));
export const { Pill } = await import(new URL('pill.mjs', out));
export const { StyledQr } = await import(new URL('styled-qr.mjs', out));
export const { HandleText } = await import(new URL('handle-text.mjs', out));
export const { renderToStaticMarkup } = require('react-dom/server');
export const { createElement } = require('react');
