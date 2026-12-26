import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GETTING_STARTED_TYPES,
  MAIL_TYPES,
  renderMail,
} from '../dist/index.js';
import { CASE_CONTEXTS, mailCases } from './fixtures/mail-cases.mjs';
import { preheaderOf } from './preheader.mjs';

// Today's emails, frozen as hashes before the poster letter (scripts/classic-hashes.mjs).
const CLASSIC = JSON.parse(
  readFileSync(
    new URL('./fixtures/classic-hashes.json', import.meta.url),
    'utf8',
  ),
);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const hashOf = (r) =>
  sha(
    JSON.stringify([
      r.subject,
      r.html,
      r.text,
      r.snapshot?.html ?? null,
      r.snapshot?.text ?? null,
    ]),
  );
const on = (ctx) => ({ ...ctx, poster: true });
/** The words a reader sees, one entry per text run (head, styles and preview line left out). */
const runs = (html) =>
  html
    .replace(/<head>[\s\S]*?<\/head>/, '')
    .replace(/<div data-preheader[\s\S]*?<\/div>/, '')
    .split(/<[^>]+>/)
    .map((run) =>
      run
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);

test('with the switch off, every email is today’s, byte for byte', () => {
  let n = 0;
  for (const { key, id, data } of mailCases())
    for (const [name, ctx] of Object.entries(CASE_CONTEXTS)) {
      const want = CLASSIC[`${key}@${name}`];
      assert.ok(want, `${key}@${name} frozen`);
      assert.equal(hashOf(renderMail(id, data, ctx)), want, `${key}@${name}`);
      assert.equal(
        hashOf(renderMail(id, data, { ...ctx, poster: false })),
        want,
        `${key}@${name} poster:false`,
      );
      n += 1;
    }
  assert.equal(n, Object.keys(CLASSIC).length);
  // Every type is covered.
  const ids = new Set(mailCases().map((c) => c.id));
  assert.deepEqual([...ids].sort(), Object.keys(MAIL_TYPES).sort());
});

test('with the switch on, subject, plain text and preview line are today’s; the html is the poster letter', () => {
  for (const { key, id, data } of mailCases()) {
    // Designed emails are the poster letter either way, with a picture (getting-started.test.mjs).
    if (GETTING_STARTED_TYPES.includes(id)) continue;
    for (const ctx of Object.values(CASE_CONTEXTS)) {
      const old = renderMail(id, data, ctx);
      const now = renderMail(id, data, on(ctx));
      assert.equal(now.subject, old.subject, key);
      assert.equal(now.text, old.text, key);
      assert.equal(preheaderOf(now.html), preheaderOf(old.html), key);
      assert.equal(now.snapshot?.text, old.snapshot?.text, key);
      assert.notEqual(now.html, old.html, key);
      // Every slab is purple or black, and there is exactly one.
      const slabs = [
        ...now.html.matchAll(/class="tm-slab[^"]*" bgcolor="(#[0-9A-F]{6})"/g),
      ];
      assert.equal(slabs.length, 1, `${key} one slab`);
      assert.ok(['#7A32F9', '#0B0B0B'].includes(slabs[0][1]), key);
      // Headings are sans, never DM Serif.
      assert.doesNotMatch(/<h1[^>]*>/.exec(now.html)[0], /Serif/, key);
      // Still email-safe: no script, nothing loaded but the logo, under 90 KB.
      assert.doesNotMatch(now.html, /<script|<link|@import|url\(/i, key);
      for (const [, src] of now.html.matchAll(/src="([^"]*)"/g))
        assert.match(
          src,
          /^https:\/\/usetipme\.xyz\/email\/tipme-logo-2026-(light|dark)-2x\.png$/,
          key,
        );
      assert.ok(Buffer.byteLength(now.html) < 90_000, key);
      // Every link in the html is still in the text.
      for (const [, href] of now.html.matchAll(/href="([^"]*)"/g)) {
        const url = href.replace(/&amp;/g, '&');
        if (url.startsWith('mailto:')) continue;
        assert.ok(now.text.includes(url), `${key} ${url}`);
      }
      // No words lost: every run of text today's html shows is in the new one.
      const is = runs(now.html).join(' ');
      for (const run of runs(old.html))
        assert.ok(is.includes(run), `${key} lost: ${run}`);
    }
  }
});

/** The slab's colour for a type's sample. */
const toneOf = (id, data = MAIL_TYPES[id].sample) =>
  /class="tm-slab[^"]*" bgcolor="(#[0-9A-F]{6})"/.exec(
    renderMail(id, data, on(CASE_CONTEXTS.plain)).html,
  )[1] === '#7A32F9'
    ? 'purple'
    : 'ink';

test('every security email has a black slab, except the code emails the board draws purple', () => {
  for (const [id, type] of Object.entries(MAIL_TYPES)) {
    if (type.category !== 'security') continue;
    const code = /_code$/.test(id);
    assert.equal(toneOf(id), code ? 'purple' : 'ink', id);
  }
});

test('good news is purple; failures and business emails are black', () => {
  for (const id of [
    'tip_received',
    'weekly_report',
    'monthly_recap',
    'withdrawal_paid',
    'collect_verified',
    'giving_withdrawal_paid',
    'welcome',
    'milestone',
  ])
    assert.equal(toneOf(id), 'purple', id);
  for (const id of [
    'withdrawal_failed',
    'giving_withdrawal_failed',
    'pro_renewal_failed',
    'payout_bank_rejected',
    'business_invitation',
    'share_proposed',
    'giving_admin_invitation',
    'dispute_hold',
    'tip_reversed',
    'page_paused',
  ])
    assert.equal(toneOf(id), 'ink', id);
  // A business's paid withdrawal is a business email.
  assert.equal(
    toneOf('withdrawal_paid', {
      amountMinor: '250000',
      businessName: 'The Yellow Chilli',
    }),
    'ink',
  );
});

