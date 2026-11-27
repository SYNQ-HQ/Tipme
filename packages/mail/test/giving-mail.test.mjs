import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';

// TipMe Giving, Task 4: an organisation invites someone to help run it. The one-time code travels
// only in the link's fragment, untracked, and the stored snapshot hides it.

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const code = 'ABCDEFGHJKMNPQ23';
const link = `/dashboard/giving#join=${code}`;

test('giving_admin_invitation: account mail from notifications, no preference, untracked', () => {
  const type = MAIL_TYPES.giving_admin_invitation;
  assert.ok(type, 'registered');
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
  // A rewritten (tracked) link would carry the code through a redirect.
  assert.equal(type.tracking, false);
});

test('the invitation names the organisation and the role, links by fragment only, and names no partner or wallet', () => {
  for (const roleWords of [
    'an HQ admin',
    'a branch admin',
    'a Finance admin',
    'a Viewer',
  ]) {
    const out = renderMail(
      'giving_admin_invitation',
      { organisationName: 'Grace Assembly', roleWords, link, validDays: 7 },
      ctx,
    );
    assert.match(out.subject, /Grace Assembly/);
    assert.match(out.text, /Grace Assembly/);
    assert.ok(out.text.includes(roleWords), roleWords);
    assert.match(out.text, /This link works once, for 7 days\./);
    const href = /href="([^"]+)"/.exec(
      out.html.slice(out.html.indexOf('See the invitation') - 400),
    )?.[1];
    assert.ok(href, 'the button has a link');
    const url = new URL(href.replaceAll('&amp;', '&'));
    assert.equal(url.pathname, '/dashboard/giving');
    assert.equal(url.hash, `#join=${code}`);
    assert.equal(url.search.includes(code), false, 'never in the query');
    for (const part of [out, out.snapshot])
      assert.doesNotMatch(
        `${part.subject} ${part.text} ${part.html}`,
        /bachs|wallet/i,
      );
    // The link is personal: the stored snapshot redacts it.
    assert.ok(
      !out.snapshot.text.includes(code),
      'snapshot text hides the code',
    );
    assert.ok(
      !out.snapshot.html.includes(code),
      'snapshot html hides the code',
    );
    assert.match(out.snapshot.text, /\[personal link\]/);
  }
});

test('only a join link on /dashboard/giving and a known role are accepted', () => {
  const ok = {
    organisationName: 'Grace Assembly',
    roleWords: 'a Viewer',
    link,
    validDays: 7,
  };
  for (const bad of [
    {
      ...ok,
      link: 'https://evil.example/dashboard/giving#join=ABCDEFGHJKMNPQ23',
    },
    { ...ok, link: '/dashboard/work#join=ABCDEFGHJKMNPQ23' },
    { ...ok, link: '/dashboard/giving?join=ABCDEFGHJKMNPQ23' },
    { ...ok, link: '/dashboard/giving#join=short' },
    { ...ok, roleWords: 'the owner' },
    { ...ok, organisationName: '' },
    { ...ok, extra: 'x' },
    { ...ok, validDays: 0 },
    { ...ok, validDays: 1.5 },
  ])
    assert.throws(() => renderMail('giving_admin_invitation', bad, ctx));
});

test('the days the link works come from the data (INVITATION_DAYS), not the template', () => {
  const out = renderMail(
    'giving_admin_invitation',
    {
      organisationName: 'Grace Assembly',
      roleWords: 'a Viewer',
      link,
      validDays: 3,
    },
    ctx,
  );
  assert.match(out.text, /This link works once, for 3 days\./);
  const one = renderMail(
    'giving_admin_invitation',
    {
      organisationName: 'Grace Assembly',
      roleWords: 'a Viewer',
      link,
      validDays: 1,
    },
    ctx,
  );
  assert.match(one.text, /This link works once, for 1 day\./);
});

// Task 5: the verification outcome (spec §6.6), to the organisation's owner.
test('giving_verification_outcome: account mail from notifications, no preference', () => {
  const type = MAIL_TYPES.giving_verification_outcome;
  assert.ok(type, 'registered');
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
});

