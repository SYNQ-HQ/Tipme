import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Audit #14: "What happens next" names the bank account, and Money sits right after Details.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/business-flow-clarity-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
const js = ts.transpileModule(
  readFileSync(
    new URL('../src/components/business/waiting-steps.tsx', import.meta.url),
    'utf8',
  ),
  {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
writeFileSync(new URL('waiting-steps.mjs', out), js);
const { createElement } = require('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { WaitingSteps } = await import(new URL('waiting-steps.mjs', out).href);

const business = (over = {}) => ({
  name: 'Kemi’s Kitchen',
  appliedAt: '2026-12-01T10:00:00.000Z',
  contact: { name: 'Kemi Ade' },
  locations: [{ name: 'Lekki', closed: false }],
  ...over,
});
const html = (b) =>
  renderToStaticMarkup(
    createElement(WaitingSteps, { business: b, email: 'k@example.com' }),
  );
const text = (markup) =>
  markup
    .replace(/<[^>]+>/g, '|')
    .replace(/\|+/g, '|')
    .replaceAll('&#x27;', '’');

test('the bank step sits between "Your codes go live" and "Invite your staff"', () => {
  const markup = html(business());
  const codes = markup.indexOf('Your codes go live');
  const bank = markup.indexOf('Add your bank account');
  const staff = markup.indexOf('Invite your staff');
  assert.ok(codes > -1 && codes < bank && bank < staff);
  assert.match(markup, /So tips for Kemi’s Kitchen can be paid to you\./);
});

test('with no business name the bank step says "your tips"', () => {
  const markup = html(business({ name: '' }));
  assert.match(markup, /So your tips can be paid to you\./);
});

test('while you wait: logo, staff and bank account', () => {
  assert.match(
    text(html(business())),
    /You can add your logo, invite staff and set up your bank account now\. Nothing goes live until you’re verified\./,
  );
});

test('Money follows Details in the registry, still for owners only', () => {
  const source = readFileSync(
    new URL('../src/app/dashboard/business/sections.ts', import.meta.url),
    'utf8',
  );
  const ids = [...source.matchAll(/\bid: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    'details',
    'money',
    'locations',
    'managers',
    'people',
    'on-today',
    'this-week',
    'notes',
    'codes',
    'shares',
  ]);
  assert.match(source, /id: 'money'[^}]*needs: 'owner'/);
});
