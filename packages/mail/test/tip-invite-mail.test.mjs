import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';

// Invites to get a tip (owner, 28 Dec 2026): the one email someone without an account may ask for.
const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const data = { name: 'Tola', amount: '500000', handle: 'tola' };

test('tip_invite_ready: no preference, untracked, and the drawn words', () => {
  const type = MAIL_TYPES.tip_invite_ready;
  assert.equal(type.category, 'account');
  assert.equal(type.preference, null);
  assert.equal(type.tracking, false);
  for (const poster of [false, true]) {
    const out = renderMail('tip_invite_ready', data, { ...ctx, poster });
    assert.equal(out.subject, 'Tola’s page is ready');
    for (const words of [
      'Tola is on TipMe now',
      'You said you’d like to tip them ₦5,000. You can do it from their page.',
      'Go to Tola’s page',
      'Changed your mind? You don’t need to do anything. Nothing was charged.',
      'We sent this once because you asked us to, and we’ve deleted your email from this invite.',
    ])
      assert.ok(
        out.text.replace(/\s+/g, ' ').includes(words),
        `${words}\n${out.text}`,
      );
    assert.match(
      out.html,
      /https:\/\/usetipme\.xyz\/@tola\?amount=5000&amp;ml=/,
    );
    assert.doesNotMatch(`${out.subject} ${out.text}`, /!|bachs|waiting|held/i);
  }
});

test('it takes whole naira, a short name and a username only', () => {
  for (const bad of [
    { ...data, amount: '500050' },
    { ...data, amount: '0' },
    { ...data, name: 'a'.repeat(61) },
    { ...data, handle: 'tola/../ops' },
    { ...data, email: 'ngozi@example.com' },
  ])
    assert.throws(() => renderMail('tip_invite_ready', bad, ctx));
});
