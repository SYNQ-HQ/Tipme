import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  ANNOUNCEMENT_PICTURE_FILES,
  greetingBlocks,
  MAIL_TYPES,
  renderMail,
} from '../dist/index.js';
import { CHRISTMAS } from './fixtures/christmas.mjs';
import { NEW_YEAR } from './fixtures/new-year.mjs';
import { preheaderOf } from './preheader.mjs';

// The email maker, part 1 (owner-approved, 25 Dec 2026): the Greeting and Tips templates.
const ctx = {
  webOrigin: 'https://usetipme.xyz',
  unsubscribeUrl: 'https://api.usetipme.xyz/v1/mail/unsubscribe?t=abc.def',
};
const send = (extra = {}, type = 'member_update', context = ctx) =>
  renderMail(
    type,
    { ...CHRISTMAS, name: 'Ada', number: 47, ...extra },
    context,
  );
const h1 = (html) => /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)[1];
const ada = { name: 'Ada', number: 47 };

test('member_update reaches everyone, has its own switch and goes out with the announcements', () => {
  const type = MAIL_TYPES.member_update;
  assert.equal(type.category, 'engagement');
  assert.equal(type.preference, 'updates');
  assert.equal(type.sender, 'news');
  assert.equal(type.bulk, true);
});

test('the Christmas email has the approved pieces in the approved order', () => {
  const kinds = greetingBlocks(CHRISTMAS.text, ada).map((b) => b.kind);
  assert.deepEqual(kinds, [
    'rich',
    'card',
    'heading',
    'rich',
    'stats',
    'picture',
    'heading',
    'rich',
    'heading',
    'rich',
    'rich',
    'rich',
  ]);
  const out = send();
  assert.equal(out.subject, CHRISTMAS.subject);
  assert.equal(preheaderOf(out.html), CHRISTMAS.preheader);
  assert.equal(
    h1(out.html),
    'Merry Christmas, Ada.<br>Someone wants to meet you.',
  );
  const order = [
    '/email/heart-present-snow.gif',
    'Merry Christmas, Ada.',
    'This is TipMe’s new heart.',
    'You are TipMe member',
    'No. 47',
    'What we did with your trust',
    '199',
    '/email/home-present.png',
    'And a peek at what’s next',
    'One small favour',
    'With love,<br>',
    'Email settings',
  ];
  let at = out.html.indexOf('<body');
  for (const words of order) {
    const next = out.html.indexOf(words, at);
    assert.ok(next > at, `${words} in order`);
    at = next;
  }
});

test('the text part says everything, the pictures in words too', () => {
  const { text, html } = send();
  for (const words of [
    'Merry Christmas, Ada.\nSomeone wants to meet you.',
    'You are TipMe member',
    'No. 47',
    'What we did with your trust',
    '199 features and fixes built',
    'our fee on each tip, cut in half',
    'With love,\nThe team at TipMe',
    'Email settings: https://api.usetipme.xyz/',
  ])
    assert.ok(text.includes(words), words);
  const alts = [...html.matchAll(/<img class="tm-pic"[^>]*alt="([^"]*)"/g)];
  assert.equal(alts.length, 2);
  for (const [, alt] of alts) {
    assert.ok(alt.length > 10);
    assert.ok(text.includes(alt), alt);
  }
});

test('every picture is a file the website serves, asked for by its full address', () => {
  const pictures = [
    ...send().html.matchAll(/<img class="tm-pic"[^>]*src="([^"]*)"/g),
  ];
  assert.equal(pictures.length, 2);
  for (const [, src] of pictures) {
    const url = new URL(src);
    assert.equal(url.origin, 'https://usetipme.xyz');
    assert.ok(
      existsSync(
        new URL(`../../../apps/web/public${url.pathname}`, import.meta.url),
      ),
      src,
    );
  }
});

test('it is the poster letter whatever the dashboard_poster switch says', () => {
  const off = send();
  assert.equal(
    send({}, 'member_update', { ...ctx, poster: true }).html,
    off.html,
  );
  assert.equal(
    [...off.html.matchAll(/class="tm-slab[ "]/g)].length,
    1,
    'one slab',
  );
  assert.doesNotMatch(off.html, /DM Serif/);
  // Mail clients cut a message off at 102 KB.
  assert.ok(Buffer.byteLength(off.html) < 90_000);
  assert.doesNotMatch(off.html, /<script|<link|@import|url\(/i);
});

