import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The poster Gift receipt's paper (the Giving board's G7, 15 Dec 2026), shared by the dashboard's
// printable receipt and the giver's page: a fixed material, cream with ink in light and dark alike.

const read = (name) =>
  readFileSync(
    new URL(`../src/components/giving/poster/${name}`, import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block: { head, body, parents }, body without nested blocks. */
function blocks(text) {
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

const paper = blocks(read('gift-receipt-paper.css'));
const bodyOf = (all, selector, where = () => true) =>
  all
    .filter(
      (b) => where(b) && b.head.split(',').some((s) => s.trim() === selector),
    )
    .map((b) => b.body)
    .join(' ');
const onScreen = (b) => b.parents.length === 0;

test('the paper is cream and ink in every theme: no scene or theme token, no dark rule', () => {
  const root = bodyOf(paper, '.gkp', onScreen);
  assert.match(root, /background:\s*#fbfaf6/);
  assert.match(root, /--gkp-fg:\s*#0b0b0b/);
  assert.match(root, /border-radius:\s*3px/);
  assert.match(root, /max-width:\s*32rem/);
  for (const b of paper) {
    assert.doesNotMatch(
      b.body,
      /var\(--(fg|bg|sub|mute|card|line|hl)\)/,
      b.head,
    );
    assert.ok(
      !b.parents.some((p) => /prefers-color-scheme/.test(p)),
      `${b.head} changes with the theme`,
    );
  }
});

test('the board’s values: the 72px amount, the stamp, the summary, the 13px tag', () => {
  const big = bodyOf(paper, '.gkp .gkp-big', onScreen);
  assert.match(big, /font-size:\s*min\(72px,/);
  assert.match(big, /font-weight:\s*600/);
  assert.match(big, /letter-spacing:\s*-0\.065em/);
  const stamp = bodyOf(paper, '.gkp .gkp-stamp', onScreen);
  assert.match(stamp, /transform:\s*rotate\(-12deg\)/);
  assert.match(stamp, /border:\s*3px solid #7a32f9/);
  // The stamp is printed still: nothing animates it.
  assert.doesNotMatch(stamp, /animation|transition/);
  const sum = bodyOf(paper, '.gkp .gkp-sum', onScreen);
  assert.match(sum, /border-radius:\s*22px/);
  assert.match(sum, /background:\s*var\(--gkp-card2\)/);
  assert.match(bodyOf(paper, '.gkp .gkp-tag', onScreen), /font-size:\s*13px/);
  assert.match(bodyOf(paper, '.gkp .gkp-pill', onScreen), /height:\s*48px/);
  assert.match(
    bodyOf(paper, '.gkp .gkp-give', onScreen),
    /background:\s*#7a32f9/,
  );
});

test('reduced motion stops the arrival and the blink; print drops the clip, the grain and the shadow', () => {
  const reduced = (b) =>
    b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));
  assert.match(bodyOf(paper, '.gkp', reduced), /animation:\s*none/);
  assert.match(bodyOf(paper, '.gkp .gkp-tag i', reduced), /animation:\s*none/);
  const print = (b) => b.parents.some((p) => p.startsWith('@media print'));
  assert.match(bodyOf(paper, '.gkp', print), /box-shadow:\s*none/);
  assert.match(bodyOf(paper, '.gkp::after', print), /display:\s*none/);
  assert.match(bodyOf(paper, '.gkp::before', print), /display:\s*none/);
});

test('the giver’s page: amber for “taking longer” in light and dark, the six-row skeleton stops for reduced motion', () => {
  const give = blocks(read('give-poster.css'));
  assert.match(bodyOf(give, '.gvp .gvr', onScreen), /--warn:\s*#9a4405/);
  assert.match(
    bodyOf(give, '.gvp .gvr', (b) =>
      b.parents.some((p) => /prefers-color-scheme:\s*dark/.test(p)),
    ),
    /--warn:\s*#fbbf24/,
  );
  assert.match(
    bodyOf(give, '.gvp .gvr-sk', (b) =>
      b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p)),
    ),
    /animation:\s*none/,
  );
  assert.match(bodyOf(give, '.gvp .gvr-ghost', onScreen), /height:\s*44px/);
});
