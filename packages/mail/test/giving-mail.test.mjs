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
