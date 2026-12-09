import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const TOKEN = 'sample-token-sample-token-sample-token-0004';
const confirm = (paymentSetup) =>
  renderMail(
    'account_reset_confirm',
    { token: TOKEN, handle: 'sample_handle', paymentSetup },
    ctx,
  );
const done = () =>
  renderMail('account_reset_done', { handle: 'sample_handle' }, ctx);

/** The text between two headings, so a line is tested under the list it belongs to. */
const section = (text, from, to) =>
  text.slice(text.indexOf(from), text.indexOf(to));

test('both emails are security mail, and only the confirm one is waited on', () => {
  for (const id of ['account_reset_confirm', 'account_reset_done']) {
    assert.equal(MAIL_TYPES[id].category, 'security', id);
    assert.equal(MAIL_TYPES[id].sender, 'security', id);
    assert.equal(MAIL_TYPES[id].preference, null, id);
    assert.equal(MAIL_TYPES[id].tracking, false, id);
  }
  assert.equal(MAIL_TYPES.account_reset_confirm.waiting, true);
  assert.equal(MAIL_TYPES.account_reset_done.waiting, false);
});

test('clear lists the bank details and partner link under what is cleared', () => {
  const { text } = confirm('clear');
  const clears = section(text, 'This will clear', 'This keeps');
  const keeps = text.slice(text.indexOf('This keeps'));
  assert.match(
    clears,
    /your bank details and your link to our payment partner/,
  );
  assert.doesNotMatch(keeps, /bank details/);
  assert.doesNotMatch(text, /because money has already been paid/);
});

test('keep lists the bank details under what is kept, and not the clear line', () => {
  const { text } = confirm('keep');
  const clears = section(text, 'This will clear', 'This keeps');
  const keeps = text.slice(text.indexOf('This keeps'));
  assert.match(
    keeps,
    /because money has already been paid through them\. You can change your bank details as usual from your settings\./,
  );
  assert.doesNotMatch(clears, /bank details|payment partner/);
  assert.doesNotMatch(text, /your link to our payment partner/);
});

test('the confirm email carries the spec copy', () => {
  for (const paymentSetup of ['clear', 'keep']) {
    const out = confirm(paymentSetup);
    assert.equal(out.subject, 'Confirm resetting your TipMe page');
    for (const part of [out.text, out.html]) {
      assert.match(part, /@sample_handle/);
      assert.match(part, /Review and confirm/);
      assert.match(part, /The link works for 24 hours/);
    }
    assert.match(out.text, /Nothing changes until you confirm\./);
    assert.match(out.text, /This can't be undone\./);
    assert.match(out.text, /gone for good/);
    assert.match(out.text, /your username @sample_handle \(you can change it/);
    assert.match(
      out.text,
      new RegExp(
        `https://usetipme\\.xyz/account/reset\\?ml=account_reset#r=${TOKEN}`,
      ),
    );
  }
});

test('the redacted render shows [personal link] and holds no token', () => {
  const out = MAIL_TYPES.account_reset_confirm.render(
    { token: TOKEN, handle: 'sample_handle', paymentSetup: 'clear' },
    { ...ctx, redact: true },
  );
  assert.match(out.text, /\[personal link\]/);
  for (const part of [out.subject, out.text, out.html])
    assert.ok(!part.includes(TOKEN));
});

test('the done email says the page is ready to set up, and asks about a stranger', () => {
  const out = done();
  assert.equal(out.subject, 'Your TipMe page was reset');
  for (const part of [out.text, out.html]) {
    assert.match(part, /Set up your page/);
    assert.match(part, /Didn(’|'|&#39;|&#x27;)t do this\?/);
  }
  assert.match(
    out.text,
    /Your page @sample_handle is ready to set up again\. Until you finish, it shows as not set up yet\. Your tips, withdrawals and statements are all still there\./,
  );
  assert.match(out.text, /Reply to this email straight away\./);
  assert.match(
    out.text,
    /https:\/\/usetipme\.xyz\/dashboard\?ml=account_reset_setup/,
  );
  assert.doesNotMatch(out.text, /can't receive|cannot receive/i);
});

test('no render names the partner or claims licence, regulation or approval', () => {
  const renders = [confirm('clear'), confirm('keep'), done()];
  for (const out of renders)
    for (const part of [out.subject, out.text, out.html])
      assert.doesNotMatch(part, /bachs|licen[sc]ed|regulated|approved/i);
});

test('data with an extra key, or a bad payment setup, is refused', () => {
  assert.throws(() =>
    renderMail(
      'account_reset_confirm',
      { token: TOKEN, handle: 'a', paymentSetup: 'clear', extra: 1 },
      ctx,
    ),
  );
  assert.throws(() =>
    renderMail(
      'account_reset_confirm',
      { token: TOKEN, handle: 'a', paymentSetup: 'both' },
      ctx,
    ),
  );
  assert.throws(() =>
    renderMail('account_reset_done', { handle: 'a', extra: 1 }, ctx),
  );
});
