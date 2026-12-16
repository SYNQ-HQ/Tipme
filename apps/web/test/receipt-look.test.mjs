import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DESIGN_CHECK_VERSION, studioTokens } from '@tipme/contracts';
import { receiptLook, receiptTokens } from '../src/lib/receipt-look.ts';

// The poster tip receipt (the public board's R1, owner 16 Dec 2026) wears the creator's Page Studio
// style, read as their page reads it (studioFor), Classic when there is none.

const API = 'https://api.tipme.example';
const doc = (extra = {}) => ({
  v: 2,
  style: 'clear',
  accent: 'blue',
  mode: 'light',
  cover: 'yours',
  blocks: [],
  ...extra,
});
const studio = (document = doc()) => ({
  document,
  palette: studioTokens(document.style, document.accent),
  images: {},
  checkVersion: DESIGN_CHECK_VERSION,
});
const profile = (extra = {}) => ({
  handle: 'kemi',
  displayName: 'Kemi Bello',
  role: 'Singer',
  plan: 'pro',
  ...extra,
});

const sheet = readFileSync(
  new URL(
    '../src/components/tip-receipt-poster/tip-receipt-poster.css',
    import.meta.url,
  ),
  'utf8',
);
/** The custom properties of the sheet's first `.tpr {` block after `from`. */
function sheetTokens(from) {
  const start = sheet.indexOf('.tpr {', sheet.indexOf(from));
  const body = sheet.slice(start, sheet.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/(--[a-z0-9]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
  );
}

test('no page, a moved or reset page, or no design: Classic, the sheet’s own values', () => {
  assert.equal(receiptLook(null, API), null);
  assert.equal(receiptLook({ movedTo: 'ada' }, API), null);
  assert.equal(receiptLook({ notSetUp: true }, API), null);
  assert.equal(receiptLook(profile(), API), null);
  // Classic with every default is the standard page, so the standard receipt.
  assert.equal(
    receiptLook(
      profile({
        studio: studio(doc({ style: 'classic', accent: null, mode: 'auto' })),
      }),
      API,
    ),
    null,
  );
});

test('the sheet’s defaults are Classic’s own tokens, light and dark', () => {
  const classic = studioTokens('classic', null);
  const light = receiptTokens(classic.light, 'light');
  const dark = receiptTokens(classic.dark, 'dark');
  const own = sheetTokens('tokens: Classic');
  const ownDark = sheetTokens(
    '@media (prefers-color-scheme: dark) {\n  .tpr {',
  );
  for (const key of [
    '--bg',
    '--card',
    '--card2',
    '--fg',
    '--sub',
    '--mute',
    '--line',
    '--acc',
    '--accfg',
    '--hl',
    '--fld',
    '--chip',
    '--pl',
    '--bad',
    '--warn',
    '--ok',
  ]) {
    assert.equal(own[key], light[key], `light ${key}`);
    assert.equal(ownDark[key], dark[key], `dark ${key}`);
  }
});

test('a style swaps the tokens and faces only, in its own mode', () => {
  const look = receiptLook(
    profile({ studio: studio(doc({ style: 'journal', accent: 'green' })) }),
    API,
  );
  assert.equal(look.style, 'journal');
  const tokens = receiptTokens(studioTokens('journal', 'green').light, 'light');
  assert.ok(look.css.startsWith('.tpr.tpr{'));
  assert.match(look.css, new RegExp(`--bg:${tokens['--bg']};`));
  assert.match(look.css, new RegExp(`--acc:${tokens['--acc']};`));
  assert.match(look.css, /color-scheme:light;/);
  // A fixed mode: no dark block.
  assert.doesNotMatch(look.css, /prefers-color-scheme/);
  // The page colour reaches <html>, with the shown-page guard.
  assert.match(
    look.css,
    /html:has\(\.tpr:not\(\[style\*='display: none'\], \[style\*='display:none'\], \[style\*='display: none'\] \*, \[style\*='display:none'\] \*\)\)\{background:#/,
  );
  // Journal's serif sets the headings, from the font library; Inter everything else.
  assert.match(look.css, /@font-face\{font-family:'Studio /);
  assert.match(
    look.css,
    /--rdisp:'Studio [^;]+;--rdispw:\d+;--rui:'Studio Inter'/,
  );
  assert.match(look.preload, /^\/fonts\//);
});

test('auto mode: light, then dark inside prefers-color-scheme', () => {
  const look = receiptLook(
    profile({ studio: studio(doc({ mode: 'auto' })) }),
    API,
  );
  const dark = receiptTokens(studioTokens('clear', 'blue').dark, 'dark');
  assert.match(look.css, /@media \(prefers-color-scheme: dark\)\{\.tpr\.tpr\{/);
  assert.ok(look.css.includes(`--bg:${dark['--bg']};`));
  assert.ok(look.css.includes('color-scheme:dark;'));
});

test('a Pro style on a Free page is never shown (studioFor), and Classic needs no faces', () => {
  const look = receiptLook(
    profile({
      plan: 'free',
      studio: studio(doc({ style: 'stage', accent: 'violet', mode: 'dark' })),
    }),
    API,
  );
  // Shown as Classic with the person's choices: Classic's tokens in dark, no font files.
  assert.equal(look.style, 'classic');
  assert.equal(look.preload, null);
  assert.doesNotMatch(look.css, /@font-face/);
  const dark = receiptTokens(studioTokens('classic', 'violet').dark, 'dark');
  assert.ok(look.css.includes(`--bg:${dark['--bg']};`));
});

test('only plain keys and values reach the sheet', () => {
  const tokens = receiptTokens(
    {
      bg: '#ffffff',
      fg: 'red;} body{display:none',
      line: 'url(https://example.com/x)',
      acc: '#7a32f9',
    },
    'light',
  );
  assert.equal(tokens['--bg'], '#ffffff');
  assert.equal(tokens['--fg'], undefined);
  assert.equal(tokens['--line'], undefined);
  assert.equal(tokens['--acc'], '#7a32f9');
});

test('a tip made at a business wears the business look (ink); a personal tip keeps the creator’s style', async () => {
  const { receiptScene } = await import('../src/lib/receipt-look.ts');
  const personal = { state: 'waiting' };
  assert.equal(receiptScene(personal, null), 'studio');
  // The receipt's own business fields (owner, 16 Dec 2026).
  assert.equal(
    receiptScene(
      {
        state: 'paid',
        businessNote: {
          open: true,
          written: false,
          person: 'Ada',
          business: 'X',
        },
      },
      null,
    ),
    'ink',
  );
  assert.equal(
    receiptScene(
      { state: 'paid', team: { location: 'Lekki', people: 3 } },
      null,
    ),
    'ink',
  );
  assert.equal(
    receiptScene({ state: 'paid', share: { businessPercent: 10 } }, null),
    'ink',
  );
  // Before it is paid, the tip form's note on this device says it was made at a business.
  assert.equal(receiptScene(personal, 'example-cafe'), 'ink');
});
