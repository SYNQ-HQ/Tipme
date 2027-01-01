import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// "Your November report is ready" (Business Pro, board batch 49).

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const { sample } = MAIL_TYPES.business_report_ready;

test('the month, how many tips, when it was busiest and the word picked most; no amount', () => {
  const type = MAIL_TYPES.business_report_ready;
  assert.equal(type.category, 'engagement');
  assert.equal(type.preference, 'business_reports');
  const out = renderMail('business_report_ready', sample, ctx);
  assert.equal(out.subject, 'Your November report is ready');
  assert.match(out.text, /Tips: 182/);
  const many = renderMail(
    'business_report_ready',
    { ...sample, tips: 1163 },
    ctx,
  );
  assert.match(many.text, /Tips: 1,163/);
  assert.match(out.text, /Busiest: Friday, 19:00 to 22:00/);
  assert.match(out.text, /Most praised for: Friendly/);
  assert.doesNotMatch(`${out.subject} ${out.text}`, /₦|NGN/);
  assert.doesNotMatch(
    `${out.subject} ${preheaderOf(out.html)}`,
    /Mama Put|182/,
  );
  assert.match(
    out.html,
    /\/dashboard\/business\?business=00000000-0000-4000-8000-000000000001[^"]*#reports/,
  );
});

test('a quiet month: fewer than 3 is said, and rows with nothing to say are left out', () => {
  const out = renderMail(
    'business_report_ready',
    { ...sample, tips: null, busiest: null, praisedFor: null },
    ctx,
  );
  assert.match(out.text, /Tips: Fewer than 3/);
  assert.doesNotMatch(out.text, /Busiest|praised/);
  // One or two never leave as a number.
  assert.throws(() =>
    renderMail('business_report_ready', { ...sample, tips: 2 }, ctx),
  );
});
