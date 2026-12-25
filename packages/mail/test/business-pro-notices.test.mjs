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

// Business Free's limits after Business Pro (owner, 24 Dec 2026), behind business_free_limits.
const LIMITS = { startsOn: '25 January 2027', staffLimit: 3, locationLimit: 1 };

test('with the limits on, each mail before the end says who stops taking tips, and when', () => {
  for (const id of ['business_pro_reminder', 'business_pro_renewal_failed']) {
    const out = render(id, { freeLimits: LIMITS });
    assert.match(
      out.text,
      /From 25 January 2027, only 3 staff at 1 location can take tips at The Yellow Chilli/,
    );
    assert.match(out.text, /Choose who in your dashboard before then/);
    assert.match(out.text, /[Nn]obody is removed/);
    assert.doesNotMatch(render(id).text, /can take tips/, 'off: as it was');
  }
});

test('with the limits on, the end of Business Pro no longer promises tips carry on for everyone', () => {
  const soon = render('business_pro_ended', { freeLimits: LIMITS });
  const now = render('business_pro_ended', {
    freeLimits: { ...LIMITS, startsOn: null },
  });
  for (const out of [soon, now]) {
    assert.doesNotMatch(`${out.text} ${out.html}`, /carry on as before/);
    assert.doesNotMatch(out.text, /every code still works/);
    assert.match(out.text, /Nobody is removed/);
    for (const line of [out.subject, preheaderOf(out.html)])
      assert.doesNotMatch(line, /Yellow|\d/);
  }
  assert.match(soon.text, /From 25 January 2027, only 3 staff at 1 location/);
  assert.match(
    now.text,
    /From today, only 3 staff at 1 location can take tips/,
  );
  // Off: as it was.
  assert.match(render('business_pro_ended').text, /Tips carry on as before/);
  assert.match(render('business_pro_ended').text, /every code still works/);
});

test('an owner whose Business Pro ended earlier is told the date and where to choose', () => {
  const out = renderMail(
    'business_free_limit_starting',
    { businessId: BUSINESS_ID, businessName: NAME, ...LIMITS },
    ctx,
  );
  assert.match(out.text, /From 25 January 2027, only 3 staff at 1 location/);
  assert.match(out.text, new RegExp(`business=${BUSINESS_ID}[^ ]*#plan`));
  assert.doesNotMatch(`${out.subject}${preheaderOf(out.html)}`, /Yellow|\d/);
});

test('staff hear that their tips there are paused or back, and nothing about the plan', () => {
  const place = { businessName: NAME, locationName: 'Lekki' };
  const paused = renderMail('business_tips_paused', place, ctx);
  const back = renderMail('business_tips_resumed', place, ctx);
  assert.match(paused.text, /The Yellow Chilli, Lekki are paused for now/);
  assert.match(paused.text, /still on the team/);
  assert.match(paused.text, /own TipMe page takes tips as always/);
  assert.match(back.text, /Lekki are back on/);
  for (const out of [paused, back])
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /Business Pro|Business Free|\bplan\b|renew|limit|bachs/i,
    );
});

test('staff are warned of the date before their tips pause, or told they carry on, and nothing about the plan', () => {
  const place = { businessName: NAME, locationName: 'Lekki' };
  const soon = renderMail(
    'business_tips_pausing',
    { ...place, startsOn: '25 January 2027' },
    ctx,
  );
  const off = renderMail('business_tips_not_pausing', place, ctx);
  assert.match(
    soon.text,
    /From 25 January 2027, tips to you at The Yellow Chilli, Lekki will be paused/,
  );
  assert.match(soon.text, /still on the team/);
  assert.match(soon.text, /own TipMe page takes tips as always/);
  assert.match(off.text, /won’t be paused/);
  for (const out of [soon, off]) {
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /Business Pro|Business Free|\bplan\b|renew|limit|bachs/i,
    );
    assert.doesNotMatch(`${out.subject}${preheaderOf(out.html)}`, /Yellow|\d/);
  }
});
