import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMBED_V1_SRI } from '../src/lib/embed/embed-version.ts';
import {
  builderErrors,
  builderTag,
  iframeSnippet,
  scriptSnippet,
  tipLink,
  typedNaira,
} from '../src/lib/developers/embed-snippet.ts';

// Public API step 7 (board B1, plan Task 7): what the builder hands out, word for word.

const ORIGIN = 'https://usetipme.xyz';
const ada = {
  origin: ORIGIN,
  handle: 'ada',
  displayName: 'Ada Okafor',
  style: 'button',
  colour: 'purple',
  label: '',
  amountsMinor: [200000, 500000, 1000000],
};

test('B1.1 the script snippet: the plain link inside, the frozen script with its hash', () => {
  assert.equal(
    scriptSnippet(ada),
    `<a href="${ORIGIN}/@ada" data-tipme="ada" data-style="button"
   data-label="Tip Ada">
  Tip Ada on TipMe</a>
<script src="${ORIGIN}/embed/v1.js"
  integrity="${EMBED_V1_SRI}"
  crossorigin="anonymous" async></script>`,
  );
  assert.match(
    scriptSnippet({ ...ada, style: 'badge', colour: 'black' }),
    /^<a href="https:\/\/usetipme\.xyz\/@ada" data-tipme="ada" data-style="badge"\n   data-colour="black">\n/,
  );
  assert.match(
    scriptSnippet({ ...ada, style: 'card', amountsMinor: [200000, 1000000] }),
    /data-style="card"\n   data-amounts="2000,10000">\n/,
  );
  // A card has no colour choice.
  assert.doesNotMatch(
    scriptSnippet({ ...ada, style: 'card', colour: 'white' }),
    /data-colour/,
  );
});

test('B1.2 the iframe snippet: sizes per style, sandboxed, its own origin', () => {
  assert.equal(
    iframeSnippet({ ...ada, style: 'badge', colour: 'black' }),
    `<iframe src="${ORIGIN}/embed/ada?style=badge&amp;colour=black"
  title="Tip Ada on TipMe" width="200" height="80"
  style="border:0" loading="lazy"
  sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin"></iframe>`,
  );
  assert.match(
    iframeSnippet(ada),
    /\?style=button"\n.* width="260" height="80"/,
  );
  assert.match(
    iframeSnippet({ ...ada, style: 'card' }),
    /\?style=card&amp;amounts=2000,5000,10000"\n.* width="380" height="330"/,
  );
  // Amounts sit 3 to a row: past 3 the card takes a second row.
  assert.match(
    iframeSnippet({
      ...ada,
      style: 'card',
      amountsMinor: [200000, 500000, 1000000, 2000000],
    }),
    / width="380" height="390"/,
  );
  assert.match(
    iframeSnippet({ ...ada, label: 'Buy me a suya' }),
    /\?style=button&amp;label=Buy\+me\+a\+suya"/,
  );
});

test('B1.4 the tip link: whole naira and the tag', () => {
  const link = (amountNaira, tag) =>
    tipLink({ origin: ORIGIN, handle: 'ada', amountNaira, tag });
  assert.equal(link(5000, 'menu'), `${ORIGIN}/@ada?amount=5000&src=menu`);
  assert.equal(link(null, null), `${ORIGIN}/@ada`);
  assert.equal(link(null, 'table-4'), `${ORIGIN}/@ada?src=table-4`);
});

test('names, labels and handles are escaped in the HTML', () => {
  const odd = { ...ada, displayName: '"A&B" Okafor', label: 'Say "hi" & tip' };
  const html = scriptSnippet(odd);
  assert.match(html, /data-label="Say &quot;hi&quot; &amp; tip"/);
  assert.match(html, /Tip &quot;A&amp;B&quot; on TipMe<\/a>/);
  assert.doesNotMatch(html, /"hi"/);
  assert.match(iframeSnippet(odd), /title="Tip &quot;A&amp;B&quot; on TipMe"/);
});

test('B1.8 the board’s words for each field', () => {
  const fields = {
    style: 'card',
    label: '',
    amountText: '500',
    tag: 'Menu page!',
    amountsMinor: [],
  };
  assert.deepEqual(builderErrors(fields, { minMinor: 200000 }), {
    amount: 'Tips on your page start at ₦2,000. Enter ₦2,000 or more.',
    tag: 'Use letters, numbers and dashes only, like menu-page.',
    amounts: 'Pick at least one amount.',
  });
  assert.deepEqual(
    builderErrors(
      { ...fields, amountText: '₦5,000', tag: 'Menu', amountsMinor: [200000] },
      { minMinor: 200000 },
    ),
    {},
  );
  assert.deepEqual(
    builderErrors(
      {
        ...fields,
        style: 'button',
        label: 'x'.repeat(31),
        amountText: '',
        tag: '',
      },
      { minMinor: 200000 },
    ),
    { label: 'Use 30 characters or fewer.' },
  );
  // A label never matters on a card or badge; an empty one is the default.
  assert.deepEqual(
    builderErrors(
      { ...fields, style: 'button', label: '', amountText: '', tag: '' },
      { minMinor: 200000 },
    ),
    {},
  );
  assert.equal(typedNaira('7,500'), 7500);
  assert.equal(typedNaira('5e3'), null);
  assert.equal(builderTag(' Menu '), 'menu');
  assert.equal(builderTag('a'.repeat(33)), null);
});
