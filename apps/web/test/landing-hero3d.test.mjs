import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { LIGHT, lightFor } from '../src/lib/landing/hero-light.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
function walk(dir, out = []) {
  for (const n of readdirSync(join(root, dir))) {
    const p = `${dir}/${n}`;
    if (statSync(join(root, p)).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css|mjs)$/.test(n)) out.push(p);
  }
  return out;
}
const SRC = walk('src');

test('LIGHT is the DESIGN section 5 table', () => {
  const pick = (p) => ({
    key: LIGHT[p].key,
    amb: LIGHT[p].amb,
    rim: LIGHT[p].rim,
    exp: LIGHT[p].exp,
  });
  assert.deepEqual(pick('morning'), {
    key: '#ffffff',
    amb: 0.42,
    rim: '#bfe6ff',
    exp: 1.05,
  });
  assert.deepEqual(pick('afternoon'), {
    key: '#ffd7a1',
    amb: 0.36,
    rim: '#ffb36b',
    exp: 1.08,
  });
  assert.deepEqual(pick('evening'), {
    key: '#ffd0ee',
    amb: 0.3,
    rim: '#ff5fd2',
    exp: 1.0,
  });
  assert.deepEqual(pick('night'), {
    key: '#c9b8ff',
    amb: 0.22,
    rim: '#7a32f9',
    exp: 0.95,
  });
});

test('special dates override the rim light, other days do not', () => {
  assert.deepEqual(
    [lightFor('night', 'festive').rim, lightFor('night', 'festive').ri],
    ['#ffc46b', 2.6],
  );
  assert.deepEqual(
    [lightFor('night', 'valentine').rim, lightFor('night', 'valentine').ri],
    ['#ff5fd2', 2.8],
  );
  assert.deepEqual(lightFor('evening', null), LIGHT.evening);
  assert.deepEqual(lightFor('evening', 'independence'), LIGHT.evening);
});

