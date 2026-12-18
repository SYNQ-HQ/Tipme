import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_TYPES, renderMail } from '../dist/index.js';

// Referral notifications, Task 3: the BRM made and ended emails (account mail, always sent) and
// the daily summary (engagement mail with its own switch). No names for ordinary referrers, no
// amounts, emails or flags anywhere.

const ctx = { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null };
const IDS = ['referral_brm_made', 'referral_brm_ended', 'referral_summary'];
const counts = (signedUp, pageLive, qualified) => ({
  signedUp,
  pageLive,
  qualified,
});
const summary = (extra = {}) => ({
  day: '2026-12-10',
  today: counts(2, 1, 0),
  totals: counts(14, 9, 4),
  ...extra,
});
const person = (name, kind = 'person', stages = ['signed_up']) => ({
  name,
  kind,
  stages,
});
// Task 1's word rule.
const FORBIDDEN =
  /reward|commission|payout|bonus|earn|paid|money|₦|naira|bachs|paystack|flutterwave|flag|exclud/i;

test('the BRM emails are account mail nobody can turn off; the summary is engagement mail with its own switch', () => {
  for (const id of ['referral_brm_made', 'referral_brm_ended']) {
    assert.equal(MAIL_TYPES[id].category, 'account', id);
    assert.equal(MAIL_TYPES[id].preference, null, id);
    assert.equal(MAIL_TYPES[id].sender, 'notifications', id);
  }
  const daily = MAIL_TYPES.referral_summary;
  assert.equal(daily.category, 'engagement');
  assert.equal(daily.preference, 'referral_summary');
  assert.equal(daily.sender, 'notifications');
});

test('the made email gives the link and a way to Referrals', () => {
  const out = renderMail(
    'referral_brm_made',
    { firstName: 'Ada', code: 'ADA2345', startsOn: null },
    ctx,
  );
  assert.ok(out.text.includes('Your link: https://usetipme.xyz/r/ADA2345'));
  assert.ok(
    out.text.includes(
      'https://usetipme.xyz/dashboard/referrals?ml=referral_brm_made',
    ),
  );
  assert.ok(out.text.includes('See your referrals'));
  // The link is plain text: it carries no click tracking of its own.
  assert.ok(!out.text.includes('/r/ADA2345?'));

  const none = renderMail(
    'referral_brm_made',
    { firstName: 'Ada', code: null, startsOn: null },
    ctx,
  );
  assert.ok(!none.text.includes('/r/'));
  assert.ok(!none.html.includes('/r/'));

  const later = renderMail(
    'referral_brm_made',
    { firstName: 'Ada', code: 'ADA2345', startsOn: '2026-12-15' },
    ctx,
  );
  assert.match(later.text, /From 15 Dec/);
});

test('the ended email says has ended, or ends on the date', () => {
  const done = renderMail(
    'referral_brm_ended',
    { firstName: 'Ada', endsOn: '2026-12-15', ended: true },
    ctx,
  );
  assert.match(done.subject, /has ended/);
  assert.ok(!done.subject.includes('15 Dec'));
  const soon = renderMail(
    'referral_brm_ended',
    { firstName: 'Ada', endsOn: '2026-12-15', ended: false },
    ctx,
  );
  assert.match(soon.subject, /ends on 15 Dec/);
  assert.match(soon.text, /ends on 15 Dec/);
  for (const out of [done, soon])
    assert.ok(
      out.text.includes(
        'https://usetipme.xyz/dashboard/referrals?ml=referral_brm_ended',
      ),
    );
});

