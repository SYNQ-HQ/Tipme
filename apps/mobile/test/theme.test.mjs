import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const here = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const css = here(
  '../../web/src/components/dashboard-redesign/dashboard-redesign.css',
);
const theme = here('../src/ui/theme.ts');
const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
/** The `--dr-*` values one selector's block sets. */
function block(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} is in the stylesheet`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/--dr-([a-z-]+):\s*(#[0-9a-f]{6,8})/g)].map((m) => [
      camel(m[1]),
      m[2],
    ]),
  );
}
/** The values one look sets in the app's theme. */
function look(name) {
  const start =
    name === 'purple'
      ? theme.indexOf('const purple: Colors = {')
      : theme.indexOf(`  ${name}: {`);
  const body = theme.slice(start, theme.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/(\w+): '(#[0-9a-f]{6,8})'/g)].map((m) => [m[1], m[2]]),
  );
}

for (const [name, selector] of [
  ['purple', '.dr'],
  ['light', ".dr[data-look='light']"],
  ['dark', ".dr[data-look='dark']"],
])
  test(`the ${name} look is the website's, value for value`, () => {
    const web = block(selector);
    assert.ok(Object.keys(web).length >= 5, 'the stylesheet was read');
    assert.deepEqual(look(name), web);
  });
