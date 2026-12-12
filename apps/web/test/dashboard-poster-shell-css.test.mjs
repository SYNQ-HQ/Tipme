import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The poster dashboard's frame (plan 2026-12-12-dashboard-home-fidelity, Task 1). The dashboard
// layout links this sheet on every dashboard page, so every rule sits under .dps (the frame's
// <main>), apart from the guarded document rules that hide the site header and footer and paint
// the page purple while a shown poster frame is on it. With the switch off nothing here applies.

const css = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster-shell.css',
    import.meta.url,
  ),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block in the sheet: { head, body, parents }, body without nested blocks. */
function blocks(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push({
        head: text
          .slice(start, i)
          .trim()
          .replace(/\s+/g, ' ')
          .replace(/\( /g, '(')
          .replace(/ \)/g, ')'),
        bodyStart: i + 1,
      });
      start = i + 1;
    } else if (text[i] === '}') {
      const open = stack.pop();
      let body = '';
      let depth = 0;
      for (const ch of text.slice(open.bodyStart, i)) {
        if (ch === '{') depth += 1;
        if (depth === 0) body += ch;
        if (ch === '}') depth -= 1;
      }
      found.push({
        head: open.head,
        body: body.replace(/\s+/g, ' ').trim(),
        parents: stack.map((s) => s.head),
      });
      start = i + 1;
    }
  }
  return found;
}

const all = blocks(css);
const declarations = (body) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':');
      return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
    });

/** Splits a selector list on its top-level commas (not those inside :not(…) or :is(…)). */
function selectors(head) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < head.length; i += 1) {
    if (head[i] === '(') depth += 1;
    if (head[i] === ')') depth -= 1;
    if (head[i] === ',' && depth === 0) {
      out.push(head.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(head.slice(from).trim());
  return out;
}

/** The declarations of every top-level rule whose selector list names `selector`. */
const rule = (selector) =>
  new Map(
    all
      .filter(
        ({ head, parents }) =>
          parents.length === 0 && selectors(head).includes(selector),
      )
      .flatMap(({ body }) => declarations(body)),
  );

const GUARDS = [
  "[style*='display: none']",
  "[style*='display:none']",
  "[style*='display: none'] *",
  "[style*='display:none'] *",
];

test('every rule is scoped to .dps', () => {
  assert.ok(all.length > 10, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of selectors(head))
      assert.match(
        selector,
        /^(\.dps(?![\w-])|html:has\(\.dps(?![\w-]))/,
        `"${selector}" is not under .dps`,
      );
  }
});

test('the site header and footer hide only while a shown .dps is on the page', () => {
  const hide = all.filter(
    ({ head }) =>
      head.includes('html:has(.dps') &&
      head.includes('.site-header') &&
      head.includes('.site-footer'),
  );
  assert.equal(hide.length, 1, 'one rule hides the header and footer');
  assert.equal(
    new Map(declarations(hide[0].body)).get('display'),
    'none',
    'it hides them',
  );
  const marker = hide[0].head.replace(/\s+/g, ' ');
  for (const guard of GUARDS)
    assert.ok(marker.includes(guard), `the marker lacks the ${guard} guard`);
  // Every document rule carries the same guard (test/shown-page.test.mjs checks the form too).
  for (const { head } of all.filter(({ head }) => head.includes('html:has(')))
    for (const guard of GUARDS)
      assert.ok(head.includes(guard), `${head} lacks the ${guard} guard`);
});

test('tabs and icon buttons are at least 44px', () => {
  assert.equal(rule('.dps .dps-tabs a').get('min-height'), '44px');
  const icon = rule('.dps .dps-icon');
  assert.equal(icon.get('width'), '44px');
  assert.equal(icon.get('height'), '44px');
});

// Owner override, 12 Dec 2026: "The reference and the dashboard skill wins." Type sizes are the
// reference's own, never raised (crisp-text.test.mjs exempts the poster sheets by name).
test('type sizes are the reference’s', () => {
  assert.equal(rule('.dps .dps-logo').get('font-size'), '28px');
  assert.equal(rule('.dps .dps-logo').get('font-weight'), '800');
  assert.equal(rule('.dps .dps-tabs a').get('font-size'), '14px');
  assert.equal(rule('.dps .dps-tabs a').get('font-weight'), '700');
});
