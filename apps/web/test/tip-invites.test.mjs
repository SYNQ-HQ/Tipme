import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tipInvitesOn } from '../src/lib/tip-invites/switch.ts';
import { scrubEvent } from '../src/lib/sentry-scrub.ts';
import { notificationLink } from '../src/lib/notification-link.ts';
import {
  afterCodeWithInvite,
  amountProblem,
  dayMonthOf,
  findProblems,
  inviteLink,
  linkWords,
  makeFailed,
  offerWords,
  readAmount,
  shownLink,
} from '../src/lib/tip-invites/words.ts';

// Inviting someone who isn't on TipMe to get a tip (approved on the review board, 28 Dec 2026),
// behind the tip_invites switch.

const RULES = {
  minMinor: '200000',
  amountsMinor: ['200000', '500000', '1000000'],
  days: 14,
  maxWaiting: 10,
};
const LONG = 'Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi';

test('only a clear yes turns invites on', () => {
  assert.equal(tipInvitesOn({ tipInvites: true }), true);
  for (const release of [null, undefined, 'x', {}, { tipInvites: 'true' }])
    assert.equal(tipInvitesOn(release), false);
});

test('a typed amount is read as kobo without floats', () => {
  for (const [typed, minor] of [
    ['7500', '750000'],
    [' ₦7,500 ', '750000'],
    ['7,500.00', '750000'],
    ['7500.0', '750000'],
    ['007500', '750000'],
    ['999,999,999', '99999999900'],
  ])
    assert.equal(readAmount(typed), minor, typed);
  for (const typed of ['', 'abc', '-5', '7.5.0', '1e4', '1000000000', '7500.5'])
    assert.equal(readAmount(typed), null, typed);
});

test('a typed amount’s problem is said in plain words', () => {
  assert.equal(amountProblem('7500', RULES), null);
  assert.equal(amountProblem('2,000', RULES), null);
  assert.equal(amountProblem('500', RULES), 'The smallest tip is ₦2,000.');
  assert.equal(amountProblem('0', RULES), 'The smallest tip is ₦2,000.');
  assert.equal(
    amountProblem('2000.50', RULES),
    'Type a whole amount, without kobo.',
  );
  assert.equal(amountProblem('1000000000', RULES), 'That amount is too big.');
  for (const typed of ['', '  ', 'lots'])
    assert.equal(
      amountProblem(typed, RULES),
      'Choose an amount, or type one.',
      typed,
    );
});

test('the form says what is missing, and never lets a link or a number stand as a name', () => {
  const form = { recipient: '', choice: '', typed: '', name: '' };
  assert.deepEqual(findProblems(form, { rules: RULES, asksName: true }), {
    recipient: 'Add their name.',
    amount: 'Choose an amount, or type one.',
    name: 'Add your name, so they know who it’s from.',
  });
  const bad = 'Use a name, without a link or a phone number.';
  for (const name of [
    'www.free-money.example',
    '0803 123 4567',
    'tola@example.com',
  ]) {
    const found = findProblems(
      { recipient: name, choice: '500000', typed: '', name },
      { rules: RULES, asksName: true },
    );
    assert.equal(found.recipient, bad, name);
    assert.equal(found.name, bad, name);
  }
  assert.deepEqual(
    findProblems(
      { recipient: 'Tola', choice: 'other', typed: '500', name: '' },
      { rules: RULES, asksName: false },
    ),
    { typed: 'The smallest tip is ₦2,000.' },
  );
  assert.deepEqual(
    findProblems(
      { recipient: 'Tọ́lá', choice: '500000', typed: '500', name: 'Ngozi' },
      { rules: RULES, asksName: true },
    ),
    {},
  );
});

test('an invite that wasn’t made says so, and only blames the connection when it was that', () => {
  assert.deepEqual(makeFailed({ status: 0, code: 'NETWORK' }), {
    title: 'Your invite wasn’t made',
    words: 'We couldn’t reach TipMe. Check your connection, then try again.',
  });
  assert.equal(
    makeFailed({ status: 429, code: 'RATE_LIMITED' }).words,
    'You’ve tried a lot in a short time. Wait a while, then try again.',
  );
  assert.equal(
    makeFailed({ status: 500, code: 'INTERNAL_ERROR' }).words,
    'Something went wrong on our side. Try again in a moment.',
  );
});

