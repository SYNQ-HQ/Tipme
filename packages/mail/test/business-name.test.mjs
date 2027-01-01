import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// What staff decided about a business's new name, to its owners (board batch 49; ADR-0030).

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const { sample } = MAIL_TYPES.business_name_decided;

test('both answers say what happened, and the name stays inside the email', () => {
  for (const [data, subject, button, words] of [
    [
      { ...sample, bankAgain: true },
      'Your business has its new name',
      'Open your business',
      /now called Mama Put Kitchen[^]*Add your bank account again before you withdraw/,
    ],
    [
      { ...sample, newName: 'Mama Put Hilton', refusal: 'other_business' },
      'Your new business name wasn’t approved',
      'Try another name',
      /“Mama Put Hilton” wasn’t approved[^]*It looks like another business’s name\. This didn’t use one/,
    ],
  ])
    for (const poster of [false, true]) {
      const out = renderMail('business_name_decided', data, { ...ctx, poster });
      assert.equal(out.subject, subject);
      assert.doesNotMatch(out.subject + preheaderOf(out.html), /Mama/);
      assert.match(out.text, words);
      assert.ok(out.text.includes(button));
      assert.match(
        out.text,
        /\/dashboard\/business\?business=0b7e3a52-[^#]+#details/,
      );
    }
});
