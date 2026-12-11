import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// TipMe Giving: the summary before paying shows the amount and the total, which is the amount. The
// giver never pays a fee (the organisation pays it, P2-5), so there is no fee line, waived or not.
// The summary is TSX, which node cannot load: compile just this file, pointing its one local import at
// the TypeScript source (node strips its types), and render it on the server.
const compile = (file) =>
  ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
// Inside apps/web, so react and @tipme/ui resolve from its node_modules.
const outDir = fileURLToPath(
  new URL('../node_modules/.cache/tipme-test/', import.meta.url),
);
mkdirSync(outDir, { recursive: true });
const flow = new URL('../src/lib/giving/give-flow.ts', import.meta.url);
const compiled = `${outDir}give-summary.mjs`;
writeFileSync(
  compiled,
  compile(
    new URL('../src/components/giving/give-summary.tsx', import.meta.url),
  ).replace("'@/lib/giving/give-flow'", `'${flow.href}'`),
);
const { GiveSummary } = await import(pathToFileURL(compiled).href);

const page = {
  organisation: {
    slug: 'grace-assembly',
    name: 'Grace Assembly',
    logoPath: null,
    coverPath: null,
    verified: true,
    takingGifts: true,
    look: { style: 'classic', accent: null },
  },
  branch: null,
  branches: null,
  category: null,
  categories: [{ slug: 'offering', name: 'Offering', icon: 'gift' }],
  askName: false,
  asksPurpose: false,
  quickPicksMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
  maxMinor: null,
  canonicalPath: '/give/grace-assembly',
};
const draft = {
  branchSlug: null,
  categorySlug: 'offering',
  amountMinor: 500_000n,
  name: '',
  email: '',
  shareContact: false,
  note: '',
  purposeNote: '',
  source: 'link',
};
const render = () =>
  renderToStaticMarkup(
    createElement(GiveSummary, {
      page,
      draft,
      giveEnabled: true,
      onGive: async () => true,
    }),
  );
const terms = (html) =>
  [...html.matchAll(/<dt>([^<]*)<\/dt>/g)].map((m) => m[1]);

test('the giver pays the amount: amount and total, no fee line', () => {
  const html = render();
  assert.deepEqual(terms(html), ['Amount', 'Total']);
  assert.doesNotMatch(html, /Fee/);
  assert.match(html, /Give ₦5,000/);
  // Never the payment partner's name, never a word implying approval.
  assert.doesNotMatch(html, /bachs|licen|regulat|approv|insur|protect/i);
});
