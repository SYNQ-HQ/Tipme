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
const { orderBusinessSections } =
  await import('../src/app/dashboard/business/section-order.ts');
const REGISTRY = [
  'details',
  'locations',
  'managers',
  'people',
  'on-today',
  'this-week',
  'notes',
  'codes',
  'shares',
  'money',
].map((id) => (id === 'money' ? { id, needs: 'owner' } : { id }));

const business = (over = {}) => ({
  name: 'Kemi’s Kitchen',
  appliedAt: '2026-12-01T10:00:00.000Z',
  contact: { name: 'Kemi Ade' },
  locations: [{ name: 'Lekki', closed: false }],
  ...over,
});
const html = (b, sharesOn = true) =>
  renderToStaticMarkup(
    createElement(WaitingSteps, {
      business: b,
      email: 'k@example.com',
      sharesOn,
    }),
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

test('with shares off there is no bank step and the original "While you wait" line', () => {
  const markup = html(business(), false);
  assert.doesNotMatch(markup, /bank account/);
  assert.match(
    text(markup),
    /You can add your logo and invite staff now\. Nothing goes live until you’re verified\./,
  );
  assert.match(markup, /Your codes go live/);
  assert.match(markup, /Invite your staff/);
});

test('section order: Money second with shares on, last as on dev with shares off', () => {
  const ids = (sharesOn, owner = true) =>
    orderBusinessSections(REGISTRY, sharesOn)
      .filter((s) => s.needs !== 'owner' || owner)
      .map((s) => s.id);
  assert.deepEqual(ids(true), [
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
  assert.deepEqual(ids(false), [
    'details',
    'locations',
    'managers',
    'people',
    'on-today',
    'this-week',
    'notes',
    'codes',
    'shares',
    'money',
  ]);
  assert.ok(!ids(true, false).includes('money'));
});

test('the registry keeps Money last and owner-only; both business views order by sharesOn', () => {
  const source = readFileSync(
    new URL('../src/app/dashboard/business/sections.ts', import.meta.url),
    'utf8',
  );
  const ids = [...source.matchAll(/\bid: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.equal(ids.at(-1), 'money');
  assert.match(source, /id: 'money'[^}]*needs: 'owner'/);
  for (const file of [
    '../src/app/dashboard/business/business-view.tsx',
    '../src/components/dashboard-poster/business/poster-business.tsx',
  ]) {
    const view = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(view, /orderBusinessSections\(BUSINESS_SECTIONS, sharesOn\)/);
    assert.match(view, /<WaitingSteps[^>]*sharesOn=\{sharesOn\}/s);
  }
});

test('both sign-up views render the closed-business note from the hook', () => {
  for (const file of ['sign-up-flow.tsx', 'poster-sign-up-flow.tsx']) {
    const view = readFileSync(
      new URL(`../src/app/sign-up/${file}`, import.meta.url),
      'utf8',
    );
    assert.match(view, /businessClosed/);
    assert.match(view, /Business accounts aren’t open yet\./);
    assert.match(view, /You can make a personal page now\./);
  }
  const hook = readFileSync(
    new URL('../src/app/sign-up/use-sign-up-flow.ts', import.meta.url),
    'utf8',
  );
  assert.match(hook, /setBusinessClosed\(businessAskedWhileClosed\(/);
});
