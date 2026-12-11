import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOME_DESCRIPTION } from '../src/lib/payment-mode-copy.ts';

const src = new URL('../src/', import.meta.url).pathname;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else out.push(full);
  }
  return out;
}

const landingFiles = [
  ...files(join(src, 'components/landing')),
  ...files(join(src, 'lib/landing')),
  join(src, 'app/page.tsx'),
];

// Stored encoded so this file names no payment partner either.
const BLOCKED = [
  'YmFjaHM=',
  'cGF5c3RhY2s=',
  'Zmx1dHRlcndhdmU=',
  'c3RyaXBl',
  'bW9ubmlmeQ==',
  'c3F1YWRjbw==',
].map((b) => Buffer.from(b, 'base64').toString('utf8'));

test('no landing file names a payment partner', () => {
  assert.ok(landingFiles.length > 40);
  for (const file of landingFiles) {
    const text = readFileSync(file, 'utf8').toLowerCase();
    for (const word of BLOCKED)
      assert.ok(!text.includes(word), `${file} names a payment partner`);
  }
});

test('landing components never link to the absolute www origin', () => {
  for (const file of landingFiles.filter((f) =>
    f.includes('components/landing'),
  )) {
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      /https:\/\/www\.usetipme\.xyz/,
      file,
    );
  }
});

test('the home description is the prototype description', () => {
  assert.equal(
    HOME_DESCRIPTION,
    'Get tipped with a link or QR code. People tip you in naira, dollars, euros or pounds, from their phone, with no app and no account.',
  );
});

test('the home page sets the theme colour, the share description and the card', () => {
  const page = readFileSync(join(src, 'app/page.tsx'), 'utf8');
  assert.match(page, /export const viewport[^;]*themeColor:\s*'#7A32F9'/s);
  assert.match(
    page,
    /One link and one QR code\. Get tipped in naira, dollars, euros or pounds, with no app and no account\./,
  );
  assert.match(page, /marketingMetadata\(/);
  assert.match(page, /marketingMetadata\(TITLE, HOME_DESCRIPTION, '\/'\)/);
});

test('a tapped free coin still pops (the free rule must not cancel the shared pop)', () => {
  const css = readFileSync(
    join(src, 'components/landing/styles/effects.css'),
    'utf8',
  );
  assert.match(
    css,
    /\.lp \.orb\.free\.pop\s*\{\s*animation:\s*pop 0\.45s cubic-bezier\(0\.34, 1\.56, 0\.64, 1\);/,
  );
});

// The first stylesheet holds only what the page needs before its scripts run (the 32 KB budget in
// route-css.test.mjs). Rules for states only a script sets load with that script: effects.css
// through effects.ts, which only import() reaches; hero.css with the 3D scene module.
const landing = (p) => readFileSync(join(src, 'components/landing', p), 'utf8');
const FIRST_SHEETS = ['base', 'shared', 'sections', 'interactive'].map((n) =>
  landing(`styles/${n}.css`).replace(/\/\*[\s\S]*?\*\//g, ''),
);
const SCRIPT_ONLY =
  /html\[data-scene|\.ripple|\.pop\b|\.shake|\.stk\.spin|\.cheer|\.orb\.(free|held)\s*[{,]|\.spark|\.poster\.gone|\.stage canvas|\.w\.on|\.phin|\.msgin|\.ncard\.drag|\.tick\.swap/;

test('effect styles load with their effects, not in the first stylesheet', () => {
  for (const css of FIRST_SHEETS) assert.doesNotMatch(css, SCRIPT_ONLY);
  assert.match(landing('effects.ts'), /^import '\.\/styles\/effects\.css';$/m);
  assert.match(landing('hero-scene.ts'), /^import '\.\/styles\/hero\.css';$/m);
  const importers = (re) =>
    landingFiles
      .concat(files(join(src, 'components/marketing')))
      .filter(
        (f) => /\.(tsx?|css)$/.test(f) && re.test(readFileSync(f, 'utf8')),
      )
      .map((f) => f.slice(src.length));
  assert.deepEqual(importers(/import '[^']*styles\/effects\.css'/), [
    'components/landing/effects.ts',
  ]);
  assert.deepEqual(importers(/import '[^']*styles\/hero\.css'/), [
    'components/landing/hero-scene.ts',
  ]);
  // effects.ts is reached only through import(), never a static import.
  for (const f of landingFiles.filter((f) => /\.tsx?$/.test(f)))
    assert.doesNotMatch(
      readFileSync(f, 'utf8'),
      /^\s*import[^(\n]*['"]\.\/effects['"]/m,
      f,
    );
  assert.match(landing('landing-driver.tsx'), /import\('\.\/effects'\)/);
});

const homeHtml = new URL('../.next/server/app/index.html', import.meta.url);
test(
  'the built home page links neither effect sheet',
  { skip: !existsSync(homeHtml) && 'no production build (run pnpm build)' },
  () => {
    const html = readFileSync(homeHtml, 'utf8');
    const linked = [...html.matchAll(/<link\b[^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) => /\brel="stylesheet"/.test(tag))
      .map((tag) => /\bhref="\/_next\/([^"]+\.css)"/.exec(tag)?.[1])
      .filter(Boolean)
      .map((f) =>
        readFileSync(new URL(`../.next/${f}`, import.meta.url), 'utf8'),
      );
    assert.ok(
      linked.some((css) => css.includes('.lp')),
      'the home sheet is linked',
    );
    for (const css of linked) {
      assert.doesNotMatch(css, /\.lp \.ripple|\.lp \.orb\.held/);
      assert.doesNotMatch(css, /\.lp \.stage canvas/);
    }
  },
);
