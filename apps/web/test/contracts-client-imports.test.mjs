import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as barrel from '@tipme/contracts';
import * as copy from '@tipme/contracts/copy';
import * as tc from '@tipme/contracts/template-copy';
import * as tp from '@tipme/contracts/tip-pill';

// The public tip page must not ship the contracts barrel (its zod schemas): a value import of it
// from the tip form added ~130 kB to every public page (PR #316, studio first-load weight check).
// Words a client needs come from the dependency-free `@tipme/contracts/copy`; types are free.
const webRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** The value names a file imports from the barrel itself (not a subpath); type-only imports skip. */
function barrelValues(source) {
  const names = [];
  const statement =
    /import\s+(type\s+)?\{([^}]*)\}\s*from\s*'@tipme\/contracts'/g;
  for (const [, typeOnly, list] of source.matchAll(statement)) {
    if (typeOnly) continue;
    for (const part of list.split(',').map((p) => p.trim()))
      if (part && !part.startsWith('type ')) names.push(part);
  }
  if (/import\s+\*\s+as\s+\w+\s+from\s*'@tipme\/contracts'/.test(source))
    names.push('*');
  return names;
}

/** Every client component the public tip page renders from the tip form down. */
const PUBLIC_TIP_FORM = [
  'src/components/appreciation-form.tsx',
  'src/components/use-appreciation-form.ts',
  'src/components/pub/tip-form.tsx',
  // The skins' Tip words, with a template's wording passed in by the server (ruling P-18, T4-c).
  'src/components/tip-skin-label.ts',
];

test('the public tip form imports no values from the contracts barrel', () => {
  for (const file of PUBLIC_TIP_FORM) {
    const source = readFileSync(join(webRoot, file), 'utf8');
    assert.deepEqual(barrelValues(source), [], file);
  }
});

/** The contracts subpaths a file imports values from (type-only imports skip). */
function subpathValues(source) {
  const found = [];
  const statement =
    /import\s+(type\s+)?\{([^}]*)\}\s*from\s*'@tipme\/contracts\/([\w-]+)'/g;
  for (const [, typeOnly, list, subpath] of source.matchAll(statement)) {
    if (typeOnly) continue;
    if (list.split(',').some((p) => p.trim() && !p.trim().startsWith('type ')))
      found.push(subpath);
  }
  if (
    /import\s+\*\s+as\s+\w+\s+from\s*'@tipme\/contracts\/[\w-]+'/.test(source)
  )
    found.push('*');
  return found;
}

// Spec §13, "no new public-page client script" (ruling T4-c): the server resolves a template's
// Tip wording, so the form ships the pill arithmetic and never the template word table.
// Public API step 7: also /tip-link (dependency-free), the ?amount= and ?src= rules of a tip link.
test('the public tip form imports values only from @tipme/contracts/copy, /tip-pill and /tip-link', () => {
  for (const file of PUBLIC_TIP_FORM) {
    const source = readFileSync(join(webRoot, file), 'utf8');
    for (const subpath of subpathValues(source))
      assert.ok(
        ['copy', 'tip-pill', 'tip-link'].includes(subpath),
        `${file}: ${subpath}`,
      );
  }
  assert.deepEqual(
    subpathValues(
      "import type { A } from '@tipme/contracts/template-copy';\nimport { pillFits, type B } from '@tipme/contracts/tip-pill';\nimport { TEMPLATE_COPY } from '@tipme/contracts/template-copy';",
    ),
    ['tip-pill', 'template-copy'],
  );
});

test('the You collect copy constants are imported from @tipme/contracts/copy everywhere in the web app', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) {
        const values = barrelValues(readFileSync(path, 'utf8'));
        if (
          values.some((v) =>
            [
              'COLLECT_COPY',
              'COLLECT_HELD_WORDS',
              'COLLECT_HELD_NOTE',
            ].includes(v),
          )
        )
          offenders.push(relative(webRoot, path));
      }
    }
  };
  walk(join(webRoot, 'src'));
  assert.deepEqual(offenders, []);
});

test('@tipme/contracts/copy imports only the slices’ own copy files, which import nothing, and the barrel re-exports the same words', () => {
  const dist = join(repoRoot, 'packages/contracts/dist');
  const built = readFileSync(join(dist, 'copy.js'), 'utf8');
  // Giving phase 2: each slice keeps its words in its own giving-<slice>-copy.js. These are the only
  // module specifiers copy.js may name; anything else (zod, the barrel) fails here.
  const SLICE_FILE = /^\.\/giving-[a-z]+-copy\.js$/;
  const specifiers = [
    ...built.matchAll(
      /^\s*(?:import|export)\s[^\n]*?\sfrom\s+['"]([^'"\n]+)['"]/gm,
    ),
  ].map(([, specifier]) => specifier);
  for (const specifier of specifiers)
    assert.match(specifier, SLICE_FILE, `copy.js imports ${specifier}`);
  assert.equal(
    (built.match(/^\s*(import|export\s.*\sfrom)\s/gm) ?? []).length,
    specifiers.length,
    'every import/export-from line in copy.js was read',
  );
  // And those slice files themselves import nothing at run time (type-only imports are erased).
  for (const name of readdirSync(dist)) {
    if (!/^giving-[a-z]+-copy\.js$/.test(name)) continue;
    assert.doesNotMatch(
      readFileSync(join(dist, name), 'utf8'),
      /^\s*(import|export\s.*\sfrom)\s/m,
      name,
    );
  }
  assert.equal(barrel.COLLECT_COPY, copy.COLLECT_COPY);
  assert.equal(barrel.COLLECT_HELD_WORDS, copy.COLLECT_HELD_WORDS);
  assert.equal(barrel.COLLECT_HELD_NOTE, copy.COLLECT_HELD_NOTE);
  assert.equal(
    copy.COLLECT_HELD_NOTE.refundHeld('₦3,000'),
    '₦3,000 is on hold while a refund is settled.',
  );
});

test('@tipme/contracts/template-copy imports nothing, and the barrel re-exports the same words', () => {
  const built = readFileSync(
    join(repoRoot, 'packages/contracts/dist/template-copy.js'),
    'utf8',
  );
  assert.doesNotMatch(built, /^\s*(import|export\s.*\sfrom)\s/m);
  assert.equal(barrel.TEMPLATE_COPY, tc.TEMPLATE_COPY);
  assert.equal(barrel.TIP_LABEL_WIDTH, tc.TIP_LABEL_WIDTH);
});

test('@tipme/contracts/tip-pill imports nothing and holds no words, and the barrel re-exports it', () => {
  const built = readFileSync(
    join(repoRoot, 'packages/contracts/dist/tip-pill.js'),
    'utf8',
  );
  assert.doesNotMatch(built, /^\s*(import|export\s.*\sfrom)\s/m);
  // No template word reaches the public page through it.
  for (const { line } of Object.values(tc.TEMPLATE_COPY.tip))
    assert.ok(!built.includes(line), line);
  assert.equal(barrel.pillFits, tp.pillFits);
  assert.equal(barrel.PILL_TEXT_MAX, tp.PILL_TEXT_MAX);
});

test('the guard sees value imports and lets type-only ones through', () => {
  assert.deepEqual(
    barrelValues(
      "import type { A } from '@tipme/contracts';\nimport { type B, c } from '@tipme/contracts';\nimport { D } from '@tipme/contracts/copy';",
    ),
    ['c'],
  );
});
