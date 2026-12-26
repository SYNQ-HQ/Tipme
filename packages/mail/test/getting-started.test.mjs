import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import {
  GETTING_STARTED_TYPES,
  MAIL_TYPES,
  renderMail,
} from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// The four automatic emails (owner-approved, 26 Dec 2026), one of them in two kinds: no page yet,
// and a page that isn't online.
const ctx = {
  webOrigin: 'https://usetipme.xyz',
  unsubscribeUrl: 'https://api.usetipme.xyz/v1/mail/unsubscribe?t=abc.def',
};
const h1 = (html) => /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)[1];
const button = (html) =>
  /<a href="([^"]*)" style="display:block[^>]*>([^<]*)<\/a>/
    .exec(html)
    .slice(1);
const send = (type, data) => renderMail(type, data, ctx);

test('each is for everyone until they turn guides and suggestions off', () => {
  assert.deepEqual(
    [...GETTING_STARTED_TYPES],
    [
      'start_finish_page',
      'start_go_online',
      'start_share_page',
      'start_first_tip_ideas',
      'start_next_tip',
    ],
  );
  for (const id of GETTING_STARTED_TYPES) {
    const type = MAIL_TYPES[id];
    assert.equal(type.category, 'engagement', id);
    // Engagement mail with no switch of its own: "Send me guides and suggestions for getting started".
    assert.equal(type.preference, null, id);
    assert.equal(type.sender, 'news', id);
    // Through the announcements' email service, never the one that sends sign-in codes.
    assert.equal(type.bulk, true, id);
    const out = send(id, type.sample);
    assert.match(
      out.text,
      /You get guides and suggestions from TipMe because/,
      id,
    );
    assert.ok(out.text.includes(ctx.unsubscribeUrl), id);
    assert.doesNotMatch(out.subject + out.text, /!|bachs/i, id);
    assert.ok(preheaderOf(out.html).length > 10, id);
  }
});

test('each has its own moving picture, with a still one for less motion, light enough for a phone', () => {
  const seen = new Set();
  for (const id of GETTING_STARTED_TYPES) {
    const { html, text } = send(id, MAIL_TYPES[id].sample);
    const [, still, src] =
      /<source media="\(prefers-reduced-motion: reduce\)" srcset="([^"]*)"><img class="tm-pic" src="([^"]*)"/.exec(
        html,
      );
    const alt = /<img class="tm-pic"[^>]*alt="([^"]*)"/.exec(html)[1];
    assert.ok(alt.length > 20 && text.includes(alt), id);
    seen.add(src);
    for (const url of [still, src]) {
      const at = new URL(
        `../../../apps/web/public${new URL(url).pathname}`,
        import.meta.url,
      );
      assert.ok(existsSync(at), url);
      assert.ok(statSync(at).size < 600_000, url);
    }
  }
  assert.equal(seen.size, GETTING_STARTED_TYPES.length);
});

test('no page yet: a free username in the subject, the card and the button', () => {
  const out = send('start_finish_page', {
    username: 'adaedits',
    bankLater: true,
  });
  assert.equal(out.subject, '@adaedits is free. Want it?');
  assert.equal(h1(out.html), 'We found you a username.');
  for (const words of ['Free right now', '@adaedits', '1. Take your username.'])
    assert.ok(out.text.includes(words), words);
  const [href, label] = button(out.html);
  assert.equal(label, 'Take @adaedits');
  const url = new URL(href.replace(/&amp;/g, '&'));
  assert.equal(url.pathname, '/sign-up');
  assert.equal(url.searchParams.get('handle'), 'adaedits');
  // A long one would not fit the button on a small phone.
  assert.equal(
    button(
      send('start_finish_page', {
        username: 'oluwadamilola_cuts',
        bankLater: true,
      }).html,
    )[1],
    'Take this username',
  );
});

test('no page yet and no good username: nothing is offered', () => {
  const out = send('start_finish_page', {
    username: null,
    bankLater: true,
  });
  assert.equal(out.subject, 'Your TipMe page is three small steps away');
  assert.ok(out.text.includes('1. Pick your username.'));
  assert.doesNotMatch(out.subject + h1(out.html), /@/);
  assert.doesNotMatch(out.text, /Free right now/);
  const [href, label] = button(out.html);
  assert.equal(label, 'Finish my page');
  assert.equal(
    new URL(href.replace(/&amp;/g, '&')).searchParams.has('handle'),
    false,
  );
});

test('no page yet: the bank account waits only where TipMe collects tips for a new page', () => {
  const later = send('start_finish_page', { username: null, bankLater: true });
  assert.match(later.text, /You can add your bank account later/);
  assert.match(later.text, /3\. Share your link\./);
  const first = send('start_finish_page', { username: null, bankLater: false });
  assert.doesNotMatch(first.text, /later/);
  assert.match(first.text, /3\. Add your bank account, then share your link\./);
});

test('a page not online, a page to share and ideas for a first tip, by name', () => {
  const online = send('start_go_online', { name: 'Ada' });
  assert.equal(
    h1(online.html),
    'Your page is ready, Ada.<br>It just isn’t online yet.',
  );
  assert.equal(button(online.html)[1], 'Put my page online');
  const share = send('start_share_page', { name: 'Ada', handle: 'ada' });
  assert.equal(h1(share.html), 'Your page is live, Ada.<br>Let’s get it seen.');
  assert.ok(share.text.includes('you can now tip me here: usetipme.xyz/@ada'));
  const ideas = send('start_first_tip_ideas', { name: 'Ada' });
  assert.equal(h1(ideas.html), 'Let’s get your first tip, Ada.');
  assert.equal(button(ideas.html)[1], 'Show my QR code');
  // It can't know that nobody visited, so it never says so.
  assert.doesNotMatch(share.text + ideas.text, /nobody|no one|visit/i);
});

test('a message to copy has the address of the site it was sent from', () => {
  const { text } = renderMail(
    'start_share_page',
    { name: 'Ada', handle: 'ada' },
    { ...ctx, webOrigin: 'https://staging.example' },
  );
  assert.ok(text.includes('tip me here: staging.example/@ada'));
});

test('after a first tip: the bank step only for someone with no bank account, and no amount', () => {
  const bank = /Add your bank account, so you can withdraw\./;
  const saved = send('start_next_tip', { name: 'Ada', bankSaved: true });
  const none = send('start_next_tip', { name: 'Ada', bankSaved: false });
  assert.doesNotMatch(saved.text, bank);
  assert.match(saved.text, /3\. Ask your regulars\./);
  assert.match(none.text, bank);
  assert.doesNotMatch(saved.text + none.text, /₦/);
});

test('a name is only words, whatever it holds, and ends a sentence once', () => {
  assert.ok(
    h1(send('start_go_online', { name: '<b>Ada</b>' }).html).includes(
      '&lt;b&gt;Ada&lt;/b&gt;',
    ),
  );
  assert.equal(
    h1(send('start_first_tip_ideas', { name: 'Kola Jr.' }).html),
    'Let’s get your first tip, Kola Jr.',
  );
});
