import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// "The November report is ready", to a business's accountant (board batch 49; ADR-0028).

const stop = 'https://api.usetipme.xyz/v1/mail/unsubscribe?t=x';
const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: stop };
const { sample } = MAIL_TYPES.accountant_report_ready;

test('whose report it is, a link of their own, and a way to stop', () => {
  for (const poster of [false, true]) {
    const out = renderMail('accountant_report_ready', sample, {
      ...ctx,
      poster,
    });
    assert.equal(out.subject, 'The November report is ready');
    assert.equal(preheaderOf(out.html), 'Mama Put shares it with you.');
    assert.match(
      out.text,
      /Mama Put shares its monthly TipMe report with you\./,
    );
    assert.match(out.text, new RegExp(`/report/${sample.linkId}`));
    assert.match(out.text, /We’ll send a code to this email/);
    assert.match(out.text, /Mama Put added you as their accountant/);
    assert.ok(out.text.includes(`Stop these emails: ${stop}`));
    assert.match(out.html, />Stop these emails<\/a>/);
    assert.doesNotMatch(out.html, /Email settings/);
    assert.doesNotMatch(out.text, /₦|NGN|tips:/i);
  }
});

test('the code says what it opens, never in the subject', () => {
  const out = renderMail(
    'business_accountant_code',
    { code: '482915' },
    { ...ctx, unsubscribeUrl: null },
  );
  assert.equal(out.subject, 'Your code to open the reports');
  assert.match(out.text, /482915/);
});
