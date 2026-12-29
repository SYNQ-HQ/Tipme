import assert from 'node:assert/strict';
import test from 'node:test';
import { keepTyped } from '../src/lib/keep-typed.ts';
import {
  amountProblems,
  askedLine,
  insideTitle,
  lookLine,
  moodLine,
  profileWords,
  routeTold,
} from '../src/lib/redesign-giving-details.ts';
import { givingInside, givingPartOf } from '../src/lib/redesign-giving.ts';

// Details, the look of the page and what people are asked (batch 10, approved 27 Dec 2026).

test('the look and what people are asked are pages inside Details, at today’s addresses', () => {
  assert.equal(givingInside('#look'), 'look');
  assert.equal(givingInside('#settings'), 'ask');
  assert.equal(givingInside('#verification'), 'check');
  for (const hash of ['', '#details', '#profile', '#route', '#money', '#main'])
    assert.equal(givingInside(hash), null, hash);
  for (const hash of ['#look', '#settings', '#route', '#profile'])
    assert.equal(givingPartOf(hash), 'details', hash);
  const pending = { status: 'pending', verification: 'draft' };
  assert.equal(insideTitle('look', pending), 'The look of your page');
  assert.equal(insideTitle('ask', pending), 'What people are asked');
  assert.equal(insideTitle('check', pending), 'Send your details');
});

test('each row says what it is set to now', () => {
  const look = (plan, studioStyle, studioAccent) =>
    lookLine({ plan, studioStyle, studioAccent });
  assert.equal(look('pro', 'linen', 'green'), 'Linen, green');
  assert.equal(look('pro', 'stage', null), 'Stage');
  // What Pro left behind isn't what people see on Free.
  assert.equal(look('free', 'linen', 'green'), 'Classic');
  assert.equal(look('pro', 'gone', 'gone'), 'Classic');
  assert.equal(askedLine('free'), 'Their name, amounts to tap');
  assert.equal(askedLine('pro'), 'Their name, amounts to tap, weekly email');
  assert.equal(moodLine('classic'), 'Today’s TipMe page.');
  assert.equal(moodLine('linen'), 'Morning light on paper.');
});

test('how gifts reach you: collected by TipMe, or an account of its own and what it needs', () => {
  const view = (route, state) => ({
    route,
    takingGifts: true,
    notTakingReason: null,
    directAccount: state ? { state, requirementsDue: 0 } : null,
    canSetUp: false,
  });
  const collect = routeTold(view('collect', null), 'owner');
  assert.equal(collect.now, 'TipMe collects them, then you withdraw');
  assert.equal(collect.title, 'How gifts reach you');
  assert.equal(collect.needsYou, false);
  assert.equal(collect.go, null);
  assert.equal(collect.again, false);

  // TipMe can open an account for it while still collecting: the owner can finish it, and nothing waits
  // for that.
  const both = routeTold(view('collect', 'needs_action'), 'owner');
  assert.equal(both.now, 'TipMe collects them, then you withdraw');
  assert.equal(both.needsYou, false);
  assert.equal(both.go?.words, 'Add it');
  assert.match(both.also, /^Our payment partner needs more from you/);
  assert.equal(collect.also, null);

  const told = (state, role) => {
    const { title, go, again, needsYou, ownerDoes } = routeTold(
      view('direct', state),
      role,
    );
    return { title, go: go?.words ?? null, again, needsYou, ownerDoes };
  };
  assert.deepEqual(told('none', 'owner'), {
    title: 'Set up your account',
    go: 'Set it up',
    again: false,
    needsYou: true,
    ownerDoes: false,
  });
  assert.deepEqual(told('setting_up', 'owner'), {
    title: 'Finish setting up your account',
    go: 'Carry on',
    again: true,
    needsYou: true,
    ownerDoes: false,
  });
  assert.deepEqual(told('needs_action', 'owner'), {
    title: 'Our payment partner needs more from you',
    go: 'Add it',
    again: true,
    needsYou: true,
    ownerDoes: false,
  });
  assert.deepEqual(told('ready', 'owner'), {
    title: 'Your account is ready',
    go: null,
    again: false,
    needsYou: false,
    ownerDoes: false,
  });
  assert.deepEqual(told('unavailable', 'owner'), {
    title: 'Your own account isn’t open here yet',
    go: null,
    again: false,
    needsYou: false,
    ownerDoes: false,
  });
  // Only the owner sets it up: an HQ admin is told so, and may look again.
  assert.deepEqual(told('none', 'hq_admin'), {
    title: 'Set up your account',
    go: null,
    again: false,
    needsYou: false,
    ownerDoes: true,
  });
  assert.deepEqual(told('needs_action', 'hq_admin'), {
    title: 'Our payment partner needs more from you',
    go: null,
    again: true,
    needsYou: false,
    ownerDoes: true,
  });
});

test('an amount that can’t be used is marked, by the minimum the page is given', () => {
  assert.deepEqual(amountProblems(['2,000', '5000', '10,000.50'], 200000n), [
    '',
    '',
    '',
  ]);
  assert.deepEqual(amountProblems(['500', 'five thousand', ''], 200000n), [
    'At least ₦2,000.',
    'Use numbers, like 5,000.',
    'Use numbers, like 5,000.',
  ]);
  assert.deepEqual(amountProblems(['500', '1', '2'], 100n), ['', '', '']);
});

test('a refused field is said as the approved screen says it', () => {
  assert.equal(
    profileWords('contactEmail', 'Enter an email address.'),
    'Enter an email, like name@example.com.',
  );
  assert.equal(
    profileWords('name', 'Enter a name, up to 80 characters.'),
    'Enter a name, up to 80 characters.',
  );
  assert.equal(profileWords('name', undefined), undefined);
});

test('news from elsewhere never replaces what is being typed', () => {
  const was = { name: 'Hope', about: 'Old', phone: '' };
  const now = { name: 'Hope House', about: 'New', phone: '' };
  assert.deepEqual(
    keepTyped({ name: 'Hope', about: 'Typed', phone: '1' }, was, now),
    { name: 'Hope House', about: 'Typed', phone: '1' },
  );
  assert.deepEqual(keepTyped(['5', '6'], ['5', '9'], ['7', '8']), ['7', '6']);
});