test('three is imported only by hero-scene.ts', () => {
  const importers = SRC.filter((f) =>
    /(from\s+|import\s*\(\s*)['"]three(\/|['"])/.test(read(f)),
  );
  assert.deepEqual(importers, ['src/components/landing/hero-scene.ts']);
});

test('hero-scene is reached only through import(), from the two stages', () => {
  const refs = SRC.filter(
    (f) =>
      f !== 'src/components/landing/hero-scene.ts' &&
      /hero-scene/.test(read(f)),
  );
  // The landing hero and the poster dashboard's 3D stage (plan 2026-12-12, Task 7).
  assert.deepEqual(refs, [
    'src/components/dashboard-poster/poster-stage.tsx',
    'src/components/landing/hero-stage.tsx',
  ]);
  const stage = read('src/components/landing/hero-stage.tsx');
  assert.match(stage, /import\(\s*['"]\.\/hero-scene['"]\s*\)/);
  const poster = read('src/components/dashboard-poster/poster-stage.tsx');
  assert.match(
    poster,
    /import\(\s*['"]@\/components\/landing\/hero-scene['"]\s*\)/,
  );
  for (const file of [stage, poster])
    assert.doesNotMatch(file, /^\s*import[^(\n]*hero-scene/m);
});

test('no CDN script and no importmap in src', () => {
  for (const f of SRC) {
    const s = read(f);
    assert.doesNotMatch(s, /cdn\.jsdelivr/, f);
    assert.doesNotMatch(s, /importmap/i, f);
  }
});

test('three is pinned exactly in package.json', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies.three, '0.160.0');
  assert.equal(pkg.devDependencies['@types/three'], '0.160.0');
});

test('the stage is lite-aware, idle-loaded, and sparkles are festive only', () => {
  const s = read('src/components/landing/hero-stage.tsx');
  assert.match(s, /tmLite/);
  assert.match(s, /Lite view, to save your data and battery\./);
  assert.match(s, /requestIdleCallback/);
  assert.match(s, /'load'/);
  assert.match(s, /special === 'festive'/);
  assert.match(s, /prefers-reduced-motion/);
  const sc = read('src/components/landing/hero-scene.ts');
  assert.match(sc, /dispose\(\)/);
  assert.match(sc, /cancelAnimationFrame/);
  assert.doesNotMatch(sc, /tmBurst/);
});

test('hero-scene resolves the real font family and hard-codes no bare Manrope', () => {
  const sc = read('src/components/landing/hero-scene.ts');
  assert.match(sc, /--font-manrope/);
  assert.doesNotMatch(sc, /\d+px\s+Manrope/);
  assert.doesNotMatch(sc, /['"`][^'"`\n]*\bManrope\b[^'"`\n]*['"`]/);
});

test('hero: honest no-WebGL note, guarded start, strict cleanup, known currency symbol', () => {
  const sc = read('src/components/landing/hero-scene.ts');
  assert.match(sc, /couldn’t start 3D graphics/);
  assert.match(sc, /forceContextLoss\(\)/);
  for (const ev of ['tm-theme', 'pointermove', 'pointerup', 'pointerdown'])
    assert.match(sc, new RegExp(`removeEventListener\\(\\s*'${ev}'`), ev);
  assert.match(sc, /SYMS\.includes\(/);
  const st = read('src/components/landing/hero-stage.tsx');
  assert.match(st, /try \{[^]*await import[^]*\} catch/);
  // Sparkles: festive date AND not reduced motion.
  assert.match(st, /special === 'festive' && !calm/);
  const css = read('src/components/landing/styles/sections.css');
  assert.doesNotMatch(css, /\.nogl/);
});

// Next keeps "/" hidden in React's Activity on a soft nav away: the stage's effect cleans up on
// hide and runs again on show. A canvas whose context was given back (forceContextLoss) cannot
// start WebGL again, so the scene makes its own canvas each time and takes it away on cleanup.
test('hero: the scene owns its canvas; the stage renders only an empty host', () => {
  const st = read('src/components/landing/hero-stage.tsx');
  assert.doesNotMatch(st, /<canvas/, 'React does not own the 3D canvas');
  const sc = read('src/components/landing/hero-scene.ts');
  const mount = sc.slice(sc.indexOf('export function mountHero'));
  assert.match(mount, /document\.createElement\('canvas'\)/);
  assert.match(mount, /appendChild\(canvas\)/);
  // Removed on cleanup, on the no-WebGL path and on a part-way failure.
  assert.ok((mount.match(/canvas\.remove\(\)/g) ?? []).length >= 3);
});

test('hero: the interaction label exists only while the scene runs', () => {
  const st = read('src/components/landing/hero-stage.tsx');
  assert.doesNotMatch(st, /aria-label/);
  assert.doesNotMatch(st, /Drag to turn them/);
  const sc = read('src/components/landing/hero-scene.ts');
  assert.match(
    sc,
    /setAttribute\(\s*'aria-label',[^)]*\)|canvas\.ariaLabel\s*=/,
  );
  assert.match(
    sc,
    /Drag to turn them; click the big coin to change currency\./,
  );
});

test('hero: hiding the page puts the poster and the hint back', () => {
  const st = read('src/components/landing/hero-stage.tsx');
  const cleanup = st.slice(st.lastIndexOf('return () => {'));
  assert.match(cleanup, /classList\.remove\('gone'\)/);
  assert.match(cleanup, /hint\.textContent = HINT/);
  assert.match(st, /const HINT = 'Drag to turn\. Tap the coin or the heart\.'/);
});

test('hero: the running caption is the same at every hour (the lighting still follows the hour)', () => {
  const sc = read('src/components/landing/hero-scene.ts');
  assert.doesNotMatch(sc, /Lit for your/);
  assert.match(sc, /const baseHint = 'Tap the coin or the heart\.';/);
  assert.match(sc, /lightFor\(o\.ctx\.period, o\.ctx\.special\)/);
});
