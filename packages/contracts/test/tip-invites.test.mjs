import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FEATURE_SWITCH_CATALOGUE,
  FEATURE_SWITCHES,
  TIP_INVITE_NAME_MAX,
  TIP_INVITE_NOTICE,
  isTipInviteCode,
  notificationKindIsTipInvite,
  shortInviteName,
  tipInviteCreateSchema,
  tipInviteEmailSchema,
  tipInviteMessage,
  tipInviteName,
} from '../dist/index.js';

test('the switch is off by default and moves no money', () => {
  assert.ok(FEATURE_SWITCHES.includes('tip_invites'));
  const entry = FEATURE_SWITCH_CATALOGUE.tip_invites;
  assert.equal(entry.default, false);
  assert.equal(entry.money, false);
  assert.equal(entry.env, null);
});

test('a name is cleaned: control and invisible characters go, spaces close up', () => {
  assert.equal(tipInviteName('  Mama\u0000 \n Sade\u200b '), 'Mama Sade');
  assert.equal(tipInviteName('Tọ́lá'), 'Tọ́lá');
  assert.equal(tipInviteName('D’Banj 2'), 'D’Banj 2');
});

test('a name with a link, an email or a phone number is refused, and so is an empty or long one', () => {
  for (const bad of [
    '',
    ' \u200b ',
    'www.free-money.example',
    'paypal.me/tola',
    'pay\u00adpal.me',
    'https://x.co',
    'tola@example.com',
    'Tola 0803 123 4567',
    '+234-803-123-4567',
    'a'.repeat(TIP_INVITE_NAME_MAX + 1),
  ])
    assert.equal(tipInviteName(bad), null, JSON.stringify(bad));
  assert.equal(
    tipInviteName('😀'.repeat(TIP_INVITE_NAME_MAX)),
    '😀'.repeat(TIP_INVITE_NAME_MAX),
  );
});

test('making one takes a name, an amount in kobo as whole naira, and at most a supporter name', () => {
  const good = { recipientName: 'Tola', amountMinor: '500000' };
  assert.deepEqual(tipInviteCreateSchema.parse(good), good);
  assert.deepEqual(
    tipInviteCreateSchema.parse({ ...good, supporterName: ' Ngozi ' }),
    { ...good, supporterName: 'Ngozi' },
  );
  for (const bad of [
    { ...good, amountMinor: 500000 },
    { ...good, amountMinor: '5000.50' },
    { ...good, amountMinor: '-5000' },
    // Kobo: the tip page starts on whole naira only.
    { ...good, amountMinor: '500050' },
    { ...good, amountMinor: '0' },
    { ...good, amountMinor: '100000000000' },
    { ...good, message: 'hello' },
    { ...good, recipientName: 'x.example.com' },
    { amountMinor: '500000' },
  ])
    assert.equal(
      tipInviteCreateSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
});

test('a code is exactly 128 random bits in base64url', () => {
  assert.ok(isTipInviteCode('AAAAAAAAAAAAAAAAAAAAAA'));
  for (const bad of [
    '7f3a9c21',
    'A'.repeat(23),
    'AAAAAAAAAAAAAAAAAAAAA/',
    null,
  ])
    assert.equal(isTipInviteCode(bad), false);
});

test('the email is checked and nothing else is taken with it', () => {
  assert.equal(
    tipInviteEmailSchema.parse({ email: ' Ngozi@Example.com ' }).email,
    'ngozi@example.com',
  );
  assert.equal(
    tipInviteEmailSchema.safeParse({ email: 'ngozi@' }).success,
    false,
  );
  assert.equal(
    tipInviteEmailSchema.safeParse({ email: 'a@example.com', news: true })
      .success,
    false,
  );
});

test('the words: plain, never that money is waiting, no exclamation marks', () => {
  assert.equal(shortInviteName('Mama Sade'), 'Mama Sade');
  assert.equal(
    shortInviteName('Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi'),
    'Oluwadamilola',
  );
  // One very long word has no shorter form that is still their name.
  assert.equal(shortInviteName('a'.repeat(60)), `${'a'.repeat(23)}…`);
  assert.equal(
    tipInviteMessage({ recipientName: 'Tola', amount: '₦5,000' }),
    'Hi Tola, I’d like to tip you ₦5,000 on TipMe. Make your page here and I’ll send it: ',
  );
  assert.equal(TIP_INVITE_NOTICE.title('Tola'), 'Tola’s page is ready');
  const all = [
    TIP_INVITE_NOTICE.title('Tola'),
    TIP_INVITE_NOTICE.body('₦5,000'),
  ].join(' ');
  assert.doesNotMatch(all, /!|waiting|held|bachs/i);
  assert.ok(notificationKindIsTipInvite('tip_invite_ready'));
});
