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
  ])
    assert.match(section, fact);
});

test('where the link asks first, the page says so, and where it doesn’t, it doesn’t claim to', () => {
  assert.match(
    section,
    /linkAsks \? 'If you open a TipMe referral link, TipMe asks if it can remember it\. If you say no, nothing is saved\. If you say yes, TipMe saves' : 'If you open a TipMe referral link, TipMe saves'/,
  );
  assert.match(page, /linkAsks = await getPublicRedesignOn\(\)/);
});

test('the cookie is said to hold the code, when it was first opened and a signature', () => {
  assert.match(
    section,
    /It holds the code from the link, when you first opened it, and a signature/,
  );
});

test('the IP address: never with a referral record, a counter that expires within a day, and request traces', () => {
  assert.doesNotMatch(section, /never stores your IP address/);
  assert.doesNotMatch(section, /never written to a database/);
  assert.doesNotMatch(section, /counter in memory/);
  assert.match(
    section,
    /TipMe doesn't keep your IP address with any referral record/,
  );
  assert.match(section, /rate-limit counter that expires within a day/);
  assert.match(section, /request traces/);
});

const device = section.indexOf('When device recognition is turned on');
const before = device === -1 ? '' : section.slice(0, device);

test('the flags, the sign-in cookie code and the record keeping are said outside the device paragraph', () => {
  assert.ok(device > 0, 'the device paragraph exists');
  for (const fact of [
    /Staff may see a flag/,
    /the same browser or device/,
    /share a bank account/,
    /joined a business that was already verified/,
    /flags never block anyone/,
    /one-way code of your browser's sign-in cookie/,
    /Referral records and flags have no fixed end date yet/,
  ])
    assert.match(before, fact);
});

test('device recognition is marked for when the switch is turned on, and marks expire 30 days after the first visit', () => {
  assert.match(section, /When device recognition is turned on/);
  assert.match(
    section,
    /Device marks expire 30 days after you first opened the link/,
  );
  assert.match(section, /raw signals are never stored/);
});

test('the provisional line comes last and covers the whole section', () => {
  const end = section.indexOf('</section>');
  const body = section.slice(0, end);
  assert.match(
    body,
    /Everything in this section is provisional until D-07 and a legal check\.\s*<\/p>\s*$/,
  );
  assert.equal(body.match(/[Pp]rovisional/g).length, 1);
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

test('the page names every browser signal the script reads, in plain words', () => {
  for (const signal of [
    /browser and system type/,
    /screen size and pixel density/,
    /colour depth/,
    /time zone and languages/,
    /the number of processor cores, memory size and touch points/,
    /your graphics card's name/,
    /how your browser draws a hidden test image/,
    /processes a silent test tone/,
  ])
    assert.match(section, signal);
  // Nothing is played: the tone is rendered offline.
  assert.doesNotMatch(section, /plays a test sound/);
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

test('the register matches the code: marks, codes, flags and the IP address', () => {
  const register = readFileSync(
    new URL('../../../docs/security/privacy-register.md', import.meta.url),
    'utf8',
  );
  const row = (name) =>
    register.split('\n').find((line) => line.startsWith(`| ${name}`)) ?? '';
  const marks = row('Device marks');
  // same_device compares the session hash, not marks.
  assert.doesNotMatch(marks, /same_device/);
  assert.match(marks, /`device_collision`, `mark_reused`/);
  assert.match(marks, /30 days after the first visit/);
  for (const signal of [
    'pixel ratio',
    'colour depth',
    'processor cores',
    'device memory',
    'touch points',
    'graphics card',
  ])
    assert.match(marks, new RegExp(signal));
  const codes = row('Referral codes');
  assert.match(codes, /`referral_codes`/);
  assert.match(codes, /never repeat/);
  assert.match(codes, /custom/);
  assert.match(row('Referral flags'), /`joined_business`/);
  const text = register.replace(/\s+/g, ' ');
  assert.doesNotMatch(text, /IP addresses are not stored/);
  assert.match(text, /never kept with any referral record/);
  assert.match(text, /append-only/);
  assert.match(text, /request traces/);
});