test('verified says so and links to the dashboard; more needed carries the note', () => {
  const verified = renderMail(
    'giving_verification_outcome',
    {
      organisationName: 'Grace Assembly',
      outcome: 'verified',
      staffRequest: null,
    },
    ctx,
  );
  assert.equal(verified.subject, 'Grace Assembly is verified on TipMe Giving');
  assert.match(verified.text, /Verified badge/);
  assert.match(verified.html, /https:\/\/usetipme\.xyz\/[^"]*dashboard/);
  const note = 'The certificate photo is blurred. Please send a clearer copy.';
  const more = renderMail(
    'giving_verification_outcome',
    {
      organisationName: 'Grace Assembly',
      outcome: 'more_needed',
      staffRequest: note,
    },
    ctx,
  );
  assert.equal(more.subject, 'TipMe needs a little more from Grace Assembly');
  assert.ok(more.text.includes(note));
  for (const out of [verified, more])
    assert.doesNotMatch(
      `${out.subject} ${out.text} ${out.html}`,
      /bachs|wallet|licensed|regulated|approved|insured|protected/i,
    );
});

test('more needed says what is needed; verified says nothing more', () => {
  for (const bad of [
    {
      organisationName: 'Grace Assembly',
      outcome: 'more_needed',
      staffRequest: null,
    },
    {
      organisationName: 'Grace Assembly',
      outcome: 'verified',
      staffRequest: 'x',
    },
    {
      organisationName: 'Grace Assembly',
      outcome: 'rejected',
      staffRequest: null,
    },
    { organisationName: '', outcome: 'verified', staffRequest: null },
  ])
    assert.throws(() => renderMail('giving_verification_outcome', bad, ctx));
});

// Task 12: the giver's receipt (spec §6.1, §6.6) and the organisation's first gift.
const giftId = '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90';
const giftToken = 'Zm9vYmFyYmF6cXV4cXV1eGNvcmdlZ3JhdWx0Z2FycGx5';
const receipt = {
  organisationName: 'Grace Assembly',
  branch: 'Ikeja',
  category: 'Offering',
  amount: '1000000',
  reference: 'GIFT-7K2M9Q',
  time: '2026-11-22T10:32:00.000Z',
  receiptPath: `/gift/${giftId}#t=${giftToken}`,
};

test('gift_receipt: transactional from receipts, no preference, untracked, no amount in the subject', () => {
  const type = MAIL_TYPES.gift_receipt;
  assert.ok(type, 'registered');
  assert.equal(type.category, 'transactional');
  assert.equal(type.sender, 'receipts');
  assert.equal(type.preference, null);
  assert.equal(type.tracking, false);
  const out = renderMail('gift_receipt', receipt, ctx);
  assert.equal(out.subject, 'Your gift receipt');
  assert.doesNotMatch(out.subject, /[₦\d]/);
});

test('the receipt email says who it was paid for, the reference and the facts, and names no partner or wallet', () => {
  const out = renderMail('gift_receipt', receipt, ctx);
  for (const part of [out, out.snapshot]) {
    const all = `${part.subject} ${part.text} ${part.html}`;
    assert.match(all, /Paid via TipMe for Grace Assembly/);
    assert.match(all, /GIFT-7K2M9Q/);
    assert.doesNotMatch(all, /bachs|wallet/i);
  }
  assert.match(out.text, /₦10,000/);
  assert.match(out.text, /Ikeja/);
  assert.match(out.text, /Offering/);
  // A Lagos time, as every other email prints one.
  assert.match(out.text, /22 Nov 2026, 11:32/);
  const noBranch = renderMail(
    'gift_receipt',
    { ...receipt, branch: null },
    ctx,
  );
  assert.doesNotMatch(noBranch.text, /Branch/);
});

test('the receipt link is personal: untracked, fragment token, redacted in the snapshot', () => {
  const out = renderMail('gift_receipt', receipt, ctx);
  const href = /href="([^"]+)"/.exec(
    out.html.slice(out.html.indexOf('See your receipt') - 400),
  )?.[1];
  assert.ok(href, 'the button has a link');
  const url = new URL(href.replaceAll('&amp;', '&'));
  assert.equal(url.pathname, `/gift/${giftId}`);
  assert.equal(url.hash, `#t=${giftToken}`);
  assert.equal(url.search.includes(giftToken), false, 'never in the query');
  assert.ok(!out.snapshot.text.includes(giftToken));
  assert.ok(!out.snapshot.html.includes(giftToken));
  assert.match(out.snapshot.text, /\[personal link\]/);
});

test('only a receipt path on /gift is accepted, and nothing else rides along', () => {
  for (const bad of [
    {
      ...receipt,
      receiptPath: `https://evil.example/gift/${giftId}#t=${giftToken}`,
    },
    { ...receipt, receiptPath: `/tip/${giftId}#t=${giftToken}` },
    { ...receipt, receiptPath: `/gift/${giftId}?t=${giftToken}` },
    { ...receipt, receiptPath: `/gift/${giftId}#t=short` },
    { ...receipt, amount: '100.5' },
    { ...receipt, organisationName: '' },
    { ...receipt, email: 'giver@example.com' },
    { ...receipt, giverName: 'Example Giver' },
    { ...receipt, note: 'a note' },
  ])
    assert.throws(() => renderMail('gift_receipt', bad, ctx));
});

test('giving_first_gift: account mail from notifications, names the organisation, no amount, no giver', () => {
  const type = MAIL_TYPES.giving_first_gift;
  assert.ok(type, 'registered');
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
  const out = renderMail(
    'giving_first_gift',
    { organisationName: 'Grace Assembly' },
    ctx,
  );
  for (const part of [out, out.snapshot]) {
    const all = `${part.subject} ${part.text} ${part.html}`;
    assert.match(all, /Grace Assembly/);
    assert.doesNotMatch(all, /bachs|wallet|₦/i);
  }
  assert.throws(() =>
    renderMail(
      'giving_first_gift',
      { organisationName: 'Grace Assembly', amount: '1000' },
      ctx,
    ),
  );
});