test('an ordinary referrer’s summary has the day’s counts and the totals, and no names', () => {
  const out = renderMail('referral_summary', summary(), ctx);
  assert.equal(out.subject, 'Your referrals on Thursday 10 December');
  assert.match(out.text, /2\s+signed up/);
  assert.match(out.text, /1\s+page live/);
  assert.match(out.text, /14 signed up, 9 page live, 0 first tip, 4 qualified/);
  assert.ok(
    out.text.includes(
      'https://usetipme.xyz/dashboard/referrals?ml=referral_summary',
    ),
  );
  // (The footer's support address has an @ of its own.)
  assert.doesNotMatch(out.text, /@(?!usetipme)|Someone/);
  assert.throws(() =>
    renderMail('referral_summary', summary({ today: counts(-1, 0, 0) }), ctx),
  );
});

test('the summary counts first tips, today and in total, and a summary queued before them still renders', () => {
  const out = renderMail(
    'referral_summary',
    summary({
      today: { ...counts(2, 1, 0), firstTip: 3 },
      totals: { ...counts(14, 9, 4), firstTip: 6 },
      people: [person('ada_okafor', 'person', ['page_live', 'first_tip'])],
    }),
    ctx,
  );
  assert.match(out.text, /3\s+first tip/);
  assert.match(out.text, /14 signed up, 9 page live, 6 first tip, 4 qualified/);
  assert.match(out.text, /@ada_okafor: page live, first tip/);
  assert.doesNotMatch(out.text, FORBIDDEN);
  // Queued before First tip shipped: no firstTip count, read as none.
  const older = renderMail('referral_summary', summary(), ctx);
  assert.match(
    older.text,
    /14 signed up, 9 page live, 0 first tip, 4 qualified/,
  );
});

test('a BRM’s summary names at most 20, then says and N more', () => {
  const people = Array.from({ length: 20 }, (_, i) =>
    person(`user_${i}`, 'person', ['signed_up', 'page_live']),
  );
  const out = renderMail('referral_summary', summary({ people, more: 3 }), ctx);
  assert.match(out.text, /and 3 more/);
  assert.match(out.text, /@user_0: signed up, page live/);

  const named = renderMail(
    'referral_summary',
    summary({
      people: [
        person(null),
        person('ada_okafor'),
        person('Okafor Stores', 'business', ['qualified']),
      ],
    }),
    ctx,
  );
  assert.match(named.text, /Someone \(no username yet\): signed up/);
  assert.match(named.text, /@ada_okafor: signed up/);
  assert.match(named.text, /Okafor Stores: qualified/);
  assert.doesNotMatch(named.text, /and \d+ more/);

  assert.throws(() =>
    renderMail(
      'referral_summary',
      summary({ people: [...people, person('one_too_many')] }),
      ctx,
    ),
  );
});

test('no referral email takes an email address, an amount or a flag', () => {
  for (const id of IDS) {
    const sample = MAIL_TYPES[id].sample;
    for (const extra of [
      { email: 'a@example.com' },
      { amountMinor: '100' },
      { flags: ['x'] },
    ])
      assert.throws(() => renderMail(id, { ...sample, ...extra }, ctx), id);
  }
  assert.throws(() =>
    renderMail(
      'referral_summary',
      summary({ people: [{ ...person('ada'), email: 'a@example.com' }] }),
      ctx,
    ),
  );
});

test('no referral email says reward, money or a provider', () => {
  const samples = [
    ...IDS.map((id) => [id, MAIL_TYPES[id].sample]),
    [
      'referral_brm_made',
      { firstName: 'Ada', code: 'ADA2345', startsOn: '2026-12-15' },
    ],
    [
      'referral_brm_ended',
      { firstName: 'Ada', endsOn: '2026-12-15', ended: false },
    ],
    ['referral_summary', summary()],
    [
      'referral_summary',
      summary({ people: [person(null), person('ada')], more: 2 }),
    ],
  ];
  for (const [id, data] of samples) {
    const out = renderMail(id, data, ctx);
    for (const part of [out, out.snapshot]) {
      assert.doesNotMatch(
        `${part.subject}\n${part.text}\n${part.html}`,
        FORBIDDEN,
        id,
      );
      assert.ok(!part.subject.includes('—'), `${id}: no em dash`);
      assert.match(part.subject, /^[A-Z]/);
    }
  }
});
