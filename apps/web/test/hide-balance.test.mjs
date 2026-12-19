import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// G2 #2 and #5 (owner, 18 Dec 2026: "the blur is very light, almost useless"): with Hide balance
// on, no real amount is anywhere in the page: a fixed stand-in is blurred instead, by a share of
// its own font size, and screen readers hear "Amount hidden".
const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { GiantMoney } =
  await import('../src/components/dashboard-poster/giant-money.tsx');
const { NotePaper } =
  await import('../src/components/dashboard-poster/note-paper.tsx');
const { HideableAmountLine, HIDDEN_DIGITS } =
  await import('../src/components/dashboard-poster/hidden-amount.tsx');

const REAL = '1234567'; // ₦12,345.67
const leaks = (html) => /12,345|12345|1,234,567/.test(html);

test('the giant amount, hidden, has only the stand-in in the page', () => {
  const shown = renderToStaticMarkup(
    createElement(GiantMoney, { minor: REAL }),
  );
  assert.ok(leaks(shown), 'shown, the real amount is there');
  const html = renderToStaticMarkup(
    createElement(GiantMoney, { minor: REAL, hidden: true, countUp: true }),
  );
  assert.ok(!leaks(html), html);
  assert.match(html, /<span class="dp-sr">Amount hidden<\/span>/);
  assert.match(
    html,
    new RegExp(`<span class="dp-amt" aria-hidden="true">.*${HIDDEN_DIGITS}`),
  );
  // Its fit is the stand-in's, so even the width says nothing about the amount.
  const big = renderToStaticMarkup(
    createElement(GiantMoney, { minor: '999999999999', hidden: true }),
  );
  assert.equal(
    big.match(/--dp-fit:[^;"]+/)[0],
    html.match(/--dp-fit:[^;"]+/)[0],
  );
});

test('a hidden line under the balance has only the stand-in', () => {
  const html = renderToStaticMarkup(
    createElement(HideableAmountLine, {
      testId: 'ready-line',
      hidden: true,
      minor: REAL,
      text: null,
      sentence: (amount) => `${amount} ready to withdraw`,
    }),
  );
  assert.ok(!leaks(html), html);
  assert.match(html, /Amount hidden/);
  assert.match(html, /ready to withdraw/);
  const shown = renderToStaticMarkup(
    createElement(HideableAmountLine, {
      testId: 'ready-line',
      hidden: false,
      minor: REAL,
      text: null,
      sentence: (amount) => `${amount} ready to withdraw`,
    }),
  );
  assert.match(shown, /₦12,345\.67<\/span> ready to withdraw/);
});

test('a Home note card hides its tip amount with the balance (G2 #2)', () => {
  const note = (hidden) =>
    renderToStaticMarkup(
      createElement(NotePaper, {
        amount: '₦12,345.67',
        text: 'Thank you',
        name: 'Ada',
        href: '/dashboard/tips/t1',
        spot: { x: '0', y: '0', r: 0 },
        hidden,
      }),
    );
  assert.match(note(false), /₦12,345\.67/);
  const html = note(true);
  assert.ok(!leaks(html), html);
  assert.match(html, /Amount hidden/);
  assert.match(html, /Thank you/);
  assert.match(
    read('src/app/dashboard/poster-home.tsx'),
    /<NotePaper[^>]*hidden=\{hidden\}/s,
  );
});

test('the blur scales with the font size (em), never a fixed px', () => {
  const css = read('src/components/dashboard-poster/dashboard-poster.css');
  const blurs = [
    ...css.matchAll(/\.dp-hidden[^{]*\{[^}]*filter:\s*blur\(([^)]+)\)/g),
  ];
  assert.ok(blurs.length >= 2, 'the giant and the lines');
  for (const [, length] of blurs) assert.match(length, /^0?\.\d+em$/);
});
