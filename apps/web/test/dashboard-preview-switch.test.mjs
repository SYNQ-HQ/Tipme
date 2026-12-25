import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// The "Try the new dashboard (preview)" switch (owner, 13 Dec 2026), presentation only: TSX,
// transpiled with the project's TypeScript into a cache folder inside the app (as campaign-top's
// test does), then rendered to HTML.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/dashboard-preview-switch-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
const text = readFileSync(
  new URL(
    '../src/components/dashboard/dashboard-preview-switch.tsx',
    import.meta.url,
  ),
  'utf8',
);
writeFileSync(
  new URL('dashboard-preview-switch.mjs', out),
  ts.transpileModule(text, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
);
const { DashboardPreviewSwitch } = await import(
  new URL('dashboard-preview-switch.mjs', out)
);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const html = (props) =>
  renderToStaticMarkup(
    createElement(DashboardPreviewSwitch, {
      useNew: true,
      choose: async () => true,
      ...props,
    }),
  );

test('a switch, named in plain words, on while they use the new dashboard', () => {
  const page = html({});
  assert.match(page, /role="switch"/);
  assert.match(page, /type="checkbox"/);
  assert.match(page, /checked=""/);
  assert.match(page, /Try the new dashboard \(preview\)/);
  assert.match(page, /go back to today’s dashboard/);
  // The label is tied to the input, so the whole row is the tap target.
  const id = /<input id="([^"]+)"/.exec(page)?.[1];
  assert.ok(id);
  assert.match(page, new RegExp(`<label[^>]*for="${id}"`));
  assert.match(page, /data-testid="dashboard-preview-toggle"/);
});

test('another choice brings its own words (the redesigned dashboard’s trial)', () => {
  const page = html({
    words: { label: 'Use the new dashboard', hint: 'Turn this off.' },
  });
  assert.match(page, /Use the new dashboard<small>Turn this off\.<\/small>/);
  assert.doesNotMatch(page, /preview\)/);
});

test('off while they use today’s', () => {
  assert.doesNotMatch(html({ useNew: false }), /checked=""/);
});

test('the frame’s class is added beside its own', () => {
  assert.match(
    html({ className: 'dps-preview' }),
    /class="dashboard-preview-toggle dps-preview"/,
  );
  assert.match(html({}), /class="dashboard-preview-toggle"/);
});

test('no failure line until a change fails', () => {
  assert.doesNotMatch(html({}), /role="alert"/);
});