test('who tells them is said only when it is true', () => {
  const told = 'we tell you, and you pay then';
  const line = (over) =>
    linkWords({ told: false, endsAt: '2027-01-11T10:00:00Z', ...over });
  assert.equal(
    line({}),
    'When their page is ready, you can tip them there. The link works until 11 January.',
  );
  assert.ok(line({ told: true }).includes(told));
});

test('dates are the Lagos day', () => {
  assert.equal(dayMonthOf('2027-01-08T23:30:00Z'), '9 January');
});

test('the link is whole when sent and short to read', () => {
  const code = 'abcdefghijklmnopqrstuv';
  const link = inviteLink('https://usetipme.xyz', code);
  assert.equal(link, `https://usetipme.xyz/i/${code}`);
  assert.equal(shownLink(link), `usetipme.xyz/i/${code}`);
});

test('a long name is said once, then “they”', () => {
  assert.deepEqual(offerWords('Ngozi'), {
    tell: 'Yes, tell Ngozi',
    we: 'We tell Ngozi it’s ready.',
    pays: 'Ngozi pays, and the tip shows in your balance.',
    decides: 'Ngozi decides when your page is ready.',
  });
  const long = offerWords(LONG);
  assert.equal(long.tell, 'Yes, tell them');
  assert.equal(long.pays, 'They pay, and the tip shows in your balance.');
  assert.equal(long.decides, 'They decide when your page is ready.');
});

test('after signing in, someone with a page goes back to the invite to say yes', () => {
  const code = 'abcdefghijklmnopqrstuv';
  assert.equal(
    afterCodeWithInvite({ tipInvite: { code, joined: false } }),
    `/i/${code}`,
  );
  assert.equal(
    afterCodeWithInvite({ tipInvite: { code, joined: true } }),
    null,
  );
  assert.equal(afterCodeWithInvite({}), null);
  // Only ever a page of ours, whatever the answer holds.
  assert.equal(
    afterCodeWithInvite({
      tipInvite: { code: '//evil.example', joined: false },
    }),
    null,
  );
});

test('the bell’s notice leads to the invites', () => {
  assert.deepEqual(notificationLink('tip_invite_ready'), {
    href: '/invite',
    label: 'See your invites',
  });
});

test('an invite’s code never leaves in an error report', () => {
  const code = 'abcdefghijklmnopqrstuv';
  const event = scrubEvent({
    transaction: `/i/${code}`,
    request: { url: `https://usetipme.xyz/i/${code}?x=1` },
    breadcrumbs: [
      { category: 'navigation', data: { from: `/i/${code}`, to: '/sign-up' } },
    ],
  });
  assert.doesNotMatch(JSON.stringify(event), new RegExp(code));
  assert.equal(event.transaction, '/i/[code]');
  assert.equal(
    scrubEvent({ transaction: '/icons/heart.png' }).transaction,
    '/icons/heart.png',
  );
});

// What the pages may never say (the approved words): that money is waiting, or who takes payments.
test('no page of invites shouts, promises money or names the payment partner', () => {
  const root = new URL('../src/', import.meta.url);
  for (const file of [
    'components/pub/tip-invite-desk.tsx',
    'components/pub/tip-invite-form.tsx',
    'components/pub/tip-invite-link.tsx',
    'components/pub/tip-invite-list.tsx',
    'components/pub/tip-invite-open.tsx',
    'components/pub/tip-invite-parts.tsx',
    'lib/tip-invites/words.ts',
  ]) {
    const source = readFileSync(new URL(file, root), 'utf8');
    assert.doesNotMatch(source, /bachs/i, file);
    assert.doesNotMatch(
      source,
      /waiting for you|claim your|money is (waiting|ready|held|yours)/i,
      file,
    );
    assert.doesNotMatch(source, /[a-z’]!(?=[\s'"<])/, file);
  }
});