// TipMe Giving, Task 13 (spec §7.1): Giving Pro's notices and receipt, to the organisation's owner.
const ORG_ID = '0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90';
const GIVING_PRO = {
  giving_pro_reminder: {
    organisationName: 'Grace Assembly',
    organisationId: ORG_ID,
    daysLeft: 7,
    endDate: '9 December 2026',
    graceEndDate: '23 December 2026',
    priceMinor: '700000',
  },
  giving_pro_grace_started: {
    organisationName: 'Grace Assembly',
    organisationId: ORG_ID,
    graceEndDate: '23 December 2026',
  },
  giving_pro_ended: {
    organisationName: 'Grace Assembly',
    organisationId: ORG_ID,
  },
  giving_pro_receipt: {
    organisationName: 'Grace Assembly',
    organisationId: ORG_ID,
    amountMinor: '700000',
    paidBy: 'card',
    startDate: '9 November 2026',
    endDate: '9 December 2026',
    purchaseRef: 'abcdef12',
  },
};

test('Giving Pro mails: account mail to the owner, the plan link, no partner name or approval words', () => {
  for (const [id, data] of Object.entries(GIVING_PRO)) {
    const type = MAIL_TYPES[id];
    assert.ok(type, `${id} registered`);
    assert.equal(type.category, 'account');
    assert.equal(type.sender, 'notifications');
    assert.equal(type.preference, null);
    const out = renderMail(id, data, ctx);
    for (const part of [out, out.snapshot]) {
      const all = `${part.subject} ${part.text} ${part.html}`;
      assert.match(all, /Grace Assembly/, id);
      assert.match(all, /Giving Pro/, id);
      assert.doesNotMatch(
        all,
        /bachs|wallet|licensed|regulated|approved|insured|protected/i,
        id,
      );
    }
    assert.doesNotMatch(out.subject, /₦/, `${id}: no amount in the subject`);
    assert.ok(
      out.html.includes(`/dashboard/giving?org=${ORG_ID}`),
      `${id} links to the organisation`,
    );
    assert.throws(() => renderMail(id, { ...data, extra: 1 }, ctx), id);
  }
});

test('the Giving Pro reminder says when it ends, the grace, and the price in naira', () => {
  const week = renderMail(
    'giving_pro_reminder',
    GIVING_PRO.giving_pro_reminder,
    ctx,
  );
  assert.match(week.text, /9 December 2026/);
  assert.match(week.text, /23 December 2026/);
  assert.match(week.text, /₦7,000/);
  assert.match(week.text, /our payment partner/);
  const day = renderMail(
    'giving_pro_reminder',
    { ...GIVING_PRO.giving_pro_reminder, daysLeft: 1, priceMinor: undefined },
    ctx,
  );
  assert.match(day.subject, /tomorrow/);
  assert.doesNotMatch(day.text, /₦/);
  assert.throws(() =>
    renderMail(
      'giving_pro_reminder',
      { ...GIVING_PRO.giving_pro_reminder, daysLeft: 3 },
      ctx,
    ),
  );
});

// TipMe Giving, Task 15: the weekly summary (Pro, optional), to the owner only.
const WEEKLY = {
  organisationName: 'Grace Assembly',
  organisationId: ORG_ID,
  isoWeek: '2026-W47',
  totalMinor: '2000000',
  giftCount: 3,
  topCategory: 'Offering',
};

test('giving_weekly_summary: the week, total, count and top category; never a giver', () => {
  const type = MAIL_TYPES.giving_weekly_summary;
  assert.ok(type, 'registered');
  assert.equal(type.sender, 'reports');
  // The organisation's own switch (weekly summary in its settings) turns it off, not a profile one.
  assert.equal(type.preference, null);
  const out = renderMail('giving_weekly_summary', WEEKLY, ctx);
  assert.match(out.subject, /Grace Assembly/);
  assert.doesNotMatch(out.subject, /₦/, 'no amount in the subject');
  assert.match(out.text, /16 November to 22 November/);
  assert.match(out.text, /₦20,000/);
  assert.match(out.text, /3 gifts/);
  assert.match(out.text, /Offering/);
  assert.ok(out.html.includes(`/dashboard/giving?org=${ORG_ID}`));
  const all = `${out.subject} ${out.text} ${out.html}`;
  assert.doesNotMatch(
    all,
    /bachs|wallet|licensed|regulated|approved|insured|protected|Paid via TipMe/i,
  );
  const one = renderMail(
    'giving_weekly_summary',
    { ...WEEKLY, giftCount: 1, totalMinor: '500000', topCategory: null },
    ctx,
  );
  assert.match(one.text, /1 gift\b/);
  assert.doesNotMatch(one.text, /null|undefined/);
  // A giver's name or email has no field to travel in.
  assert.throws(() =>
    renderMail('giving_weekly_summary', { ...WEEKLY, giverName: 'X' }, ctx),
  );
  assert.throws(() =>
    renderMail('giving_weekly_summary', { ...WEEKLY, giftCount: 0 }, ctx),
  );
});
