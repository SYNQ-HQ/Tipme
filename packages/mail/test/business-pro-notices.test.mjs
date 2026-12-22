import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';
import { preheaderOf } from './preheader.mjs';

// Business Pro, plan Task B4: account mail to a business's owners. The business's name and any amount
// stay inside the email, never in a subject or preview line, and the partner is never named.
const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const BUSINESS_ID = '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90';
const NAME = 'The Yellow Chilli';
const DATA = {
  business_pro_receipt: {
    businessId: BUSINESS_ID,
    businessName: NAME,
    amountMinor: '500000',
    paidBy: 'card',
    startsOn: '22 December 2026',
    endsOn: '22 January 2027',
    purchaseRef: 'c0de1234',
  },
  business_pro_reminder: {
    businessId: BUSINESS_ID,
    businessName: NAME,
    endsOn: '22 January 2027',
    graceEndsOn: '25 January 2027',
    priceMinor: '500000',
  },
  business_pro_renewal_failed: {
    businessId: BUSINESS_ID,
    businessName: NAME,
    endsOn: '22 January 2027',
    graceEndsOn: '25 January 2027',
  },
  business_pro_ended: {
    businessId: BUSINESS_ID,
    businessName: NAME,
    staff: 8,
    locations: 2,
    staffLimit: 3,
    locationLimit: 1,
  },
  business_pro_price_notice: {
    businessId: BUSINESS_ID,
    businessName: NAME,
    fromMinor: '500000',
    toMinor: '650000',
    renewsOn: '21 January 2027',
  },
};
const render = (id, more = {}) => renderMail(id, { ...DATA[id], ...more }, ctx);

for (const id of Object.keys(DATA))
  test(`${id} is account mail with nothing private in its subject or preview`, () => {
    const type = MAIL_TYPES[id];
    assert.ok(type);
    assert.equal(type.category, 'account');
    assert.equal(type.preference, null);
    const out = render(id);
    for (const line of [out.subject, preheaderOf(out.html)]) {
      assert.ok(line.length > 5);
      assert.doesNotMatch(line, /Yellow|Chilli|₦|NGN|\d/);
    }
    // Inside, the owner can tell which business it is about, and gets to its plan.
    assert.match(out.text, /The Yellow Chilli/);
    assert.match(
      out.text,
      new RegExp(`/dashboard/business\\?business=${BUSINESS_ID}[^ ]*#plan`),
    );
    for (const part of [out.subject, out.text, out.html])
      assert.doesNotMatch(part, /bachs/i);
  });

test('the receipt says what was paid, for how long, and that our payment partner took it', () => {
  const out = render('business_pro_receipt');
  assert.match(out.text, /₦5,000/);
  assert.match(out.text, /22 December 2026 to 22 January 2027/);
  assert.match(out.text, /c0de1234/);
  assert.match(out.text, /Paid through our payment partner\./);
  assert.match(out.text, /doesn’t renew by itself/);
  const renewed = render('business_pro_receipt', { paidBy: 'saved_card' });
  assert.match(renewed.text, /Paid through our payment partner\./);
  assert.match(renewed.text, /[Tt]urn off auto-renew/);
  assert.doesNotMatch(renewed.text, /doesn’t renew by itself/);
});

test('the reminder gives the date, the price and what happens otherwise', () => {
  const out = render('business_pro_reminder');
  assert.match(out.text, /22 January 2027/);
  assert.match(out.text, /25 January 2027/);
  assert.match(out.text, /₦5,000/);
  // No price set: the price line is left out, never a made-up one.
  const { priceMinor, ...rest } = DATA.business_pro_reminder;
  assert.ok(priceMinor);
  assert.doesNotMatch(renderMail('business_pro_reminder', rest, ctx).text, /₦/);
});

test('a refused renewal says it isn’t tried again and when Business Pro ends', () => {
  const out = render('business_pro_renewal_failed');
  assert.match(out.text, /didn’t go through/);
  assert.match(out.text, /won’t try the card again/);
  assert.match(out.text, /25 January 2027/);
});

test('the end of Business Pro says everyone stays, and counts only what is over Free', () => {
  const both = render('business_pro_ended').text;
  assert.match(both, /8 staff and 2 locations/);
  assert.match(both, /[Nn]obody is removed/);
  assert.match(both, /3 staff and 1 location/);
  const within = render('business_pro_ended', { staff: 2, locations: 1 }).text;
  assert.match(within, /[Nn]othing is deleted/);
  assert.doesNotMatch(within, /has 2 staff/);
});

test('the price notice gives the old price, the new one and when it starts', () => {
  const out = render('business_pro_price_notice');
  assert.match(out.text, /₦5,000/);
  assert.match(out.text, /₦6,500/);
  assert.match(out.text, /21 January 2027/);
});
