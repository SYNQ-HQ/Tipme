import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  lockedWords,
  signInCodeWords,
  signInVerifyWords,
  tooManyCodesWords,
} from '../src/lib/email-code-words.ts';
import { codeFace, isStop, usernameFace } from '../src/lib/join-face.ts';

// The redesigned pages a signed-out person meets (25 Dec 2026), behind public_redesign.

const at = (over) =>
  codeFace({ step: 'email', busy: false, error: '', spent: false, ...over });

test('the heart keeps away when someone is locked out or can’t have a code', () => {
  const stops = [
    lockedWords(60),
    tooManyCodesWords(600),
    signInCodeWords({ code: 'RATE_LIMITED' }),
    signInCodeWords({ code: 'SIGN_IN_CHECK_FAILED' }),
    ...['blocked', 'failed', 'clock', 'slow', 'unfinished', 'unsupported'].map(
      (why) => signInCodeWords({ code: 'SIGN_IN_CHECK_REQUIRED' }, why),
    ),
    signInCodeWords({ code: 'SIGN_IN_CHECK_REQUIRED' }, 'our-side'),
  ];
  for (const words of stops) {
    assert.ok(isStop(words), words);
    assert.equal(at({ error: words }), null, words);
    assert.equal(at({ step: 'code', error: words }), null, words);
  }
});

test('the heart’s face follows the step', () => {
  assert.equal(at({}), 'glad');
  assert.equal(at({ busy: true }), 'busy');
  assert.equal(at({ step: 'code' }), 'busy');
  assert.equal(at({ error: 'Enter your email address.' }), 'wonder');
  assert.equal(at({ step: 'code', error: 'x', spent: true }), 'wonder');
  assert.equal(
    at({ step: 'code', error: signInVerifyWords({ code: 'CODE_INVALID' }) }),
    'oops',
  );
  assert.equal(at({ error: signInCodeWords({ code: 'NETWORK' }) }), 'oops');
});

test('the heart looks while a name is checked, and wonders at one they can’t have', () => {
  const face = (over) =>
    usernameFace({
      looking: false,
      busy: false,
      refused: false,
      failed: false,
      ...over,
    });
  assert.equal(face({}), 'glad');
  assert.equal(face({ looking: true }), 'busy');
  assert.equal(face({ refused: true }), 'wonder');
  assert.equal(face({ failed: true }), 'oops');
});

const SRC = new URL('../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');

test('every rule of the public pages sits under .pub, or reads it from the document', () => {
  const css = read('components/pub/pub.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const heads = css
    .split('{')
    .slice(0, -1)
    .map((part) => part.split(/[;}]/).at(-1).trim())
    .filter((head) => !/^(@|from|to|\d+%)/.test(head));
  assert.ok(heads.length > 40);
  for (const head of heads)
    assert.match(head, /^(\.pub|(body|html):has\(\s*\.pub)/, head);
});

test('its sheet is loaded only by the pages that show it', () => {
  const importers = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(dir, SRC))) {
      const path = `${dir}${entry}`;
      if (statSync(new URL(path, SRC)).isDirectory()) walk(`${path}/`);
      else if (/\.tsx?$/.test(path) && /pub\.css['"]/.test(read(path)))
        importers.push(path);
    }
  };
  walk('');
  assert.deepEqual(importers, ['components/pub/pub-sheet.tsx']);
  assert.match(
    read('components/pub/pub-styles.tsx'),
    /dynamic\(\(\) => import\('\.\/pub-sheet'\)\)/,
  );
});

// The sheets are linked in whatever order the pages load them, so a name two of them use is drawn by
// whichever comes last: the recovery page's pair of buttons once took over the receipt's two columns.
test('a class is styled by one public sheet only', () => {
  const owners = new Map();
  for (const file of readdirSync(new URL('components/pub/', SRC))) {
    if (!/^pub[\w-]*\.css$/.test(file)) continue;
    const css = read(`components/pub/${file}`)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@media[^{]*\{/g, '');
    for (const [, heads] of css.matchAll(/([^{}]+)\{/g))
      for (const head of heads.split(',')) {
        const name = head.trim();
        if (!/^\.pub-[\w-]+$/.test(name)) continue;
        owners.set(name, (owners.get(name) ?? new Set()).add(file));
      }
  }
  assert.ok(owners.size > 60);
  assert.deepEqual(
    [...owners].filter(([, files]) => files.size > 1).map(([name]) => name),
    [],
  );
});
