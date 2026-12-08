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

test('the page says the device code also stays with sign-in sessions and the referral record, with no fixed end', () => {
  assert.match(
    section,
    /also kept with your sign-in sessions and with the referral record/,
  );
  assert.match(section, /no fixed end date yet/);
});

test('the page says a referral manager sees names and stage dates, and staff can export that list', () => {
  assert.match(
    section,
    /If the person who shared the link is a referral manager/,
  );
  assert.match(section, /your handle or business name/);
  assert.match(section, /when you reached each stage/);
  assert.match(section, /staff can export that list/);
});

test('the page names the browser signals in plain words', () => {
  for (const signal of [
    /browser and system type/,
    /screen size/,
    /time zone/,
    /languages/,
    /how your browser draws a hidden test image/,
    /plays a test sound/,
  ])
    assert.match(section, signal);
});

test('the register states the session hash purpose, retention and who sees what', () => {
  const register = readFileSync(
    new URL('../../../docs/security/privacy-register.md', import.meta.url),
    'utf8',
  ).replace(/\s+/g, ' ');
  assert.match(register, /written at each sign-in of every account/i);
  assert.match(
    register,
    /sessions are never deleted today, so kept indefinitely/,
  );
  assert.doesNotMatch(register, /removed when the session is deleted/);
  assert.match(register, /Ordinary referrer:/);
  assert.match(register, /Brand relationship manager:/);
  assert.match(register, /CSV export/);
});
