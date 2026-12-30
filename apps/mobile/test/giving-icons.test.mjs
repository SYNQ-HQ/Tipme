import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
/** Each purpose's lines, whichever way the file writes them. */
function drawn(text, name) {
  const from = text.indexOf(name);
  const body = text.slice(from, text.indexOf('\n};', from));
  return Object.fromEntries(
    [...body.matchAll(/^ {2}(\w+):([\s\S]*?)(?=^ {2}\w+:|$(?![\s\S]))/gm)].map(
      ([, icon, lines]) => [
        icon,
        [...lines.matchAll(/['"](M[^'"]+)['"]/g)].map((m) => m[1]).join(''),
      ],
    ),
  );
}

test('what people give to is drawn as the website draws it', () => {
  const web = drawn(
    read('../../web/src/components/giving/category-grid.tsx'),
    'ICON_PATHS',
  );
  const app = drawn(read('../src/giving/category-icon.tsx'), 'CATEGORY_PATHS');
  assert.ok(Object.keys(web).length > 5, 'the website’s pictures were read');
  assert.ok(Object.values(web).every(Boolean), 'each has its lines');
  assert.deepEqual(app, web);
});
