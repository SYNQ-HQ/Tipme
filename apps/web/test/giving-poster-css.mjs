import { readFileSync, readdirSync } from 'node:fs';

// The poster Giving's stylesheets (the Giving board, 15 Dec 2026), one per screen in
// components/dashboard-poster/giving/, shared by dashboard-poster-giving-css.test.mjs (the rules
// for every file) and the screens' own dashboard-poster-giving-css-<screen>.test.mjs files.

export const DIR = new URL(
  '../src/components/dashboard-poster/giving/',
  import.meta.url,
);

/** Every Giving poster sheet's file name, alphabetical. */
export const sheets = () =>
  readdirSync(DIR)
    .filter((name) => name.endsWith('.css'))
    .sort();

/** A sheet's text without its comments. */
export const read = (name) =>
  readFileSync(new URL(name, DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block in a sheet: { head, body, parents }, body without nested blocks. */
export function blocks(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push({
        head: text.slice(start, i).trim().replace(/\s+/g, ' '),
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

/** A sheet's style rules: no at-rule heads, nothing inside @keyframes. */
export const rules = (name) =>
  blocks(read(name)).filter(
    (b) =>
      !b.head.startsWith('@') &&
      !b.parents.some((p) => p.startsWith('@keyframes')),
  );

/** In one sheet, the body of the rule whose selector list holds `selector` exactly. */
export const bodyIn = (name) => (selector) =>
  rules(name)
    .filter((b) => b.head.split(',').some((s) => s.trim() === selector))
    .map((b) => b.body)
    .join(' ');

/** Every control `selector` names in sheet `name` has a min-height of at least 44px. */
export function assertTall(assert, name, selectors) {
  const bodyOf = bodyIn(name);
  for (const selector of selectors) {
    const px = /min-height:\s*(\d+)px/.exec(bodyOf(selector))?.[1];
    assert.ok(px && Number(px) >= 44, `${name}: ${selector} min-height ${px}`);
  }
}