test('with no name, the name and the comma before it go', () => {
  for (const name of [undefined, null, '   ']) {
    const out = send({ name });
    assert.equal(
      h1(out.html),
      'Merry Christmas.<br>Someone wants to meet you.',
    );
    assert.doesNotMatch(
      out.html.replace(/<style>[\s\S]*?<\/style>/g, ''),
      /\{/,
    );
    assert.doesNotMatch(out.text, /\{/);
  }
  const nobody = { name: null, number: 47 };
  const said = (text) => {
    const [block] = greetingBlocks(text, nobody);
    return block.kind === 'rich'
      ? block.spans.map((span) => span.text).join('')
      : block.kind === 'bullets'
        ? block.items[0].map((span) => span.text).join('')
        : block.kind === 'steps'
          ? block.items[0]
          : (block.text ?? block.label);
  };
  for (const [text, want] of [
    ['{name}, thank you.', 'Thank you.'],
    ['Hi **{name}**, thank you.', 'Hi, thank you.'],
    ['Thank you {name}!', 'Thank you!'],
    ['Thanks. {name}, you made it.', 'Thanks. You made it.'],
    ['**{name}, thanks** a lot.', 'Thanks a lot.'],
    ['Hello.\n{name}, thanks.', 'Hello.\nThanks.'],
    ['## {name}, thank you', 'Thank you'],
    ['- {name}, thanks', 'Thanks'],
    ['1. {name}, open it', 'Open it'],
  ])
    assert.equal(said(text), want, text);
  // The line keeps its kind.
  assert.deepEqual(
    greetingBlocks('## {name}, hi\n- {name}, hi\n1. {name}, hi', nobody).map(
      (b) => b.kind,
    ),
    ['heading', 'bullets', 'steps'],
  );
});

test('a name is only ever words, whatever it holds', () => {
  for (const [name, shown] of [
    ['<b>Ada</b>', '&lt;b&gt;Ada&lt;/b&gt;'],
    ['**Ada**', '**Ada**'],
    ['Ada | Co', 'Ada | Co'],
    ['{number}', '{number}'],
    ['[picture] cat', '[picture] cat'],
    ['Ada\n\n## Hi', 'Ada ## Hi'],
    ['$& $1', '$&amp; $1'],
  ]) {
    const out = send({
      name,
      text: 'Hello {name}, welcome.\n\n[card] {name} | No. {number}',
    });
    assert.ok(h1(out.html).startsWith(`Merry Christmas, ${shown}.`), name);
    assert.ok(out.html.includes(`Hello ${shown}, welcome.`), name);
    assert.equal([...out.html.matchAll(/class="tm-no/g)].length, 1, name);
    assert.ok(out.html.includes('No. 47'), name);
  }
  // "Kola Jr." doesn't end the sentence twice.
  assert.match(h1(send({ name: 'Kola Jr.' }).html), /Christmas, Kola Jr\.<br>/);
  // A long unbroken name wraps rather than widening the email.
  assert.match(
    /<h1[^>]*>/.exec(send({ name: 'a'.repeat(60) }).html)[0],
    /word-break:break-word/,
  );
});

test('Tips and hacks: a line on the slab, numbered steps, one button', () => {
  const out = send({
    template: 'tips',
    picture: 'none',
    heading: 'Three ways to get more tips',
    text: 'Small things that work.\n\n1. Put your link in your bio.\n2. Print your **QR code**, {name}.\n\n- One\n- Two',
    button: { label: 'Open your dashboard', url: '/dashboard' },
  });
  assert.match(out.html, /border-radius:50%[^>]*>2<\/div>/);
  assert.ok(out.text.includes('2. Print your QR code, Ada.'));
  assert.match(out.html, /ml=announcement_button/);
  assert.doesNotMatch(out.html, /class="tm-pic"/);
});

test('a news email and a service notice can wear a template; the footer says why each came', () => {
  assert.match(send({}, 'announcement').text, /news and announcements/);
  assert.match(send({}, 'service_notice').text, /Every account gets these/);
  assert.match(send().text, /because you have a TipMe account/);
});

test('a plain letter reads as it always did, whoever it is for', () => {
  const plain = {
    subject: 'Lower fees',
    preheader: '',
    text: 'The fee is going down.\nFrom today.\n\n[card] a | b\n\n## Not a heading',
  };
  const before = renderMail('announcement', plain, ctx);
  const now = renderMail(
    'announcement',
    { ...plain, template: 'plain', picture: 'none', name: 'Ada', number: 47 },
    ctx,
  );
  assert.equal(now.html, before.html);
  assert.equal(now.text, before.text);
  assert.ok(before.text.includes('[card] a | b'));
  assert.ok(before.text.includes('The fee is going down. From today.'));
});

test('a plain letter may greet by name too', () => {
  const plain = { subject: 'Hi', preheader: '', text: 'Hi {name}, hello.' };
  const words = (name) =>
    renderMail('member_update', { ...plain, name, number: 1 }, ctx).text;
  assert.ok(words('**Ada**').includes('Hi **Ada**, hello.'));
  assert.ok(words(undefined).includes('Hi, hello.'));
});

test('steps keep the numbers staff typed, with words between them or not', () => {
  const text =
    '1. Share\nPut it in your bio.\n\n2. Print\n\nAnywhere people look.\n\n3) Thank them\n\n25. December was good.';
  const out = send({ text: `Hello.\n\n${text}` });
  assert.deepEqual(
    [...out.html.matchAll(/border-radius:50%[^>]*>(\d+)<\/div>/g)].map(
      ([, n]) => n,
    ),
    ['1', '2', '3'],
  );
  for (const words of ['1. Share', '2. Print', '3. Thank them'])
    assert.ok(out.text.includes(words), words);
  assert.ok(out.text.includes('25. December was good.'));
});

test('stars never show in the pieces that are bold already', () => {
  const out = send({
    heading: 'Merry **Christmas**',
    text: 'Hello.\n\n## **Bold**\n\n[card] **You** | **No. 5** | **Thanks**\n\n[number] **5** | **tips**',
  });
  assert.doesNotMatch(out.html, /\*\*/);
  assert.doesNotMatch(out.text, /\*\*/);
  assert.equal(h1(out.html), 'Merry Christmas');
});

test('long words wrap inside the white cards; a short number stays on one line', () => {
  const { html } = send({ name: 'a'.repeat(60), text: 'Hi.\n\nDear {name}.' });
  assert.match(
    /<td class="tm-card"[^>]*>/.exec(html)[0],
    /word-break:break-word/,
  );
  const value = (text) => greetingBlocks(text, ada)[0].items[0].value;
  assert.equal(value('[number] 10% → 5% | fee'), '10%\u00a0→\u00a05%');
  assert.equal(value('[number] 12 in 3 days | tips'), '12 in 3 days');
});

test('the snow falls, unless the person asked for less motion', () => {
  const { html } = send();
  assert.match(
    html,
    /<picture><source media="\(prefers-reduced-motion: reduce\)" srcset="[^"]*\/email\/heart-present\.jpg"><img class="tm-pic" src="[^"]*\/email\/heart-present-snow\.gif"/,
  );
  // The other picture is still already.
  assert.equal(html.match(/<picture>/g).length, 1);
  for (const file of ['heart-present-snow.gif', 'heart-present.jpg']) {
    const at = new URL(
      `../../../apps/web/public/email/${file}`,
      import.meta.url,
    );
    assert.ok(existsSync(at), file);
    // Light enough for a phone on mobile data.
    assert.ok(statSync(at).size < 600_000, file);
  }
});

test('a text that starts with a picture has it at the top, and its first words on the slab', () => {
  const pictures = (html) =>
    [
      ...html.matchAll(/<img class="tm-pic"[^>]*src="[^"]*\/email\/([^"]*)"/g),
    ].map(([, file]) => file);
  const top = send({ picture: 'none', text: '[picture] new-year\n\nHello.' });
  assert.deepEqual(pictures(top.html), ['new-year-heart.gif']);
  assert.ok(top.html.indexOf('new-year-heart.gif') < top.html.indexOf('<h1'));
  // The same email as one with that picture chosen from the menu.
  const chosen = send({ picture: 'new-year', text: 'Hello.' });
  assert.equal(top.html, chosen.html);
  assert.equal(top.text, chosen.text);
  // One chosen from the menu stays at the top, and the text's own stays in the text.
  assert.deepEqual(
    pictures(send({ text: '[picture] new-year\n\nHello.' }).html),
    ['heart-present-snow.gif', 'new-year-heart.gif'],
  );
});

test('the New Year email has the approved pieces in the approved order', () => {
  const out = send(NEW_YEAR);
  assert.equal(out.subject, NEW_YEAR.subject);
  assert.equal(preheaderOf(out.html), NEW_YEAR.preheader);
  const order = [
    '/email/new-year-heart.png',
    '/email/new-year-heart.gif',
    'Happy New Year, Ada.<br>What should we build for you?',
    'You’re member No. 47',
    'What should we build for you in January?',
    'Press reply',
    '/email/dashboard-new.png',
    'Ready now: your new dashboard',
    'Still waiting for your first tip?',
    '/email/apps-next.png',
    'Next: TipMe for iPhone and Android',
    'Neither is out yet.',
    'Let’s talk more this year',
    'tipped well.',
    'With love,<br>',
    'Email settings',
  ];
  let at = out.html.indexOf('<body');
  for (const words of order) {
    const next = out.html.indexOf(words, at);
    assert.ok(next > at, `${words} in order`);
    at = next;
  }
  // Someone with no page has no name to show.
  assert.equal(
    h1(send({ ...NEW_YEAR, name: null }).html),
    'Happy New Year.<br>What should we build for you?',
  );
  assert.doesNotMatch(out.html + out.text, /Christmas/);
});

test('every picture on offer is there, light enough for mobile data, with a still if it moves', () => {
  for (const [key, file] of Object.entries(ANNOUNCEMENT_PICTURE_FILES)) {
    assert.equal(file.path.endsWith('.gif'), 'still' in file, key);
    for (const path of [file.path, file.still].filter(Boolean)) {
      const at = new URL(`../../../apps/web/public${path}`, import.meta.url);
      assert.ok(existsSync(at), path);
      assert.ok(statSync(at).size < 600_000, path);
    }
  }
});
