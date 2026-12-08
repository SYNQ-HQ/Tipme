import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Referral links (spec 2026-12-08, Task 10): the privacy page says what referral links and device
// recognition store, written before the switches are turned on. Plain facts: no claim of
// approval, and no provider name.
const page = readFileSync(
  new URL('../src/app/legal/privacy/page.tsx', import.meta.url),
  'utf8',
);
const words = page
  .replace(/\{' '\}/g, ' ')
  .replace(/\s+/g, ' ')
  .replace(/[’]/g, "'");
const start = words.indexOf('id="referral-links"');
const section = start === -1 ? '' : words.slice(start);

test('the privacy page has a section on referral links', () => {
  assert.match(words, /<h2 id="referral-links">Referral links<\/h2>/);
  for (const fact of [
    /a small cookie called tipme_ref/,
    /30 days/,
    /the first link you open wins/,
    /never stores your IP address/,
  ])
    assert.match(section, fact);
});

test('device recognition is marked for when the switch is turned on, and marks go after 30 days', () => {
  assert.match(section, /When device recognition is turned on/);
  assert.match(section, /deleted after 30 days/);
  assert.match(section, /raw signals are never stored/);
});

test('the referral section claims no approval and names no provider', () => {
  assert.ok(section.length > 200, 'the referral section exists');
  assert.doesNotMatch(
    section,
    /\b(approved|licensed|licence|regulated|regulator|authori[sz]ed|lawful|compliant)\b/i,
  );
  assert.doesNotMatch(section, /bachs|paystack|flutterwave|zeptomail|brevo/i);
});
