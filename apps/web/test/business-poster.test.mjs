import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { managerNoteWording } from '../src/lib/business/manager-note.ts';

// The poster business pages (the public pages board, B1–B3, approved 16 Dec 2026): the managers'
// note wording both notes share, and the fences around the poster's own sheet.

const src = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const css = src('components/business/poster/business-poster.css').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/** Every rule's selector list, with the at-rules around it. */
function rules(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      const head = text.slice(start, i).trim().replace(/\s+/g, ' ');
      stack.push(head);
      start = i + 1;
    } else if (text[i] === '}') {
      const head = stack.pop();
      if (head && !head.startsWith('@'))
        found.push({ head, parents: [...stack] });
      start = i + 1;
    }
  }
  return found;
}

test('the managers’ note says what visitors see, never why to a visitor (both notes share it)', () => {
  const at = { name: 'Example Café', status: 'verified' };
  assert.equal(
    managerNoteWording(at, 'places'),
    'This is what customers see at your address. Only managers of Example Café see this note.',
  );
  assert.equal(
    managerNoteWording({ ...at, status: 'pending' }, 'unavailable'),
    'Customers see the screen below until TipMe verifies Example Café. Only managers see this note.',
  );
  assert.equal(
    managerNoteWording({ ...at, status: 'suspended' }, 'unavailable'),
    'Customers see the screen below while TipMe has paused Example Café. Your dashboard says why.',
  );
  assert.equal(
    managerNoteWording(at, 'unavailable'),
    'Customers see the screen below while none of Example Café’s places is open. Only managers see this note.',
  );
});

test('every rule of the poster sheet is scoped to the poster, so no other page changes', () => {
  for (const { head, parents } of rules(css)) {
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(/,(?![^(]*\))/)) {
      const s = selector.trim();
      assert.ok(
        /^(\.bzp|main\.bzp|body:has\(\s*main\.bzp|html:has\(\s*main\.bzp)/.test(
          s,
        ),
        `${s} is not under the poster`,
      );
    }
  }
});

test('ink is the same in light and dark: no colour-scheme rule, and nothing under 13px', () => {
  assert.doesNotMatch(css, /prefers-color-scheme/);
  for (const [, px] of css.matchAll(/font-size:\s*([\d.]+)px/g))
    assert.ok(Number(px) >= 13, `${px}px is under the 13px floor`);
});

test('reduced motion stops the only animation (the loading dots)', () => {
  const animated = [...css.matchAll(/animation:\s*([^;]+);/g)].map((m) =>
    m[1].trim(),
  );
  assert.deepEqual(animated, ['bzp-dot 1s ease-in-out infinite', 'none']);
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)\s*{\s*\.bzp \.bzp-dots i\s*{\s*animation: none;/,
  );
});

test('the sheet is linked only through next/dynamic, never by a page or the frame directly', () => {
  const importers = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(`../src/${dir}`, import.meta.url), {
      withFileTypes: true,
    })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (/\.(tsx?|css)$/.test(entry.name)) {
        if (/business-poster\.css['"]/.test(src(path))) importers.push(path);
      }
    }
  };
  walk('app');
  walk('components');
  assert.deepEqual(importers, [
    'components/business/poster/business-poster-sheet.tsx',
  ]);
  assert.match(
    src('components/business/poster/business-poster-styles.tsx'),
    /dynamic\(\(\) => import\('\.\/business-poster-sheet'\)\)/,
  );
});

test('each business page chooses the poster with the public switch, beside its own read', () => {
  for (const page of [
    'app/b/[business]/page.tsx',
    'app/b/[business]/[location]/page.tsx',
    'app/b/[business]/[location]/[handle]/page.tsx',
  ]) {
    const text = src(page);
    assert.match(
      text,
      /await Promise\.all\(\[\s*load\w+\([^)]*\),\s*getGivePosterOn\(\),\s*getPublicRedesignOn\(\),\s*\]\)/,
      page,
    );
  }
  // One open place still goes straight there, before either page is drawn.
  const home = src('app/b/[business]/page.tsx');
  assert.ok(
    home.indexOf('redirect(withQrSource') <
      home.indexOf('if (poster) return <PosterBusinessHome'),
  );
  // The staff page builds its tip panel once: the poster gets the very same element.
  const staff = src('app/b/[business]/[location]/[handle]/page.tsx');
  assert.equal(staff.match(/<AppreciationForm\b/g)?.length, 1);
  assert.match(staff, /<PosterStaff page=\{page\} panel=\{panel\}/);
  assert.match(staff, /\{panel\}\s*<\/aside>/);
});

// Business Free's limits (24 Dec 2026): a paused person or place never gets the tip form.
test('a paused person or place says so instead of offering a tip, on both looks', () => {
  const staff = src('app/b/[business]/[location]/[handle]/page.tsx');
  assert.ok(
    staff.indexOf('page.notTakingTips ?') <
      staff.indexOf('<AppreciationForm') &&
      staff.includes('page.notTakingTips ?'),
  );
  const words = src('components/profile/tips-not-ready.tsx');
  assert.match(words, /isn’t taking tips here right now\./);
  const place = src('app/b/[business]/[location]/page.tsx');
  assert.match(
    place,
    /if \(page\.notTakingTips\)\s+return poster \? \(?\s*<PosterUnavailable place \/>\s*\)? : \(?\s*<BusinessUnavailable place \/>/,
  );
  assert.ok(
    place.indexOf('page.notTakingTips') < place.indexOf('<PosterLocation page'),
  );
  assert.doesNotMatch(words, /Business Pro|Business Free/);
});
