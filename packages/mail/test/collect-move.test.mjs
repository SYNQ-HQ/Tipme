import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMail } from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// Moving an older account to You collect (board batch 50, owner 1 Jan 2027).

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const both = (type, data) =>
  [false, true].map((poster) => renderMail(type, data, { ...ctx, poster }));
const lastDay = '2027-01-15';

test('the offer says what they gain, and until when', () => {
  for (const out of both('collect_move_offer', { takingTips: true, lastDay })) {
    assert.equal(out.subject, 'Make it easier to tip you');
    assert.equal(
      preheaderOf(out.html),
      'Supporters can pay right on your page.',
    );
    assert.match(
      out.text,
      /your supporters are sent to another site to pay you/,
    );
    assert.match(out.text, /Your page, link, QR code and fee stay the same\./);
    assert.match(out.text, /You can set it up until 15 January\./);
    assert.match(out.text, /\/dashboard\/collecting/);
  }
});

test('a page nobody can tip today is not told its supporters go elsewhere', () => {
  for (const out of both('collect_move_offer', {
    takingTips: false,
    lastDay,
  })) {
    assert.equal(out.subject, 'Start taking tips on your page');
    assert.match(out.text, /nobody can tip you on your page right now/i);
    assert.doesNotMatch(out.text, /another site/);
  }
});

test('the done email gives the waits in force, and only those', () => {
  for (const out of both('collect_move_done', {
    allowanceMinor: '5000000',
    waitHours: 24,
  })) {
    assert.equal(out.subject, 'New tips are now collected by TipMe');
    assert.match(
      out.text,
      /The first ₦50,000 arrives straight away\. After that, tips arrive 24 hours after they’re received\./,
    );
    // Only accounts that never took money move, so there is no older money to speak of.
    assert.doesNotMatch(out.text, /before today/);
  }
  const words = (data) => both('collect_move_done', data)[0].text;
  assert.match(
    words({ allowanceMinor: '0', waitHours: 24 }),
    /Tips arrive 24 hours after they’re received\./,
  );
  assert.match(
    words({ allowanceMinor: '5000000', waitHours: 0 }),
    /Tips arrive straight away\./,
  );
});