const slabOf = (html) => /<td class="tm-slab[\s\S]*?<\/td><\/tr>/.exec(html)[0];
const cardOf = (html) =>
  /<td class="tm-card"[\s\S]*<\/table><\/td><\/tr><\/table><\/td><\/tr>/.exec(
    html,
  )?.[0] ?? '';

test('M2: the code sits on the slab in six cells, copying as one string, with the line under it', () => {
  const out = renderMail(
    'sign_in_code',
    { code: '482915' },
    on(CASE_CONTEXTS.plain),
  );
  const slab = slabOf(out.html);
  assert.match(slab, /Your sign-in code/);
  const code = /<!--code-->([\s\S]*?)<!--\/code-->/.exec(slab)[1];
  assert.equal(code.replace(/<[^>]+>/g, ''), '482915');
  assert.ok(
    slab.indexOf('<!--code-->') < slab.indexOf('Type it on TipMe to sign in.'),
  );
  assert.match(cardOf(out.html), /Never share it/);
  assert.doesNotMatch(out.html, /Email settings/);
});

test('M1, M4, M6: amounts are giant on the slab; the week and the outcome are its line', () => {
  const tip = renderMail(
    'tip_received',
    MAIL_TYPES.tip_received.sample,
    on(CASE_CONTEXTS.settings),
  );
  assert.match(slabOf(tip.html), /class="tm-amount"[^>]*>₦4,500</);
  assert.match(
    slabOf(tip.html),
    /From Tobi\. Confirmed by our payment partner\./,
  );
  assert.match(cardOf(tip.html), /Tobi left you a note\./);
  const week = renderMail(
    'weekly_report',
    { isoWeek: '2026-W50', totalNetMinor: '1250000', tipCount: 4 },
    on(CASE_CONTEXTS.settings),
  );
  assert.match(slabOf(week.html), /class="tm-amount"[^>]*>₦12,500</);
  assert.match(slabOf(week.html), /7 December to 13 December\./);
  // Stats are stamps: black then white.
  assert.match(
    cardOf(week.html),
    /class="tm-stamp tm-edge" bgcolor="#0B0B0B"[\s\S]*class="tm-stamp" bgcolor="#FFFFFF"/,
  );
  const paid = renderMail(
    'withdrawal_paid',
    { amountMinor: '250000' },
    on(CASE_CONTEXTS.plain),
  );
  assert.match(slabOf(paid.html), /class="tm-amount"[^>]*>₦2,500</);
  assert.equal(cardOf(paid.html), '', 'no empty card');
  const failed = renderMail(
    'withdrawal_failed',
    { amountMinor: '250000' },
    on(CASE_CONTEXTS.plain),
  );
  assert.match(
    slabOf(failed.html),
    /bgcolor="#0B0B0B"[\s\S]*₦2,500[\s\S]*The money is back in your balance/,
  );
  assert.match(cardOf(failed.html), /Go to your dashboard/);
});

test('M3 and M5: the safety tag and the business name sit on the black slab', () => {
  const bank = renderMail(
    'payout_destination_changed',
    MAIL_TYPES.payout_destination_changed.sample,
    on(CASE_CONTEXTS.plain),
  );
  assert.match(
    slabOf(bank.html),
    /Your account’s safety[\s\S]*Your bank account changed[\s\S]*Your next withdrawal goes to the new account/,
  );
  assert.match(cardOf(bank.html), /line-through[\s\S]*Wasn’t you\?/);
  const invite = renderMail(
    'business_invitation',
    MAIL_TYPES.business_invitation.sample,
    on(CASE_CONTEXTS.plain),
  );
  assert.match(
    slabOf(invite.html),
    /class="tm-tag"[^>]*>The Yellow Chilli<\/p>/,
  );
  // The invitation's words stay in the card (board M5).
  assert.match(cardOf(invite.html), /would like to list you on its TipMe page/);
});

test('M0: the key is a pill, cream in dark mode; paper and card turn night; phones shrink the slab', () => {
  const out = renderMail(
    'collect_verified',
    { firstName: 'Ada' },
    on(CASE_CONTEXTS.plain),
  );
  assert.match(
    out.html,
    /class="tm-key" bgcolor="#000000"[^>]*border-radius:999px/,
  );
  const dark = /@media \(prefers-color-scheme: dark\)\{([^\n]*)\}/.exec(
    out.html,
  )[1];
  assert.match(
    dark,
    /\.tm-key\{background:#F3F2EE!important\}\.tm-key a\{color:#141210!important\}/,
  );
  assert.match(dark, /\.tm-paper\{background:#141210!important\}/);
  assert.match(dark, /\.tm-card\{background:#1E1C19!important/);
  const phone = /@media \(max-width:480px\)\{([^\n]*)\}/.exec(out.html)[1];
  assert.match(phone, /\.tm-slab-h\{font-size:30px!important\}/);
  assert.match(phone, /\.tm-amount\{font-size:60px!important/);
  // Outlook's own dark-mode copies stay.
  assert.match(
    out.html,
    /\[data-ogsc\] \.tm-logo-light\{display:none!important\}/,
  );
  // Smallest text 13px.
  for (const [, px] of out.html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g))
    assert.ok(Number(px) >= 13 || Number(px) === 1, `font-size ${px}`);
});

test('the snapshot of a poster email still redacts personal links', () => {
  const out = renderMail(
    'business_invitation',
    MAIL_TYPES.business_invitation.sample,
    on(CASE_CONTEXTS.plain),
  );
  assert.match(out.snapshot.html, /\[personal link\]/);
  assert.doesNotMatch(out.snapshot.html, /SAMPLEC2DEFGHJKM/);
});
