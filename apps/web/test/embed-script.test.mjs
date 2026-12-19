import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import { EMBED_V1_SRI } from '../src/lib/embed/embed-version.ts';

// Public API step 7 (plan Task 3): /embed/v1.js is frozen once merged. A change ships as v2.js and
// v1.js stays served forever, so every snippet's integrity hash keeps matching.

const file = readFileSync(new URL('../public/embed/v1.js', import.meta.url));
const source = file.toString('utf8');

test('the committed integrity hash is the file’s SHA-384 (v1.js is frozen)', () => {
  assert.equal(
    EMBED_V1_SRI,
    `sha384-${createHash('sha384').update(file).digest('base64')}`,
  );
});

test('the script stays small: under 4 KB gzipped', () => {
  assert.ok(gzipSync(file).length < 4096, `${gzipSync(file).length} bytes`);
});

test('the script never stores, tracks or fetches anything', () => {
  for (const banned of [
    'document.cookie',
    'cookie',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'Storage',
    'fetch(',
    'XMLHttpRequest',
    'sendBeacon',
    'eval',
    'new Function',
    'innerHTML +=',
  ])
    assert.ok(!source.includes(banned), banned);
});

test('the only TipMe origin in the script is one constant', () => {
  const origins = source.match(/https?:\/\/[a-z0-9.-]+/gi) ?? [];
  assert.deepEqual(
    [...new Set(origins)].filter((o) => o !== 'http://www.w3.org'),
    ['https://usetipme.xyz'],
  );
  assert.equal(source.split("'https://usetipme.xyz'").length - 1, 1);
});

test('the script is plain ES2017 in one function, with one global guard', () => {
  assert.match(source, /^\/\*[\s\S]*?\*\/\s*\(function \(\) \{/);
  assert.match(source.trimEnd(), /\}\)\(\);$/);
  assert.ok(
    !/\bimport\b|\bexport\b|=>|\?\.|\?\?/.test(
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''),
    ),
  );
  const globals = [...source.matchAll(/window\.(__\w+)\s*=/g)].map((m) => m[1]);
  assert.deepEqual(globals, ['__tipmeEmbed']);
});

// A tiny stand-in page, enough to run the script in node and read what it made of each link.
function runOn(links) {
  const made = [];
  const element = (tag) => {
    const el = {
      tag,
      attrs: {},
      style: {},
      children: [],
      getAttribute: (n) => (n in el.attrs ? el.attrs[n] : null),
      hasAttribute: (n) => n in el.attrs,
      setAttribute: (n, v) => {
        el.attrs[n] = String(v);
      },
      appendChild: (c) => el.children.push(c),
      addEventListener: () => {},
      attachShadow: () => {
        const inner = { textContent: '' };
        el.shadow = { innerHTML: '', lastChild: { lastChild: inner }, inner };
        return el.shadow;
      },
    };
    made.push(el);
    return el;
  };
  const anchors = links.map((attrs) => {
    const a = element('a');
    a.attrs = { ...attrs };
    a.textContent = 'Tip Ada on TipMe';
    a.parentNode = {
      replaceChild: (next) => {
        a.replacedBy = next;
      },
    };
    return a;
  });
  const window = {};
  const document = {
    currentScript: { src: 'https://usetipme.xyz/embed/v1.js' },
    readyState: 'complete',
    createElement: element,
    querySelectorAll: () => anchors,
    addEventListener: () => {},
  };
  window.document = document;
  vm.runInNewContext(source, { window, document });
  return anchors;
}

test('a colour name the script does not know is ignored, even an inherited one', () => {
  for (const colour of ['constructor', 'toString', '__proto__', 'pink']) {
    const [a] = runOn([{ 'data-tipme': 'ada', 'data-colour': colour }]);
    const html = a.children[0].shadow.innerHTML;
    assert.match(html, /<span class="b">/, colour);
    assert.ok(!html.includes('function'), colour);
  }
  const [black] = runOn([{ 'data-tipme': 'ada', 'data-colour': 'black' }]);
  assert.match(black.children[0].shadow.innerHTML, /<span class="b k">/);
});

test('the button’s words follow the label rule: 30 characters, no markup or controls', () => {
  const label = (text) =>
    runOn([{ 'data-tipme': 'ada', 'data-label': text }])[0].children[0].shadow
      .inner.textContent;
  assert.equal(label('Buy me a coffee'), 'Buy me a coffee');
  // 30 emoji are 30 characters, though 60 UTF-16 units.
  assert.equal(
    label('☕'.repeat(15) + '🎉'.repeat(15)),
    '☕'.repeat(15) + '🎉'.repeat(15),
  );
  assert.equal(label('🎉'.repeat(30)), '🎉'.repeat(30));
  assert.equal(label('🎉'.repeat(31)), 'Tip on TipMe');
  assert.equal(label('Tip\u0007 me'), 'Tip on TipMe');
  assert.equal(label('Tip\u007f me'), 'Tip on TipMe');
  assert.equal(label('<b>Tip</b>'), 'Tip on TipMe');
});

test('a hand-typed tag keeps working in lower case', () => {
  const [a] = runOn([{ 'data-tipme': 'ada', 'data-src': 'Menu' }]);
  assert.equal(a.href, 'https://usetipme.xyz/@ada?src=menu');
  const [card] = runOn([
    { 'data-tipme': 'ada', 'data-style': 'card', 'data-src': 'Menu' },
  ]);
  assert.match(card.replacedBy.src, /[?&]src=menu(&|$)/);
});

test('the card frame is tall enough for its amounts: one row up to 3, two rows past 3', () => {
  const height = (amounts) =>
    runOn([
      {
        'data-tipme': 'ada',
        'data-style': 'card',
        ...(amounts === null ? {} : { 'data-amounts': amounts }),
      },
    ])[0].replacedBy.style.cssText.match(/height:(\d+)px/)[1];
  assert.equal(height('2000'), '330');
  assert.equal(height('2000,5000,10000'), '330');
  assert.equal(height('2000,5000,10000,20000'), '390');
  assert.equal(height('1,2,3,4,5,6'), '390');
  // No amounts named: the page's own presets show, up to 4 on a Pro page.
  assert.equal(height(null), '390');
});
