import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const banned = /bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i;

test('giving_route_switched: account mail from notifications, no preference', () => {
  const type = MAIL_TYPES.giving_route_switched;
  assert.ok(type, 'registered');
  assert.equal(type.category, 'account');
  assert.equal(type.sender, 'notifications');
  assert.equal(type.preference, null);
  assert.equal(
    type.schema.safeParse({
      organisationName: 'Grace Assembly',
      route: 'direct',
      extra: 1,
    }).success,
    false,
  );
  assert.equal(
    type.schema.safeParse({ organisationName: '', route: 'direct' }).success,
    false,
  );
  assert.equal(
    type.schema.safeParse({ organisationName: 'Grace Assembly', route: 'x' })
      .success,
    false,
  );
});

test('the switch email names no partner and claims nothing', () => {
  const subjects = {
    direct:
      'Grace Assembly now receives gifts into its own account with our payment partner',
    collect: 'Grace Assembly now receives gifts through TipMe',
  };
  for (const route of ['direct', 'collect']) {
    const out = renderMail(
      'giving_route_switched',
      { organisationName: 'Grace Assembly', route },
      ctx,
    );
    assert.equal(out.subject, subjects[route]);
    assert.match(out.text, /Gifts already started finish the way they began\./);
    assert.match(out.html, /\/dashboard\/giving/);
    for (const part of [out, out.snapshot])
      assert.doesNotMatch(`${part.subject} ${part.text} ${part.html}`, banned);
  }
});
